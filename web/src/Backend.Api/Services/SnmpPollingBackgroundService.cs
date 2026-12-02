using Backend.Api.Hubs;
using Microsoft.AspNetCore.SignalR;
using Shared.Contracts.Hubs;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

/// <summary>
/// Periodically dispatches SNMP poll batches for QNAP/NAS/Firewall/Switch/Printer devices
/// to their assigned (or same-company) online BT Takip Scanner Agents every 5 minutes.
/// </summary>
public sealed class SnmpPollingBackgroundService(
    OperationsStoreService ops,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub,
    ILogger<SnmpPollingBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try { await Task.Delay(TimeSpan.FromSeconds(45), stoppingToken); }
        catch (OperationCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                var all = ops.GetAllMonitoredNetworkDevices();
                if (all.Count > 0)
                {
                    var sent = await DispatchPollAsync(all, store, hub);
                    if (sent > 0)
                        logger.LogInformation("SNMP periodic poll dispatched for {Count} monitored network devices.", sent);
                }
            }
            catch (Exception ex)
            {
                logger.LogWarning(ex, "SNMP periodic polling cycle failed.");
            }

            try { await Task.Delay(TimeSpan.FromMinutes(5), stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }

    public static async Task<int> DispatchPollAsync(
        IReadOnlyList<MonitoredNetworkDeviceRecord> devicesToPoll,
        DeviceStore store,
        IHubContext<AgentHub, IAgentClient> hub)
    {
        if (devicesToPoll.Count == 0) return 0;

        // Group targets by resolved online scanner agent connectionId
        var batches = new Dictionary<string, List<SnmpPollTargetDto>>(StringComparer.Ordinal);
        var onlineAgents = store.GetDeviceSummaries()
            .Where(d => d.IsOnline)
            .Select(d => store.GetDeviceRecord(d.DeviceId))
            .Where(r => r is { IsOnline: true } && !string.IsNullOrWhiteSpace(r.ConnectionId))
            .ToList();

        foreach (var netDev in devicesToPoll)
        {
            DeviceRecord? scanner = null;
            if (!string.IsNullOrWhiteSpace(netDev.ScannerDeviceId))
            {
                var designated = store.GetDeviceRecord(netDev.ScannerDeviceId);
                if (designated is { IsOnline: true } && !string.IsNullOrWhiteSpace(designated.ConnectionId))
                    scanner = designated;
            }

            // Fallback: any online agent in the same company
            if (scanner is null && !string.IsNullOrWhiteSpace(netDev.ScopeKey) && netDev.ScopeKey != "global")
            {
                scanner = onlineAgents.FirstOrDefault(a =>
                    string.Equals(a!.CustomerToken, netDev.ScopeKey, StringComparison.OrdinalIgnoreCase));
            }
            scanner ??= onlineAgents.FirstOrDefault();

            if (scanner is null || string.IsNullOrWhiteSpace(scanner.ConnectionId))
                continue;

            if (!batches.TryGetValue(scanner.ConnectionId, out var list))
            {
                list = [];
                batches[scanner.ConnectionId] = list;
            }

            list.Add(new SnmpPollTargetDto
            {
                TargetId = netDev.Id,
                Name = netDev.Name,
                DeviceType = netDev.DeviceType,
                IpAddress = netDev.IpAddress,
                Port = netDev.Port > 0 ? netDev.Port : 161,
                Community = string.IsNullOrWhiteSpace(netDev.Community) ? "public" : netDev.Community,
                SnmpVersion = netDev.SnmpVersion
            });
        }

        var totalDispatched = 0;
        foreach (var (connId, targets) in batches)
        {
            try
            {
                await hub.Clients.Client(connId).PollSnmpTargets(targets);
                totalDispatched += targets.Count;
            }
            catch { }
        }
        return totalDispatched;
    }
}
