using System.Collections.Concurrent;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class DeviceRecord
{
    public required string DeviceId { get; init; }
    public string ConnectionId { get; set; } = string.Empty;
    public string RemoteId { get; set; } = string.Empty;
    public string CustomerToken { get; set; } = string.Empty;
    public bool IsOnline { get; set; }
    public DateTime LastSeenUtc { get; set; } = DateTime.UtcNow;
    public string Tag { get; set; } = string.Empty;
    public string Department { get; set; } = string.Empty;
    public string Notes { get; set; } = string.Empty;
    public HardwareInventoryDto? LatestInventory { get; set; }
    public TelemetrySnapshotDto? LatestTelemetry { get; set; }
    public AdvancedMonitoringSnapshotDto? LatestMonitoring { get; set; }
    public ConcurrentQueue<DeviceTelemetryPointDto> TelemetryHistory { get; } = new();
}

public sealed record ActivityPointDto(DateTime TimestampUtc, int OnlineCount, int TotalCount);

public sealed class DeviceStore(AlertEngine alertEngine, TenantLicenseService tenants)
{
    private const string TicketsFileName = "tickets.json";
    private readonly ConcurrentDictionary<string, DeviceRecord> _devices = new();
    private readonly ConcurrentDictionary<string, string> _connectionToDevice = new();
    private readonly ConcurrentDictionary<string, TicketDto> _tickets = LoadPersistedTickets();
    private readonly ConcurrentQueue<ActivityPointDto> _activityHistory = new();
    private DateTime _lastActivitySampleUtc = DateTime.MinValue;

    private static ConcurrentDictionary<string, TicketDto> LoadPersistedTickets()
    {
        var dict = new ConcurrentDictionary<string, TicketDto>();
        var saved = PersistentStoreHelper.Load<List<TicketDto>>(TicketsFileName);
        if (saved is not null)
        {
            foreach (var t in saved) dict[t.Id] = t;
        }
        return dict;
    }

    private void RecordActivitySample()
    {
        var now = DateTime.UtcNow;
        if ((now - _lastActivitySampleUtc).TotalSeconds < 10) return;
        _lastActivitySampleUtc = now;

        var online = _devices.Values.Count(d => d.IsOnline);
        var total = _devices.Count;
        _activityHistory.Enqueue(new ActivityPointDto(now, online, total));
        while (_activityHistory.Count > 288) _activityHistory.TryDequeue(out _);
    }

    public IReadOnlyList<ActivityPointDto> GetActivityHistory() => _activityHistory.ToList();

    public DeviceRecord UpsertInventory(string connectionId, HardwareInventoryDto inventory)
    {
        _connectionToDevice[connectionId] = inventory.DeviceId;
        HardwareInventoryDto? previousInventory = null;

        var record = _devices.AddOrUpdate(
            inventory.DeviceId,
            _ => new DeviceRecord
            {
                DeviceId = inventory.DeviceId,
                ConnectionId = connectionId,
                RemoteId = inventory.RemoteId,
                CustomerToken = inventory.CustomerToken,
                IsOnline = true,
                LastSeenUtc = DateTime.UtcNow,
                LatestInventory = inventory
            },
            (_, existing) =>
            {
                previousInventory = existing.LatestInventory;
                existing.ConnectionId = connectionId;
                existing.RemoteId = string.IsNullOrWhiteSpace(inventory.RemoteId) ? existing.RemoteId : inventory.RemoteId;
                if (!string.IsNullOrWhiteSpace(inventory.CustomerToken))
                    existing.CustomerToken = inventory.CustomerToken;
                existing.IsOnline = true;
                existing.LastSeenUtc = DateTime.UtcNow;
                existing.LatestInventory = inventory;
                return existing;
            });

        alertEngine.EvaluateInventoryDiff(previousInventory, inventory);
        RecordActivitySample();
        return record;
    }

