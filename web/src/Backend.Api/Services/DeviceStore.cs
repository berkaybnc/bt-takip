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
    public string AssignedUser { get; set; } = string.Empty;
    public string PreviousUser { get; set; } = string.Empty;
    public string UserEmail { get; set; } = string.Empty;
    public string AccountType { get; set; } = string.Empty;
    public string PhysicalLocation { get; set; } = string.Empty;
    public string MicrosoftAccount { get; set; } = string.Empty;
    public string MicrosoftPassword { get; set; } = string.Empty;
    public bool RustDeskInstalled { get; set; }
    public string? RustDeskPassword { get; set; }
    public string? RustDeskStatusMessage { get; set; }
    public DeviceLocationDto? Location { get; set; }
    public HardwareInventoryDto? LatestInventory { get; set; }
    public TelemetrySnapshotDto? LatestTelemetry { get; set; }
    public AdvancedMonitoringSnapshotDto? LatestMonitoring { get; set; }
    public ConcurrentQueue<DeviceTelemetryPointDto> TelemetryHistory { get; } = new();
}

internal sealed class PersistedDeviceRecord
{
    public string DeviceId { get; set; } = string.Empty;
    public string RemoteId { get; set; } = string.Empty;
    public string CustomerToken { get; set; } = string.Empty;
    public DateTime LastSeenUtc { get; set; } = DateTime.UtcNow;
    public string Tag { get; set; } = string.Empty;
    public string Department { get; set; } = string.Empty;
    public string Notes { get; set; } = string.Empty;
    public string AssignedUser { get; set; } = string.Empty;
    public string PreviousUser { get; set; } = string.Empty;
    public string UserEmail { get; set; } = string.Empty;
    public string AccountType { get; set; } = string.Empty;
    public string PhysicalLocation { get; set; } = string.Empty;
    public string MicrosoftAccount { get; set; } = string.Empty;
    public string MicrosoftPassword { get; set; } = string.Empty;
    public bool RustDeskInstalled { get; set; }
    public string? RustDeskPassword { get; set; }
    public string? RustDeskStatusMessage { get; set; }
    public DeviceLocationDto? Location { get; set; }
    public HardwareInventoryDto? LatestInventory { get; set; }
    public TelemetrySnapshotDto? LatestTelemetry { get; set; }
    public AdvancedMonitoringSnapshotDto? LatestMonitoring { get; set; }
    public List<DeviceTelemetryPointDto> TelemetryHistory { get; set; } = [];
}

public sealed record ActivityPointDto(DateTime TimestampUtc, int OnlineCount, int TotalCount);

public sealed class DeviceStore(AlertEngine alertEngine, TenantLicenseService tenants)
{
    private const string DevicesFileName = "devices.json";
    private const string TicketsFileName = "tickets.json";
    private readonly ConcurrentDictionary<string, DeviceRecord> _devices = LoadPersistedDevices();
    private readonly ConcurrentDictionary<string, string> _connectionToDevice = new();
    private readonly ConcurrentDictionary<string, TicketDto> _tickets = LoadPersistedTickets();
    private readonly ConcurrentQueue<ActivityPointDto> _activityHistory = new();
    private readonly object _persistLock = new();
    private DateTime _lastActivitySampleUtc = DateTime.MinValue;
    private DateTime _lastDevicesPersistUtc = DateTime.MinValue;

