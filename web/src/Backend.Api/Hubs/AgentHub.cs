using Backend.Api.Services;
using Microsoft.AspNetCore.SignalR;
using Shared.Contracts.Hubs;
using Shared.Contracts.Models;

namespace Backend.Api.Hubs;

public sealed class AgentHub(
    DeviceStore store,
    TenantLicenseService tenants,
    RemoteSessionManager sessions,
    GeoLocationService geo,
    SystemModuleService sysMod,
    OperationsStoreService ops,
    EnterpriseSecurityService security,
    ILogger<AgentHub> logger) : Hub<IAgentClient>, IAgentHubServer
{
    private bool IsValidOrganizationToken(string? customerToken) =>
        !string.IsNullOrWhiteSpace(customerToken) && tenants.FindByToken(customerToken.Trim()) is not null;

    private void TriggerLocationResolve(string deviceId)
    {
        var ip = GeoLocationService.ExtractClientIp(Context.GetHttpContext());
        if (string.IsNullOrWhiteSpace(ip) || !store.NeedsLocationUpdate(deviceId, ip)) return;

        _ = Task.Run(async () =>
        {
            var loc = await geo.ResolveAsync(ip);
            if (loc is not null)
            {
                store.UpdateLocation(deviceId, loc);
                logger.LogInformation("Location resolved for {DeviceId}: {City}, {Country} ({Ip})",
                    deviceId, loc.City, loc.Country, loc.PublicIp);
            }
        });
    }

    public Task RegisterAgent(HardwareInventoryDto inventory)
    {
        if (!IsValidOrganizationToken(inventory.CustomerToken))
        {
            logger.LogWarning("Rejected RegisterAgent for {Hostname} ({DeviceId}): invalid or revoked CustomerToken.",
                inventory.Hostname, inventory.DeviceId);
            return Task.CompletedTask;
        }

        store.UpsertInventory(Context.ConnectionId, inventory);
        TriggerLocationResolve(inventory.DeviceId);
        logger.LogInformation("Agent registered: {Hostname} ({DeviceId}) RemoteId={RemoteId}",
            inventory.Hostname, inventory.DeviceId, inventory.RemoteId);
        return Task.CompletedTask;
    }

    public Task SendTelemetry(TelemetrySnapshotDto telemetry)
    {
        var existing = store.GetDeviceRecord(telemetry.DeviceId);
        if (existing is null || !IsValidOrganizationToken(existing.CustomerToken))
            return Task.CompletedTask;

        store.UpdateTelemetry(Context.ConnectionId, telemetry);
        TriggerLocationResolve(telemetry.DeviceId);
        return Task.CompletedTask;
    }

    public Task SendInventory(HardwareInventoryDto inventory)
    {
        if (!IsValidOrganizationToken(inventory.CustomerToken))
            return Task.CompletedTask;

        store.UpsertInventory(Context.ConnectionId, inventory);
        logger.LogInformation("Inventory updated: {Hostname} ({SoftwareCount} software)",
            inventory.Hostname, inventory.InstalledSoftware.Count);
        return Task.CompletedTask;
    }

    public Task SendAdvancedMonitoring(AdvancedMonitoringSnapshotDto snapshot)
    {
        var existing = store.GetDeviceRecord(snapshot.DeviceId);
        if (existing is null || !IsValidOrganizationToken(existing.CustomerToken))
            return Task.CompletedTask;

        store.UpdateAdvancedMonitoring(Context.ConnectionId, snapshot);
        logger.LogInformation("Monitoring snapshot received: {Hostname} ({Processes} procs, {SecEvents} security events)",
            snapshot.Hostname, snapshot.TopProcesses.Count, snapshot.SecurityEvents.Count);
        return Task.CompletedTask;
    }

    public async Task RequestRemoteSession(RemoteSessionRequestDto request)
    {
        var hostConn = store.FindConnectionByRemoteId(request.TargetRemoteId);
        if (hostConn is null)
        {
            await Clients.Caller.RemoteSessionResponded(new RemoteSessionResponseDto
            {
                SessionId = request.SessionId,
                HostRemoteId = request.TargetRemoteId,
                Accepted = false,
                Reason = "Hedef cihaz çevrimdışı veya Remote ID bulunamadı."
            });
            return;
        }

        sessions.CreateSession(request, hostConn, Context.ConnectionId);
        logger.LogInformation("Remote session requested: {SessionId} -> {TargetRemoteId} ({Mode})",
            request.SessionId, request.TargetRemoteId, request.Mode);

        await Clients.Client(hostConn).StartRemoteSession(request);
    }

    public async Task RespondRemoteSession(RemoteSessionResponseDto response)
    {
        var session = sessions.SetStatus(response.SessionId, response.Accepted ? "Active" : "Rejected");
        if (session is null) return;

        logger.LogInformation("Remote session {SessionId} responded: Accepted={Accepted} ({Reason})",
            response.SessionId, response.Accepted, response.Reason);

        await Clients.Client(session.ViewerConnectionId).RemoteSessionResponded(response);

        if (!response.Accepted)
        {
            sessions.CloseSession(response.SessionId);
        }
    }

    public async Task SendRemoteFrame(RemoteFrameDto frame)
    {
        var session = sessions.GetSession(frame.SessionId);
        if (session is { Status: "Active" })
        {
            await Clients.Client(session.ViewerConnectionId).ReceiveRemoteFrame(frame);
        }
    }

    public async Task SendRemoteInput(RemoteInputEventDto inputEvent)
    {
        var session = sessions.GetSession(inputEvent.SessionId);
        if (session is { Status: "Active" })
        {
            await Clients.Client(session.HostConnectionId).ReceiveRemoteInput(inputEvent);
        }
    }

    public async Task SendFileChunk(FileTransferChunkDto chunk)
    {
        var session = sessions.GetSession(chunk.SessionId);
        if (session is null) return;

        // Forward chunk to the peer (Viewer -> Host or Host -> Viewer)
        var targetConn = Context.ConnectionId == session.ViewerConnectionId
            ? session.HostConnectionId
            : session.ViewerConnectionId;

        await Clients.Client(targetConn).ReceiveFileChunk(chunk);
    }

    public async Task SendFileTransferAck(FileTransferAckDto ack)
    {
        var session = sessions.GetSession(ack.SessionId);
        if (session is null) return;

        var targetConn = Context.ConnectionId == session.HostConnectionId
            ? session.ViewerConnectionId
            : session.HostConnectionId;

        await Clients.Client(targetConn).ReceiveFileTransferAck(ack);
    }

    public async Task EndRemoteSession(string sessionId, string reason)
    {
        var closed = sessions.CloseSession(sessionId);
        if (closed is null) return;

        await Clients.Client(closed.HostConnectionId).RemoteSessionEnded(sessionId, reason);
        await Clients.Client(closed.ViewerConnectionId).RemoteSessionEnded(sessionId, reason);
    }

    public async Task SendRemoteSignal(RemoteSignalMessageDto signal)
    {
        var targetConnection = store.FindConnectionByRemoteId(signal.TargetRemoteId);
        if (targetConnection is not null)
        {
            await Clients.Client(targetConnection).ReceiveRemoteSignal(signal);
        }
    }

    public Task ReportUpdateOperationResult(string operationId, string deviceId, bool success, string details)
    {
        sysMod.RecordUpdateOperationResult(operationId, success, details);
        logger.LogInformation("Update operation {OpId} on {DeviceId}: Success={Success} Details={Details}",
            operationId, deviceId, success, details);
        return Task.CompletedTask;
    }

    public Task ReportDeploymentResult(string deploymentId, string deviceId, bool success, int exitCode, string output)
    {
        var host = store.GetDeviceRecord(deviceId)?.LatestInventory?.Hostname ?? deviceId;
        var summary = string.IsNullOrWhiteSpace(output) ? (success ? "Kurulum tamamlandı." : $"Hata kodu {exitCode}") : output.Trim();
        ops.UpdateDeploymentStatus(
            deploymentId,
            success ? "Tamamlandı" : $"Başarısız (Kod {exitCode})",
            $"[{host}] {summary}");
        logger.LogInformation("Deployment {DeploymentId} on {DeviceId}: Success={Success} Exit={ExitCode}",
            deploymentId, deviceId, success, exitCode);
        return Task.CompletedTask;
    }

    public Task ReportSpeedTestResult(string deviceId, double downloadMbps, double uploadMbps, double pingMs)
    {
        sysMod.RecordSpeedTest(new SpeedTestRecord
        {
            DeviceId = deviceId,
            DownloadMbps = downloadMbps,
            UploadMbps = uploadMbps,
            PingMs = pingMs,
            Source = "Agent"
        });
        logger.LogInformation("SpeedTest from {DeviceId}: Down={Down:F1} Mbps, Up={Up:F1} Mbps, Ping={Ping:F0} ms",
            deviceId, downloadMbps, uploadMbps, pingMs);
        return Task.CompletedTask;
    }

    public Task ReportRansomwareAlert(RansomwareAlertDto alert)
    {
        security.RecordRansomwareAlert(alert);
        logger.LogWarning("RANSOMWARE ALERT on {Hostname}: {Dir} ({Rate}/min, {Ext})",
            alert.Hostname, alert.AffectedDirectory, alert.ModifiedFilesPerMinute, alert.SuspiciousExtension);
        return Task.CompletedTask;
    }

    public Task ReportRustDeskStatus(string deviceId, bool installed, string remoteId, string? password, string details)
    {
        store.UpdateRustDeskInfo(deviceId, installed, remoteId, password, details);
        logger.LogInformation("RustDesk status from {DeviceId}: Installed={Installed}, RemoteId={RemoteId}, Details={Details}",
            deviceId, installed, remoteId, details);
        return Task.CompletedTask;
    }

    public Task ReportSnmpPollResults(List<SnmpPollResultDto> results)
    {
        if (results is { Count: > 0 })
        {
            ops.ApplySnmpPollResults(results);
            logger.LogInformation("SNMP poll results received for {Count} network devices.", results.Count);
        }
        return Task.CompletedTask;
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        store.MarkDisconnected(Context.ConnectionId);

        var closedSessions = sessions.CloseSessionsForConnection(Context.ConnectionId);
        foreach (var s in closedSessions)
        {
            var otherConn = s.HostConnectionId == Context.ConnectionId
                ? s.ViewerConnectionId
                : s.HostConnectionId;
            await Clients.Client(otherConn).RemoteSessionEnded(s.SessionId, "Karşı tarafın bağlantısı koptu.");
        }

        logger.LogInformation("Agent disconnected: {ConnectionId}", Context.ConnectionId);
        await base.OnDisconnectedAsync(exception);
    }
}
