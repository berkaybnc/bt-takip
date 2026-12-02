using Agent.Service.Services;
using Microsoft.AspNetCore.SignalR.Client;
using Shared.Contracts.Models;

namespace Agent.Service;

public sealed class Worker(
    ILogger<Worker> logger,
    IConfiguration configuration,
    SystemInventoryCollector collector,
    AdvancedMonitoringCollector monitoringCollector) : BackgroundService
{
    private HubConnection? _connection;
    private readonly RansomwareWatchService _ransomwareWatcher = new();
    private volatile bool _registered;
    private static readonly string LogFilePath = Path.Combine(AppContext.BaseDirectory, "agent.log");

    private void WriteAgentLog(string message)
    {
        try
        {
            if (File.Exists(LogFilePath) && new FileInfo(LogFilePath).Length > 1024 * 1024)
                File.WriteAllText(LogFilePath, string.Empty);
            File.AppendAllText(LogFilePath, $"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {message}{Environment.NewLine}");
        }
        catch { }
    }

    private static void EnsureWindowsServiceResilience()
    {
        if (!System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows))
            return;
        try
        {
            static void RunSilent(string file, string args)
            {
                using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                {
                    FileName = file,
                    Arguments = args,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true
                });
                p?.WaitForExit(5000);
            }

            // Remove any stale update lock left over from an interrupted update
            var staleLock = Path.Combine(AppContext.BaseDirectory, "updating.lock");
            if (File.Exists(staleLock)) { try { File.Delete(staleLock); } catch { } }

            var installDir = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            RunSilent("sc.exe", "failure BTTakipAgent reset= 60 actions= restart/3000/restart/3000/restart/3000");
            RunSilent("sc.exe", "failureflag BTTakipAgent 1");
            RunSilent("schtasks.exe",
                $"/Create /TN \"BTTakipAgentWatchdog\" /SC MINUTE /MO 5 /RU SYSTEM /RL HIGHEST /F /TR \"cmd.exe /c if not exist \\\"{installDir}\\updating.lock\\\" (sc config BTTakipAgent start= auto & sc start BTTakipAgent)\"");
        }
        catch { }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var serverUrl = configuration["Agent:ServerUrl"] ?? "https://envanter.medicom.net.tr";
        var customerToken = configuration["Agent:CustomerToken"] ?? "";
        var telemetrySeconds = configuration.GetValue("Agent:TelemetryIntervalSeconds", 10);
        var tickCount = 0;

        WriteAgentLog($"Agent v{AgentAutoUpdater.CurrentVersion} starting. BaseDir={AppContext.BaseDirectory}");
        EnsureWindowsServiceResilience();

        // Auto-load agent-config.json placed next to the executable or working directory
        try
        {
            var candidates = new[]
            {
                Path.Combine(AppContext.BaseDirectory, "agent-config.json"),
                Path.Combine(Environment.CurrentDirectory, "agent-config.json")
            };
            var cfgPath = candidates.FirstOrDefault(File.Exists);
            if (cfgPath is not null)
            {
                using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(cfgPath));
                foreach (var prop in doc.RootElement.EnumerateObject())
                {
                    if (prop.Name.Equals("ServerUrl", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(prop.Value.GetString()))
                        serverUrl = prop.Value.GetString()!.Trim();
                    else if (prop.Name.Equals("CustomerToken", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(prop.Value.GetString()))
                        customerToken = prop.Value.GetString()!.Trim();
                }
                logger.LogInformation("Loaded external agent-config.json from {Path}: Server={ServerUrl}", cfgPath, serverUrl);
                WriteAgentLog($"Loaded config from {cfgPath}: Server={serverUrl}, Token={(string.IsNullOrWhiteSpace(customerToken) ? "(EMPTY)" : customerToken[..Math.Min(8, customerToken.Length)] + "...")}");
            }
            else
            {
                WriteAgentLog("WARNING: agent-config.json not found next to Agent.Service.exe!");
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning("Could not parse agent-config.json: {Message}", ex.Message);
            WriteAgentLog($"Config parse error: {ex.Message}");
        }

        if (serverUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase) ||
            serverUrl.Contains("127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
            serverUrl.Contains("://backend", StringComparison.OrdinalIgnoreCase))
        {
            serverUrl = "https://envanter.medicom.net.tr";
        }

        logger.LogInformation("IT Platform Agent starting. DeviceId={DeviceId}, RemoteId={RemoteId}, Server={ServerUrl}",
            collector.DeviceId, collector.RemoteId, serverUrl);
        WriteAgentLog($"DeviceId={collector.DeviceId}, RemoteId={collector.RemoteId}, Server={serverUrl}");

        _connection = new HubConnectionBuilder()
            .WithUrl($"{serverUrl.TrimEnd('/')}/hubs/agent")
            .WithAutomaticReconnect()
            .Build();
        _connection.ServerTimeout = TimeSpan.FromMinutes(2);
        _connection.KeepAliveInterval = TimeSpan.FromSeconds(15);
        _connection.Closed += ex =>
        {
            _registered = false;
            WriteAgentLog($"Connection closed: {ex?.Message ?? "normal"}");
            return Task.CompletedTask;
        };
        _connection.Reconnected += _ =>
        {
            _registered = false;
            WriteAgentLog("Connection reconnected; will re-register agent.");
            return Task.CompletedTask;
        };

        _connection.On("RequestInventoryRefresh", async () =>
        {
            logger.LogInformation("Inventory refresh requested by server.");
            var inventory = collector.CollectInventory(customerToken);
            if (_connection.State == HubConnectionState.Connected)
                await _connection.InvokeAsync("SendInventory", inventory, stoppingToken);
        });

        _connection.On<RemoteSessionRequestDto>("StartRemoteSession", req =>
        {
            logger.LogInformation("Incoming remote session request: SessionId={SessionId}, Requester={Requester}, Mode={Mode}",
                req.SessionId, req.RequesterName, req.Mode);
        });

        _connection.On<SoftwareDeploymentCommandDto>("DeploySoftwarePackage", async cmd =>
        {
            logger.LogInformation("Software deployment received: {PackageName} ({DeploymentId}) Command={Command}",
                cmd.PackageName, cmd.DeploymentId, cmd.InstallCommand);
            WriteAgentLog($"DeploySoftwarePackage: {cmd.PackageName}");
            var (ok, exitCode, output) = await AgentCommandRunner.ExecuteSoftwareDeploymentAsync(cmd, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportDeploymentResult", cmd.DeploymentId, collector.DeviceId, ok, exitCode, output, stoppingToken);
            }
        });

        _connection.On<string, string>("RunWindowsUpdateOperation", async (opId, opType) =>
        {
            logger.LogInformation("Windows Update operation received: {OpId} Type={OpType}", opId, opType);
            WriteAgentLog($"RunWindowsUpdateOperation: {opType}");
            var (ok, details) = await AgentCommandRunner.ExecuteWindowsUpdateOperationAsync(opType, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                var adv = await Task.Run(() => monitoringCollector.CollectSnapshot(), stoppingToken);
                await _connection.InvokeAsync("SendAdvancedMonitoring", adv, stoppingToken);
                await _connection.InvokeAsync("ReportUpdateOperationResult", opId, collector.DeviceId, ok, details, stoppingToken);
            }
        });

        _connection.On("RunSpeedTest", async () =>
        {
            WriteAgentLog("RunSpeedTest requested by server.");
            var (down, up, ping) = await AgentCommandRunner.ExecuteSpeedTestAsync(serverUrl, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportSpeedTestResult", collector.DeviceId, down, up, ping, stoppingToken);
            }
        });

        _connection.On<List<SnmpPollTargetDto>>("PollSnmpTargets", async targets =>
        {
            WriteAgentLog($"PollSnmpTargets received ({targets?.Count ?? 0} targets).");
            if (targets is null || targets.Count == 0) return;
            var results = await SnmpPollerService.PollAllAsync(targets, collector.DeviceId, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportSnmpPollResults", results, stoppingToken);
            }
        });

        _connection.On("TriggerSelfUpdate", () =>
        {
            WriteAgentLog("TriggerSelfUpdate received from server. Checking for newer agent package...");
            _ = AgentAutoUpdater.CheckAndApplyUpdateAsync(serverUrl, logger, stoppingToken);
        });

        _connection.On<string?>("EnsureRustDeskInstalled", async desiredPassword =>
        {
            WriteAgentLog("EnsureRustDeskInstalled command received from server.");
            var (installed, remoteId, password, details) = await RustDeskManager.EnsureInstalledAndConfigureAsync(desiredPassword, stoppingToken);
            WriteAgentLog($"RustDesk setup result: Installed={installed}, RemoteId={remoteId}, Details={details}");
            if (_connection.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportRustDeskStatus", collector.DeviceId, installed, remoteId, password, details, stoppingToken);
                var updatedInv = await Task.Run(() => collector.CollectInventory(customerToken), stoppingToken);
                await _connection.InvokeAsync("SendInventory", updatedInv, stoppingToken);
            }
        });

        _connection.On("WakeRustDesk", () =>
        {
            WriteAgentLog("WakeRustDesk received from server. Ensuring RustDesk is running in background...");
            _ = RustDeskManager.WakeInBackgroundAsync(stoppingToken);
        });

        _ransomwareWatcher.Start(collector.DeviceId, Environment.MachineName, async alert =>
        {
            if (_connection?.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportRansomwareAlert", alert, stoppingToken);
            }
        });

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (_connection.State == HubConnectionState.Disconnected)
                {
                    _registered = false;
                    await _connection.StartAsync(stoppingToken);
                    WriteAgentLog($"SignalR connected to {serverUrl}/hubs/agent");
                }

                if (_connection.State == HubConnectionState.Connected && !_registered)
                {
                    var inventory = await Task.Run(() => collector.CollectInventory(customerToken), stoppingToken);
                    await _connection.InvokeAsync("RegisterAgent", inventory, stoppingToken);
                    _registered = true;
                    logger.LogInformation("Connected & registered with {ServerUrl}", serverUrl);
                    WriteAgentLog($"RegisterAgent OK: Hostname={inventory.Hostname}, Token={(string.IsNullOrWhiteSpace(inventory.CustomerToken) ? "(EMPTY)" : inventory.CustomerToken[..Math.Min(8, inventory.CustomerToken.Length)] + "...")}, Software={inventory.InstalledSoftware.Count}, Mail={inventory.DetectedUserEmail}, AccType={inventory.DetectedAccountType}");
                    MemoryTrimmer.TrimMemory();
                }

                if (_connection.State == HubConnectionState.Connected)
                {
                    var telemetry = collector.CollectTelemetry();
                    await _connection.InvokeAsync("SendTelemetry", telemetry, stoppingToken);

                    if (tickCount % 6 == 0)
                    {
                        var adv = await Task.Run(() => monitoringCollector.CollectSnapshot(), stoppingToken);
                        await _connection.InvokeAsync("SendAdvancedMonitoring", adv, stoppingToken);
                    }

                    // Periodic working-set trim (~every 3 minutes) to keep idle RAM low
                    if (tickCount > 0 && tickCount % 18 == 0)
                    {
                        MemoryTrimmer.TrimMemory();
                    }

                    // Automatic internet speed test shortly after boot (~20s) and every 30 minutes (180 ticks)
                    if (tickCount == 2 || (tickCount > 0 && tickCount % 180 == 0))
                    {
                        _ = Task.Run(async () =>
                        {
                            try
                            {
                                var (down, up, ping) = await AgentCommandRunner.ExecuteSpeedTestAsync(serverUrl, stoppingToken);
                                if (down > 0 && _connection.State == HubConnectionState.Connected)
                                {
                                    await _connection.InvokeAsync("ReportSpeedTestResult", collector.DeviceId, down, up, ping, stoppingToken);
                                    WriteAgentLog($"Auto SpeedTest OK: Down={down} Mbps, Up={up} Mbps, Ping={ping} ms");
                                }
                            }
                            catch { }
                        }, stoppingToken);
                    }

                    // Auto-update check 30s after boot (tick 3) and every 15 minutes (90 ticks)
                    if (tickCount == 3 || (tickCount > 0 && tickCount % 90 == 0))
                    {
                        _ = AgentAutoUpdater.CheckAndApplyUpdateAsync(serverUrl, logger, stoppingToken);
                    }
                    tickCount++;
                }
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Backend connection/telemetry retry in {Seconds}s: {Message}",
                    telemetrySeconds, ex.Message);
                WriteAgentLog($"ERROR (retry in {telemetrySeconds}s): {ex.GetType().Name}: {ex.Message}");
            }

            await Task.Delay(TimeSpan.FromSeconds(telemetrySeconds), stoppingToken);
        }
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        _ransomwareWatcher.Dispose();
        if (_connection is not null)
            await _connection.DisposeAsync();

        await base.StopAsync(cancellationToken);
    }
}