    private static ConcurrentDictionary<string, DeviceRecord> LoadPersistedDevices()
    {
        var dict = new ConcurrentDictionary<string, DeviceRecord>();
        var saved = PersistentStoreHelper.Load<List<PersistedDeviceRecord>>(DevicesFileName);
        if (saved is not null)
        {
            foreach (var p in saved.OrderByDescending(x => x.LastSeenUtc))
            {
                if (string.IsNullOrWhiteSpace(p.DeviceId)) continue;
                var rec = new DeviceRecord
                {
                    DeviceId = p.DeviceId,
                    RemoteId = p.RemoteId,
                    CustomerToken = p.CustomerToken,
                    IsOnline = false,
                    LastSeenUtc = p.LastSeenUtc,
                    Tag = p.Tag,
                    Department = p.Department,
                    Notes = p.Notes,
                    AssignedUser = p.AssignedUser,
                    PreviousUser = p.PreviousUser,
                    UserEmail = p.UserEmail,
                    AccountType = p.AccountType,
                    PhysicalLocation = p.PhysicalLocation,
                    MicrosoftAccount = p.MicrosoftAccount,
                    MicrosoftPassword = p.MicrosoftPassword,
                    RustDeskInstalled = p.RustDeskInstalled || (p.LatestInventory?.RustDeskInstalled ?? false),
                    RustDeskPassword = p.RustDeskPassword,
                    RustDeskStatusMessage = p.RustDeskStatusMessage,
                    Location = p.Location,
                    LatestInventory = p.LatestInventory,
                    LatestTelemetry = p.LatestTelemetry,
                    LatestMonitoring = p.LatestMonitoring
                };
                foreach (var pt in p.TelemetryHistory.TakeLast(120))
                    rec.TelemetryHistory.Enqueue(pt);

                var existingDup = FindDuplicateRecord(dict.Values, rec.DeviceId, rec.LatestInventory?.SerialNumber, rec.LatestInventory?.Hostname ?? rec.LatestTelemetry?.Hostname);
                if (existingDup is not null)
                {
                    MergeMetadataInto(existingDup, rec);
                    continue;
                }

                dict[rec.DeviceId] = rec;
            }

            if (dict.Count < saved.Count)
            {
                var deduped = dict.Values.Select(d => new PersistedDeviceRecord
                {
                    DeviceId = d.DeviceId,
                    RemoteId = d.RemoteId,
                    CustomerToken = d.CustomerToken,
                    LastSeenUtc = d.LastSeenUtc,
                    Tag = d.Tag,
                    Department = d.Department,
                    Notes = d.Notes,
                    Location = d.Location,
                    LatestInventory = d.LatestInventory,
                    LatestTelemetry = d.LatestTelemetry,
                    LatestMonitoring = d.LatestMonitoring,
                    TelemetryHistory = d.TelemetryHistory.TakeLast(120).ToList()
                }).ToList();
                PersistentStoreHelper.Save(DevicesFileName, deduped);
            }
        }
        return dict;
    }

    private void PersistDevices(bool force = false)
    {
        var now = DateTime.UtcNow;
        if (!force && (now - _lastDevicesPersistUtc).TotalSeconds < 30) return;

        lock (_persistLock)
        {
            if (!force && (DateTime.UtcNow - _lastDevicesPersistUtc).TotalSeconds < 30) return;
            _lastDevicesPersistUtc = DateTime.UtcNow;

            var snapshot = _devices.Values.Select(d => new PersistedDeviceRecord
            {
                DeviceId = d.DeviceId,
                RemoteId = d.RemoteId,
                CustomerToken = d.CustomerToken,
                LastSeenUtc = d.LastSeenUtc,
                Tag = d.Tag,
                Department = d.Department,
                Notes = d.Notes,
                AssignedUser = d.AssignedUser,
                PreviousUser = d.PreviousUser,
                UserEmail = d.UserEmail,
                AccountType = d.AccountType,
                PhysicalLocation = d.PhysicalLocation,
                MicrosoftAccount = d.MicrosoftAccount,
                MicrosoftPassword = d.MicrosoftPassword,
                RustDeskInstalled = d.RustDeskInstalled,
                RustDeskPassword = d.RustDeskPassword,
                RustDeskStatusMessage = d.RustDeskStatusMessage,
                Location = d.Location,
                LatestInventory = d.LatestInventory,
                LatestTelemetry = d.LatestTelemetry,
                LatestMonitoring = d.LatestMonitoring,
                TelemetryHistory = d.TelemetryHistory.TakeLast(120).ToList()
            }).ToList();

            PersistentStoreHelper.Save(DevicesFileName, snapshot);
        }
    }

