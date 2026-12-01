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

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var serverUrl = configuration["Agent:ServerUrl"] ?? "https://envanter.medicom.net.tr";
        var customerToken = configuration["Agent:CustomerToken"] ?? "";
        var telemetrySeconds = configuration.GetValue("Agent:TelemetryIntervalSeconds", 10);
        var tickCount = 0;

        WriteAgentLog($"Agent v{AgentAutoUpdater.CurrentVersion} starting. BaseDir={AppContext.BaseDirectory}");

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
            var (ok, exitCode, output) = await ExecuteSoftwareDeploymentAsync(cmd, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportDeploymentResult", cmd.DeploymentId, collector.DeviceId, ok, exitCode, output, stoppingToken);
            }
        });

        _connection.On<string, string>("RunWindowsUpdateOperation", async (opId, opType) =>
        {
            logger.LogInformation("Windows Update operation received: {OpId} Type={OpType}", opId, opType);
            var (ok, details) = await ExecuteWindowsUpdateOperationAsync(opType, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                var adv = monitoringCollector.CollectSnapshot();
                await _connection.InvokeAsync("SendAdvancedMonitoring", adv, stoppingToken);
                await _connection.InvokeAsync("ReportUpdateOperationResult", opId, collector.DeviceId, ok, details, stoppingToken);
            }
        });

        _connection.On("RunSpeedTest", async () =>
        {
            var (down, up, ping) = await ExecuteSpeedTestAsync(serverUrl, stoppingToken);
            if (_connection.State == HubConnectionState.Connected)
            {
                await _connection.InvokeAsync("ReportSpeedTestResult", collector.DeviceId, down, up, ping, stoppingToken);
            }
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
                    WriteAgentLog($"RegisterAgent OK: Hostname={inventory.Hostname}, Token={(string.IsNullOrWhiteSpace(inventory.CustomerToken) ? "(EMPTY)" : inventory.CustomerToken[..Math.Min(8, inventory.CustomerToken.Length)] + "...")}, Software={inventory.InstalledSoftware.Count}");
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

                    // Auto-update check on tick 12 (~2 min after boot) and every 6 hours (2160 ticks)
                    if (tickCount == 12 || (tickCount > 0 && tickCount % 2160 == 0))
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

    private static async Task<(bool Ok, int ExitCode, string Output)> ExecuteSoftwareDeploymentAsync(SoftwareDeploymentCommandDto cmd, CancellationToken ct)
    {
        try
        {
            var command = (cmd.InstallCommand ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(command)) return (false, -1, "Kurulum komutu boş.");

            if (command.StartsWith("http://", StringComparison.OrdinalIgnoreCase) || command.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                var tempDir = Path.Combine(Path.GetTempPath(), "bttakip-pkg");
                Directory.CreateDirectory(tempDir);
                var uri = new Uri(command);
                var fileName = Path.GetFileName(uri.LocalPath);
                if (string.IsNullOrWhiteSpace(fileName)) fileName = $"{cmd.DeploymentId}.exe";
                var localPath = Path.Combine(tempDir, fileName);

                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
                await using (var fs = File.Create(localPath))
                await using (var stream = await http.GetStreamAsync(uri, ct))
                    await stream.CopyToAsync(fs, ct);

                if (localPath.EndsWith(".msi", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("msiexec", $"/i \"{localPath}\" /qn /norestart", ct);
                if (localPath.EndsWith(".deb", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("dpkg", $"-i \"{localPath}\"", ct);
                if (localPath.EndsWith(".pkg", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("installer", $"-pkg \"{localPath}\" -target /", ct);

                return await RunProcessAsync(localPath, "/S /silent /quiet", ct);
            }

            return System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows)
                ? await RunProcessAsync("cmd.exe", $"/c {command}", ct)
                : await RunProcessAsync("/bin/sh", $"-c \"{command.Replace("\"", "\\\"")}\"", ct);
        }
        catch (Exception ex)
        {
            return (false, -1, ex.Message);
        }
    }

    private static async Task<(bool Ok, string Details)> ExecuteWindowsUpdateOperationAsync(string opType, CancellationToken ct)
    {
        if (!System.Runtime.InteropServices.RuntimeInformation.IsOSPlatform(System.Runtime.InteropServices.OSPlatform.Windows))
            return (false, "Yalnızca Windows makinelerde desteklenir.");

        try
        {
            if (opType.Equals("Kontrol", StringComparison.OrdinalIgnoreCase))
                return (true, "Güncelleme taraması tamamlandı.");

            if (opType.Equals("Yeniden Başlatma", StringComparison.OrdinalIgnoreCase))
            {
                var (ok, _, msg) = await RunProcessAsync("shutdown", "/r /t 60 /c \"BT Takip sistem guncellemesi\"", ct);
                return (ok, ok ? "60 saniye içinde yeniden başlatma zamanlandı." : msg);
            }

            if (opType.Equals("Yeniden Başlatma İptal", StringComparison.OrdinalIgnoreCase))
            {
                var (ok, _, msg) = await RunProcessAsync("shutdown", "/a", ct);
                return (ok, ok ? "Yeniden başlatma iptal edildi." : msg);
            }

            const string psScript = "$s=New-Object -ComObject Microsoft.Update.Session;$u=$s.CreateUpdateSearcher().Search('IsInstalled=0 and IsHidden=0').Updates;if($u.Count -eq 0){'Guncel';exit 0};$d=$s.CreateUpdateDownloader();$d.Updates=$u;$d.Download()|Out-Null;$i=$s.CreateUpdateInstaller();$i.Updates=$u;$r=$i.Install();\"Kurulan:$($u.Count) Sonuc:$($r.ResultCode)\"";
            var (installed, _, output) = await RunProcessAsync("powershell", $"-NoProfile -NonInteractive -Command \"{psScript}\"", ct);
            return (installed, string.IsNullOrWhiteSpace(output) ? "Kurulum tamamlandı." : output.Trim());
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    private static async Task<(double DownMbps, double UpMbps, double PingMs)> ExecuteSpeedTestAsync(string serverUrl, CancellationToken ct)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
            var baseUrl = serverUrl.TrimEnd('/');

            var sw = System.Diagnostics.Stopwatch.StartNew();
            await http.GetAsync($"{baseUrl}/api/speedtest/ping", ct);
            sw.Stop();
            var pingMs = sw.Elapsed.TotalMilliseconds;

            sw.Restart();
            var downBytes = await http.GetByteArrayAsync($"{baseUrl}/api/speedtest/download?mb=4", ct);
            sw.Stop();
            var downMbps = (downBytes.Length * 8.0) / (Math.Max(0.05, sw.Elapsed.TotalSeconds) * 1_000_000.0);

            var upPayload = new byte[2 * 1024 * 1024];
            Random.Shared.NextBytes(upPayload);
            sw.Restart();
            await http.PostAsync($"{baseUrl}/api/speedtest/upload", new ByteArrayContent(upPayload), ct);
            sw.Stop();
            var upMbps = (upPayload.Length * 8.0) / (Math.Max(0.05, sw.Elapsed.TotalSeconds) * 1_000_000.0);

            return (Math.Round(downMbps, 2), Math.Round(upMbps, 2), Math.Round(pingMs, 1));
        }
        catch
        {
            return (0, 0, 0);
        }
    }

    private static async Task<(bool Ok, int ExitCode, string Output)> RunProcessAsync(string fileName, string args, CancellationToken ct)
    {
        using var proc = new System.Diagnostics.Process
        {
            StartInfo = new System.Diagnostics.ProcessStartInfo
            {
                FileName = fileName,
                Arguments = args,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            }
        };
        proc.Start();
        var stdout = await proc.StandardOutput.ReadToEndAsync(ct);
        var stderr = await proc.StandardError.ReadToEndAsync(ct);
        await proc.WaitForExitAsync(ct);
        var combined = string.IsNullOrWhiteSpace(stderr) ? stdout : $"{stdout}\n{stderr}";
        return (proc.ExitCode == 0, proc.ExitCode, combined.Length > 500 ? combined[..500] : combined);
    }
}
