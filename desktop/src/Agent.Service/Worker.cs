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

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var serverUrl = configuration["Agent:ServerUrl"] ?? "https://envanter.medicom.net.tr";
        var customerToken = configuration["Agent:CustomerToken"] ?? "";
        var telemetrySeconds = configuration.GetValue("Agent:TelemetryIntervalSeconds", 10);
        var tickCount = 0;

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
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning("Could not parse agent-config.json: {Message}", ex.Message);
        }

        if (serverUrl.Contains("localhost", StringComparison.OrdinalIgnoreCase) ||
            serverUrl.Contains("127.0.0.1", StringComparison.OrdinalIgnoreCase) ||
            serverUrl.Contains("://backend", StringComparison.OrdinalIgnoreCase))
        {
            serverUrl = "https://envanter.medicom.net.tr";
        }

        logger.LogInformation("IT Platform Agent starting. DeviceId={DeviceId}, RemoteId={RemoteId}, Server={ServerUrl}",
            collector.DeviceId, collector.RemoteId, serverUrl);

        _connection = new HubConnectionBuilder()
            .WithUrl($"{serverUrl.TrimEnd('/')}/hubs/agent")
            .WithAutomaticReconnect()
            .Build();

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

        _connection.On<SoftwareDeploymentCommandDto>("DeploySoftwarePackage", cmd =>
        {
            logger.LogInformation("Software deployment received: {PackageName} ({DeploymentId}) Command={Command}",
                cmd.PackageName, cmd.DeploymentId, cmd.InstallCommand);
        });

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (_connection.State != HubConnectionState.Connected)
                {
                    await _connection.StartAsync(stoppingToken);
                    var inventory = collector.CollectInventory(customerToken);
                    await _connection.InvokeAsync("RegisterAgent", inventory, stoppingToken);
                    logger.LogInformation("Connected & registered with {ServerUrl}", serverUrl);
                }

                var telemetry = collector.CollectTelemetry();
                await _connection.InvokeAsync("SendTelemetry", telemetry, stoppingToken);

                if (tickCount % 6 == 0)
                {
                    var adv = monitoringCollector.CollectSnapshot();
                    await _connection.InvokeAsync("SendAdvancedMonitoring", adv, stoppingToken);
                }
                tickCount++;
            }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                logger.LogWarning("Backend connection/telemetry retry in {Seconds}s: {Message}",
                    telemetrySeconds, ex.Message);
            }

            await Task.Delay(TimeSpan.FromSeconds(telemetrySeconds), stoppingToken);
        }
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        if (_connection is not null)
            await _connection.DisposeAsync();

        await base.StopAsync(cancellationToken);
    }
}