    private static bool IsPlaceholder(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return true;
        var v = value.Trim();
        return v is "-" or "N/A" or "NaN" or "Unknown" or "Unknown OS" or "Bilinmiyor" or "Tespit Edilemedi";
    }

    private static string KeepBest(string? incoming, string? existing) =>
        !IsPlaceholder(incoming) ? incoming!.Trim() : (!IsPlaceholder(existing) ? existing!.Trim() : (incoming ?? existing ?? string.Empty));

    private static HardwareInventoryDto MergeInventory(HardwareInventoryDto? existing, HardwareInventoryDto incoming)
    {
        if (existing is null) return incoming;
        return new HardwareInventoryDto
        {
            DeviceId = incoming.DeviceId,
            RemoteId = KeepBest(incoming.RemoteId, existing.RemoteId),
            Hostname = KeepBest(incoming.Hostname, existing.Hostname),
            OsName = KeepBest(incoming.OsName, existing.OsName),
            OsVersion = KeepBest(incoming.OsVersion, existing.OsVersion),
            OsProductKey = KeepBest(incoming.OsProductKey, existing.OsProductKey),
            OsLicenseStatus = KeepBest(incoming.OsLicenseStatus, existing.OsLicenseStatus),
            OfficeLicenseInfo = KeepBest(incoming.OfficeLicenseInfo, existing.OfficeLicenseInfo),
            Architecture = KeepBest(incoming.Architecture, existing.Architecture),
            CpuModel = KeepBest(
                incoming.CpuModel,
                existing.CpuModel.Contains("Family ", StringComparison.OrdinalIgnoreCase) && existing.CpuModel.Contains("Stepping ", StringComparison.OrdinalIgnoreCase)
                    ? string.Empty
                    : existing.CpuModel),
            CpuCores = incoming.CpuCores > 0 ? incoming.CpuCores : existing.CpuCores,
            TotalRamMb = incoming.TotalRamMb > 0 ? incoming.TotalRamMb : existing.TotalRamMb,
            RamType = KeepBest(incoming.RamType, existing.RamType),
            Manufacturer = KeepBest(incoming.Manufacturer, existing.Manufacturer),
            Model = KeepBest(incoming.Model, existing.Model),
            SerialNumber = KeepBest(incoming.SerialNumber, existing.SerialNumber),
            BiosVersion = KeepBest(incoming.BiosVersion, existing.BiosVersion),
            GpuModel = KeepBest(incoming.GpuModel, existing.GpuModel),
            ChassisType = KeepBest(incoming.ChassisType, existing.ChassisType),
            VirtualizationType = KeepBest(incoming.VirtualizationType, existing.VirtualizationType),
            DomainName = KeepBest(incoming.DomainName, existing.DomainName),
            ActiveUser = KeepBest(incoming.ActiveUser, existing.ActiveUser),
            DetectedUserEmail = KeepBest(incoming.DetectedUserEmail, existing.DetectedUserEmail),
            DetectedAccountType = KeepBest(incoming.DetectedAccountType, existing.DetectedAccountType),
            DetectedMicrosoftAccount = KeepBest(incoming.DetectedMicrosoftAccount, existing.DetectedMicrosoftAccount),
            AgentVersion = KeepBest(incoming.AgentVersion, existing.AgentVersion),
            CustomerToken = !string.IsNullOrWhiteSpace(incoming.CustomerToken) ? incoming.CustomerToken : existing.CustomerToken,
            Disks = incoming.Disks.Count > 0 ? incoming.Disks : existing.Disks,
            NetworkInterfaces = incoming.NetworkInterfaces.Count > 0 ? incoming.NetworkInterfaces : existing.NetworkInterfaces,
            InstalledSoftware = incoming.InstalledSoftware.Count > 0 ? incoming.InstalledSoftware : existing.InstalledSoftware,
            CollectedAtUtc = incoming.CollectedAtUtc
        };
    }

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