    public DeviceRecord? UpdateTelemetry(string connectionId, TelemetrySnapshotDto telemetry)
    {
        _connectionToDevice[connectionId] = telemetry.DeviceId;

        var record = _devices.AddOrUpdate(
            telemetry.DeviceId,
            _ => new DeviceRecord
            {
                DeviceId = telemetry.DeviceId,
                ConnectionId = connectionId,
                RemoteId = telemetry.RemoteId,
                IsOnline = true,
                LastSeenUtc = DateTime.UtcNow,
                LatestTelemetry = telemetry
            },
            (_, existing) =>
            {
                existing.ConnectionId = connectionId;
                if (!string.IsNullOrWhiteSpace(telemetry.RemoteId))
                    existing.RemoteId = telemetry.RemoteId;
                existing.IsOnline = true;
                existing.LastSeenUtc = DateTime.UtcNow;
                existing.LatestTelemetry = telemetry;
                return existing;
            });

        record.TelemetryHistory.Enqueue(new DeviceTelemetryPointDto
        {
            TimestampUtc = telemetry.TimestampUtc,
            CpuUsagePercent = telemetry.CpuUsagePercent,
            RamUsagePercent = telemetry.RamUsagePercent,
            DiskUsagePercent = telemetry.DiskUsagePercent
        });
        while (record.TelemetryHistory.Count > 120) record.TelemetryHistory.TryDequeue(out _);

        alertEngine.EvaluateTelemetry(telemetry);
        RecordActivitySample();
        return record;
    }

    public IReadOnlyList<DeviceTelemetryPointDto> GetDeviceHistory(string deviceId) =>
        _devices.TryGetValue(deviceId, out var rec) ? rec.TelemetryHistory.ToList() : [];

    public DeviceSummaryDto? UpdateDeviceMeta(string deviceId, DeviceMetaUpdateDto meta)
    {
        if (!_devices.TryGetValue(deviceId, out var rec)) return null;
        rec.Tag = meta.Tag.Trim();
        rec.Department = meta.Department.Trim();
        rec.Notes = meta.Notes.Trim();
        return GetDevice(deviceId);
    }

    public void UpdateAdvancedMonitoring(string connectionId, AdvancedMonitoringSnapshotDto snapshot)
    {
        _connectionToDevice[connectionId] = snapshot.DeviceId;
        _devices.AddOrUpdate(
            snapshot.DeviceId,
            _ => new DeviceRecord
            {
                DeviceId = snapshot.DeviceId,
                ConnectionId = connectionId,
                IsOnline = true,
                LastSeenUtc = DateTime.UtcNow,
                LatestMonitoring = snapshot
            },
            (_, existing) =>
            {
                existing.ConnectionId = connectionId;
                existing.IsOnline = true;
                existing.LastSeenUtc = DateTime.UtcNow;
                existing.LatestMonitoring = snapshot;
                return existing;
            });

        if (snapshot.SecurityEvents.Count > 0)
        {
            alertEngine.RecordSecurityEvents(snapshot.SecurityEvents);
        }
    }

    public AdvancedMonitoringSnapshotDto? GetDeviceMonitoring(string deviceId) =>
        _devices.TryGetValue(deviceId, out var record) ? record.LatestMonitoring : null;

    public void MarkDisconnected(string connectionId)
    {
        if (_connectionToDevice.TryRemove(connectionId, out var deviceId) &&
            _devices.TryGetValue(deviceId, out var record))
        {
            record.IsOnline = false;
            record.LastSeenUtc = DateTime.UtcNow;
        }
    }

