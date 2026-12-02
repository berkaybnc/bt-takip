using Shared.Contracts.Models;

namespace Shared.Contracts.Hubs;

public interface IAgentClient
{
    Task RequestInventoryRefresh();
    Task StartRemoteSession(RemoteSessionRequestDto request);
    Task RemoteSessionResponded(RemoteSessionResponseDto response);
    Task ReceiveRemoteFrame(RemoteFrameDto frame);
    Task ReceiveRemoteInput(RemoteInputEventDto inputEvent);
    Task ReceiveFileChunk(FileTransferChunkDto chunk);
    Task ReceiveFileTransferAck(FileTransferAckDto ack);
    Task RemoteSessionEnded(string sessionId, string reason);
    Task ReceiveRemoteSignal(RemoteSignalMessageDto signal);
    Task DeploySoftwarePackage(SoftwareDeploymentCommandDto command);
    Task RunSpeedTest();
    Task RunWindowsUpdateOperation(string operationId, string operationType);
    Task TriggerSelfUpdate();
    Task EnsureRustDeskInstalled(string? desiredPassword);
    Task WakeRustDesk();
    Task PollSnmpTargets(List<SnmpPollTargetDto> targets);
}

public interface IAgentHubServer
{
    Task RegisterAgent(HardwareInventoryDto inventory);
    Task SendTelemetry(TelemetrySnapshotDto telemetry);
    Task SendInventory(HardwareInventoryDto inventory);
    Task SendAdvancedMonitoring(AdvancedMonitoringSnapshotDto snapshot);
    Task RequestRemoteSession(RemoteSessionRequestDto request);
    Task RespondRemoteSession(RemoteSessionResponseDto response);
    Task SendRemoteFrame(RemoteFrameDto frame);
    Task SendRemoteInput(RemoteInputEventDto inputEvent);
    Task SendFileChunk(FileTransferChunkDto chunk);
    Task SendFileTransferAck(FileTransferAckDto ack);
    Task EndRemoteSession(string sessionId, string reason);
    Task SendRemoteSignal(RemoteSignalMessageDto signal);
    Task ReportUpdateOperationResult(string operationId, string deviceId, bool success, string details);
    Task ReportDeploymentResult(string deploymentId, string deviceId, bool success, int exitCode, string output);
    Task ReportSpeedTestResult(string deviceId, double downloadMbps, double uploadMbps, double pingMs);
    Task ReportRansomwareAlert(RansomwareAlertDto alert);
    Task ReportRustDeskStatus(string deviceId, bool installed, string remoteId, string? password, string details);
    Task ReportSnmpPollResults(List<SnmpPollResultDto> results);
}