    private static bool IsGenericSerial(string? serial)
    {
        if (IsPlaceholder(serial)) return true;
        var s = serial!.Trim();
        return s.Equals("To Be Filled By O.E.M.", StringComparison.OrdinalIgnoreCase) ||
               s.Equals("Default string", StringComparison.OrdinalIgnoreCase) ||
               s.Equals("System Serial Number", StringComparison.OrdinalIgnoreCase) ||
               s.Equals("None", StringComparison.OrdinalIgnoreCase) ||
               s.All(c => c == '0' || c == '-');
    }

    private static DeviceRecord? FindDuplicateRecord(
        IEnumerable<DeviceRecord> records,
        string incomingDeviceId,
        string? incomingSerial,
        string? incomingHostname)
    {
        var hasSerial = !IsGenericSerial(incomingSerial);
        var hasHost = !IsPlaceholder(incomingHostname);
        if (!hasSerial && !hasHost) return null;

        return records.FirstOrDefault(r =>
        {
            if (string.Equals(r.DeviceId, incomingDeviceId, StringComparison.OrdinalIgnoreCase)) return false;
            var rSerial = r.LatestInventory?.SerialNumber;
            if (hasSerial && !IsGenericSerial(rSerial) &&
                string.Equals(rSerial!.Trim(), incomingSerial!.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;

            var rHost = r.LatestInventory?.Hostname ?? r.LatestTelemetry?.Hostname;
            if (hasHost && !IsPlaceholder(rHost) &&
                string.Equals(rHost!.Trim(), incomingHostname!.Trim(), StringComparison.OrdinalIgnoreCase))
                return true;

            return false;
        });
    }

    private static void MergeMetadataInto(DeviceRecord target, DeviceRecord source)
    {
        if (string.IsNullOrWhiteSpace(target.CustomerToken) && !string.IsNullOrWhiteSpace(source.CustomerToken))
            target.CustomerToken = source.CustomerToken;
        if (string.IsNullOrWhiteSpace(target.Tag) && !string.IsNullOrWhiteSpace(source.Tag))
            target.Tag = source.Tag;
        if (string.IsNullOrWhiteSpace(target.Department) && !string.IsNullOrWhiteSpace(source.Department))
            target.Department = source.Department;
        if (string.IsNullOrWhiteSpace(target.Notes) && !string.IsNullOrWhiteSpace(source.Notes))
            target.Notes = source.Notes;
        if (target.Location is null && source.Location is not null)
            target.Location = source.Location;
        if (target.LatestInventory is not null && source.LatestInventory is not null)
            target.LatestInventory = MergeInventory(source.LatestInventory, target.LatestInventory);
        else if (target.LatestInventory is null && source.LatestInventory is not null)
            target.LatestInventory = source.LatestInventory;
        if (target.LatestMonitoring is null && source.LatestMonitoring is not null)
            target.LatestMonitoring = source.LatestMonitoring;
    }

    public DeviceRecord UpsertInventory(string connectionId, HardwareInventoryDto inventory)
    {
        _connectionToDevice[connectionId] = inventory.DeviceId;
        HardwareInventoryDto? previousInventory = null;

        // If this physical machine previously registered under a different DeviceId (e.g. MAC change),
        // merge its metadata/organization into the incoming record and remove the stale duplicate.
        DeviceRecord? mergedFromDup = null;
        var dup = FindDuplicateRecord(_devices.Values, inventory.DeviceId, inventory.SerialNumber, inventory.Hostname);
        if (dup is not null && _devices.TryRemove(dup.DeviceId, out var removedDup))
        {
            mergedFromDup = removedDup;
        }

        var record = _devices.AddOrUpdate(
            inventory.DeviceId,
            _ =>
            {
                var created = new DeviceRecord
                {
                    DeviceId = inventory.DeviceId,
                    ConnectionId = connectionId,
                    RemoteId = inventory.RemoteId,
                    CustomerToken = inventory.CustomerToken,
                    RustDeskInstalled = inventory.RustDeskInstalled,
                    IsOnline = true,
                    LastSeenUtc = DateTime.UtcNow,
                    LatestInventory = inventory
                };
                if (mergedFromDup is not null) MergeMetadataInto(created, mergedFromDup);
                return created;
            },
            (_, existing) =>
            {
                if (mergedFromDup is not null) MergeMetadataInto(existing, mergedFromDup);
                previousInventory = existing.LatestInventory;
                existing.ConnectionId = connectionId;
                existing.RemoteId = KeepBest(inventory.RemoteId, existing.RemoteId);
                if (inventory.RustDeskInstalled) existing.RustDeskInstalled = true;
                if (!string.IsNullOrWhiteSpace(inventory.CustomerToken))
                    existing.CustomerToken = inventory.CustomerToken;
                existing.IsOnline = true;
                existing.LastSeenUtc = DateTime.UtcNow;
                existing.LatestInventory = MergeInventory(existing.LatestInventory, inventory);
                return existing;
            });

        alertEngine.EvaluateInventoryDiff(previousInventory, record.LatestInventory ?? inventory);
        RecordActivitySample();
        PersistDevices(force: true);
        return record;
    }

    public void UpdateRustDeskInfo(string deviceId, bool installed, string remoteId, string? password, string details)
    {
        if (_devices.TryGetValue(deviceId, out var rec))
        {
            rec.RustDeskInstalled = installed;
            if (!string.IsNullOrWhiteSpace(remoteId)) rec.RemoteId = remoteId.Trim();
            if (!string.IsNullOrWhiteSpace(password)) rec.RustDeskPassword = password.Trim();
            if (!string.IsNullOrWhiteSpace(details)) rec.RustDeskStatusMessage = details.Trim();
            PersistDevices(force: true);
        }
    }

    public bool DeleteDevice(string deviceId)
    {
        if (!_devices.TryRemove(deviceId, out _)) return false;
        PersistDevices(force: true);
        return true;
    }

    public void ClearAllDevices()
    {
        _devices.Clear();
        _connectionToDevice.Clear();
        _tickets.Clear();
        while (_activityHistory.TryDequeue(out _)) { }
        PersistDevices(force: true);
        PersistentStoreHelper.Save(TicketsFileName, new List<TicketDto>());
    }

    public DeviceRecord? GetDeviceRecord(string deviceId) =>
        _devices.TryGetValue(deviceId, out var rec) ? rec : null;

    public string? GetOnlineConnectionId(string deviceId) =>
        _devices.TryGetValue(deviceId, out var rec) && rec.IsOnline && !string.IsNullOrWhiteSpace(rec.ConnectionId)
            ? rec.ConnectionId
            : null;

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
                existing.RemoteId = KeepBest(telemetry.RemoteId, existing.RemoteId);
                existing.IsOnline = true;
                existing.LastSeenUtc = DateTime.UtcNow;
                existing.LatestTelemetry = telemetry with
                {
                    AntivirusStatus = KeepBest(telemetry.AntivirusStatus, existing.LatestTelemetry?.AntivirusStatus),
                    FirewallStatus = KeepBest(telemetry.FirewallStatus, existing.LatestTelemetry?.FirewallStatus),
                    ActiveUser = KeepBest(telemetry.ActiveUser, existing.LatestTelemetry?.ActiveUser)
                };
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
        PersistDevices(force: false);
        return record;
    }

    public IReadOnlyList<DeviceTelemetryPointDto> GetDeviceHistory(string deviceId) =>
        _devices.TryGetValue(deviceId, out var rec) ? rec.TelemetryHistory.ToList() : [];

    public DeviceSummaryDto? UpdateDeviceMeta(string deviceId, DeviceMetaUpdateDto meta)
    {
        if (!_devices.TryGetValue(deviceId, out var rec)) return null;
        rec.Tag = (meta.Tag ?? string.Empty).Trim();
        rec.Department = (meta.Department ?? string.Empty).Trim();
        rec.Notes = (meta.Notes ?? string.Empty).Trim();
        rec.AssignedUser = (meta.AssignedUser ?? string.Empty).Trim();
        rec.PreviousUser = (meta.PreviousUser ?? string.Empty).Trim();
        rec.UserEmail = (meta.UserEmail ?? string.Empty).Trim();
        rec.AccountType = (meta.AccountType ?? string.Empty).Trim();
        rec.PhysicalLocation = (meta.PhysicalLocation ?? string.Empty).Trim();
        rec.MicrosoftAccount = (meta.MicrosoftAccount ?? string.Empty).Trim();
        rec.MicrosoftPassword = (meta.MicrosoftPassword ?? string.Empty).Trim();
        PersistDevices(force: true);
        return GetDevice(deviceId);
    }

    public DeviceSummaryDto? AssignCompany(string deviceId, string customerToken)
    {
        if (!_devices.TryGetValue(deviceId, out var rec)) return null;
        rec.CustomerToken = customerToken.Trim();
        if (rec.LatestInventory is not null)
        {
            rec.LatestInventory = rec.LatestInventory with { CustomerToken = rec.CustomerToken };
        }
        PersistDevices(force: true);
        return GetDevice(deviceId);
    }

    public bool NeedsLocationUpdate(string deviceId, string? publicIp)
    {
        if (string.IsNullOrWhiteSpace(publicIp)) return false;
        if (!_devices.TryGetValue(deviceId, out var rec)) return true;
        return rec.Location is null ||
               !string.Equals(rec.Location.PublicIp, publicIp, StringComparison.OrdinalIgnoreCase);
    }

    public void UpdateLocation(string deviceId, DeviceLocationDto location)
    {
        if (_devices.TryGetValue(deviceId, out var rec))
        {
            rec.Location = location;
            PersistDevices(force: true);
        }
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
        PersistDevices(force: false);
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
            PersistDevices(force: true);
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
                    ActiveUser = !string.IsNullOrWhiteSpace(d.LatestInventory?.ActiveUser) && !d.LatestInventory.ActiveUser.Equals("SYSTEM", StringComparison.OrdinalIgnoreCase)
                        ? d.LatestInventory.ActiveUser
                        : (d.LatestTelemetry?.ActiveUser ?? d.LatestInventory?.ActiveUser ?? "-"),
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
                    AssignedUser = d.AssignedUser,
                    PreviousUser = d.PreviousUser,
                    UserEmail = !string.IsNullOrWhiteSpace(d.UserEmail) ? d.UserEmail : (d.LatestInventory?.DetectedUserEmail ?? string.Empty),
                    AccountType = !string.IsNullOrWhiteSpace(d.AccountType) ? d.AccountType : (d.LatestInventory?.DetectedAccountType ?? string.Empty),
                    PhysicalLocation = d.PhysicalLocation,
                    MicrosoftAccount = !string.IsNullOrWhiteSpace(d.MicrosoftAccount) ? d.MicrosoftAccount : (d.LatestInventory?.DetectedMicrosoftAccount ?? string.Empty),
                    MicrosoftPassword = d.MicrosoftPassword,
                    RustDeskInstalled = d.RustDeskInstalled || (d.LatestInventory?.RustDeskInstalled ?? false),
                    RustDeskPassword = d.RustDeskPassword,
                    RustDeskStatusMessage = d.RustDeskStatusMessage,
                    OpenPorts = d.LatestTelemetry?.OpenPorts ?? [],
                    LastSeenUtc = d.LastSeenUtc,
                    Location = d.Location,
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