    public IReadOnlyList<DeviceSummaryDto> GetDeviceSummaries(string? customerTokenFilter = null)
    {
        return _devices.Values
            .Where(d => string.IsNullOrWhiteSpace(customerTokenFilter) ||
                        string.Equals(d.CustomerToken, customerTokenFilter, StringComparison.Ordinal))
            .OrderByDescending(d => d.IsOnline)
            .ThenBy(d => d.LatestInventory?.Hostname ?? d.LatestTelemetry?.Hostname ?? d.DeviceId)
            .Select(d =>
            {
                var org = !string.IsNullOrWhiteSpace(d.CustomerToken) ? tenants.FindByToken(d.CustomerToken) : null;
                return new DeviceSummaryDto
                {
                    DeviceId = d.DeviceId,
                    RemoteId = d.RemoteId,
                    Hostname = d.LatestInventory?.Hostname ?? d.LatestTelemetry?.Hostname ?? d.DeviceId,
                    CustomerToken = d.CustomerToken,
                    CompanyName = org?.Name ?? (string.IsNullOrWhiteSpace(d.CustomerToken) ? "Atanmamış" : d.CustomerToken),
                    OsName = d.LatestInventory?.OsName ?? "Unknown",
                    ActiveUser = d.LatestTelemetry?.ActiveUser ?? d.LatestInventory?.ActiveUser ?? "-",
                    AgentVersion = d.LatestInventory?.AgentVersion ?? "1.0.0",
                    IsOnline = d.IsOnline,
                    CpuUsagePercent = d.LatestTelemetry?.CpuUsagePercent ?? 0,
                    RamUsagePercent = d.LatestTelemetry?.RamUsagePercent ?? 0,
                    DiskUsagePercent = d.LatestTelemetry?.DiskUsagePercent ?? 0,
                    UptimeSeconds = d.LatestTelemetry?.UptimeSeconds ?? 0,
                    AntivirusStatus = d.LatestTelemetry?.AntivirusStatus ?? "Unknown",
                    FirewallStatus = d.LatestTelemetry?.FirewallStatus ?? "Unknown",
                    Tag = d.Tag,
                    Department = d.Department,
                    Notes = d.Notes,
                    OpenPorts = d.LatestTelemetry?.OpenPorts ?? [],
                    LastSeenUtc = d.LastSeenUtc,
                    LatestInventory = d.LatestInventory
                };
            })
            .ToList();
    }

    public DeviceSummaryDto? GetDevice(string deviceId, string? customerTokenFilter = null) =>
        GetDeviceSummaries(customerTokenFilter).FirstOrDefault(d => d.DeviceId == deviceId);

    public bool DeviceBelongsToTenant(string deviceId, string? customerTokenFilter)
    {
        if (string.IsNullOrWhiteSpace(customerTokenFilter)) return true;
        return _devices.TryGetValue(deviceId, out var rec) &&
               string.Equals(rec.CustomerToken, customerTokenFilter, StringComparison.Ordinal);
    }

    public string? FindConnectionByRemoteId(string remoteId, string? customerTokenFilter = null)
    {
        var normalized = remoteId.Replace(" ", string.Empty).Trim();
        return _devices.Values
            .FirstOrDefault(d => d.IsOnline &&
                                 d.RemoteId.Replace(" ", string.Empty) == normalized &&
                                 (string.IsNullOrWhiteSpace(customerTokenFilter) ||
                                  string.Equals(d.CustomerToken, customerTokenFilter, StringComparison.Ordinal)))
            ?.ConnectionId;
    }

    public TicketDto AddTicket(TicketDto ticket)
    {
        _tickets[ticket.Id] = ticket;
        PersistentStoreHelper.Save(TicketsFileName, _tickets.Values.ToList());
        return ticket;
    }

    public TicketDto? UpdateTicketStatus(string id, string status)
    {
        if (!_tickets.TryGetValue(id, out var existing)) return null;
        var updated = existing with { Status = status };
        _tickets[id] = updated;
        PersistentStoreHelper.Save(TicketsFileName, _tickets.Values.ToList());
        return updated;
    }

    public IReadOnlyList<TicketDto> GetTickets() =>
        _tickets.Values.OrderByDescending(t => t.CreatedAtUtc).ToList();

    public IReadOnlyList<AlertEventDto> GetAlerts() => alertEngine.GetAlerts();
}
