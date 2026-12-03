namespace Shared.Contracts.Models;

public sealed record AgentConfigDto
{
    public string ServerUrl { get; init; } = "http://localhost:5100";
    public string CustomerToken { get; init; } = "demo-org-token";
    public string RemoteId { get; init; } = string.Empty;
    public string UnattendedPasswordHash { get; init; } = string.Empty;
    public int TelemetryIntervalSeconds { get; init; } = 10;
    public int InventoryIntervalMinutes { get; init; } = 30;
}

public sealed record DiskInfoDto
{
    public string Name { get; init; } = string.Empty;
    public string FileSystem { get; init; } = string.Empty;
    public double TotalGb { get; init; }
    public double FreeGb { get; init; }
    public double UsedPercent => TotalGb > 0 ? Math.Round((TotalGb - FreeGb) / TotalGb * 100.0, 1) : 0;
}

public sealed record NetworkInterfaceDto
{
    public string Name { get; init; } = string.Empty;
    public string IpAddress { get; init; } = string.Empty;
    public string MacAddress { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public string GatewayIp { get; init; } = string.Empty;
    public string DnsServers { get; init; } = string.Empty;
    public long LinkSpeedMbps { get; init; }
    public double BytesSentMb { get; init; }
    public double BytesReceivedMb { get; init; }
}

public sealed record InstalledSoftwareDto
{
    public string Name { get; init; } = string.Empty;
    public string Version { get; init; } = string.Empty;
    public string Publisher { get; init; } = string.Empty;
    public string LicenseInfo { get; init; } = string.Empty;
}

public sealed record HardwareInventoryDto
{
    public string DeviceId { get; init; } = string.Empty;
    public string RemoteId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public string OsName { get; init; } = string.Empty;
    public string OsVersion { get; init; } = string.Empty;
    public string OsProductKey { get; init; } = string.Empty;
    public string OsLicenseStatus { get; init; } = string.Empty;
    public string OfficeLicenseInfo { get; init; } = string.Empty;
    public string Architecture { get; init; } = string.Empty;
    public string CpuModel { get; init; } = string.Empty;
    public int CpuCores { get; init; }
    public long TotalRamMb { get; init; }
    public string RamType { get; init; } = string.Empty; // DDR3 | DDR4 | DDR5 | LPDDR5
    public string Manufacturer { get; init; } = string.Empty;
    public string Model { get; init; } = string.Empty;
    public string SerialNumber { get; init; } = string.Empty;
    public string BiosVersion { get; init; } = string.Empty;
    public string GpuModel { get; init; } = string.Empty;
    public string ChassisType { get; init; } = string.Empty; // Laptop | Masaüstü | Sunucu
    public string VirtualizationType { get; init; } = "Fiziksel";
    public string DomainName { get; init; } = string.Empty;
    public string ActiveUser { get; init; } = string.Empty;
    public string DetectedUserEmail { get; init; } = string.Empty;
    public string DetectedAccountType { get; init; } = string.Empty;
    public string DetectedMicrosoftAccount { get; init; } = string.Empty;
    public string AgentVersion { get; init; } = "1.0.0";
    public string CustomerToken { get; init; } = string.Empty;
    public bool RustDeskInstalled { get; init; }
    public List<DiskInfoDto> Disks { get; init; } = new();
    public List<NetworkInterfaceDto> NetworkInterfaces { get; init; } = new();
    public List<InstalledSoftwareDto> InstalledSoftware { get; init; } = new();
    public DateTime CollectedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record TelemetrySnapshotDto
{
    public string DeviceId { get; init; } = string.Empty;
    public string RemoteId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public double CpuUsagePercent { get; init; }
    public double RamUsagePercent { get; init; }
    public long RamUsedMb { get; init; }
    public long RamTotalMb { get; init; }
    public double DiskUsagePercent { get; init; }
    public long UptimeSeconds { get; init; }
    public string ActiveUser { get; init; } = string.Empty;
    public string AntivirusStatus { get; init; } = "Unknown";
    public string FirewallStatus { get; init; } = "Unknown";
    public double? CpuTempCelsius { get; init; }
    public List<int> OpenPorts { get; init; } = new();
    public DateTime TimestampUtc { get; init; } = DateTime.UtcNow;
}

public sealed record DeviceSummaryDto
{
    public string DeviceId { get; init; } = string.Empty;
    public string RemoteId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public string CustomerToken { get; init; } = string.Empty;
    public string CompanyName { get; init; } = string.Empty;
    public string OsName { get; init; } = string.Empty;
    public string ActiveUser { get; init; } = string.Empty;
    public string AgentVersion { get; init; } = "1.0.0";
    public bool IsOnline { get; init; }
    public double CpuUsagePercent { get; init; }
    public double RamUsagePercent { get; init; }
    public double DiskUsagePercent { get; init; }
    public long UptimeSeconds { get; init; }
    public string AntivirusStatus { get; init; } = "Unknown";
    public string FirewallStatus { get; init; } = "Unknown";
    public string Tag { get; init; } = string.Empty;
    public string Department { get; init; } = string.Empty;
    public string Notes { get; init; } = string.Empty;
    public string AssignedUser { get; init; } = string.Empty;
    public string PreviousUser { get; init; } = string.Empty;
    public string UserEmail { get; init; } = string.Empty;
    public string AccountType { get; init; } = string.Empty;
    public string PhysicalLocation { get; init; } = string.Empty;
    public string MicrosoftAccount { get; init; } = string.Empty;
    public string MicrosoftPassword { get; init; } = string.Empty;
    public bool RustDeskInstalled { get; init; }
    public string? RustDeskPassword { get; init; }
    public string? RustDeskStatusMessage { get; init; }
    public List<int> OpenPorts { get; init; } = new();
    public DateTime LastSeenUtc { get; init; }
    public DeviceLocationDto? Location { get; init; }
    public HardwareInventoryDto? LatestInventory { get; init; }
}

public sealed record DeviceLocationDto
{
    public string PublicIp { get; init; } = string.Empty;
    public string City { get; init; } = string.Empty;
    public string Region { get; init; } = string.Empty;
    public string Country { get; init; } = string.Empty;
    public string Isp { get; init; } = string.Empty;
    public double Latitude { get; init; }
    public double Longitude { get; init; }
    public DateTime ResolvedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record DeviceMetaUpdateDto
{
    public string Tag { get; init; } = string.Empty;
    public string Department { get; init; } = string.Empty;
    public string Notes { get; init; } = string.Empty;
    public string AssignedUser { get; init; } = string.Empty;
    public string PreviousUser { get; init; } = string.Empty;
    public string UserEmail { get; init; } = string.Empty;
    public string AccountType { get; init; } = string.Empty;
    public string PhysicalLocation { get; init; } = string.Empty;
    public string MicrosoftAccount { get; init; } = string.Empty;
    public string MicrosoftPassword { get; init; } = string.Empty;
}

public sealed record DeviceTelemetryPointDto
{
    public DateTime TimestampUtc { get; init; }
    public double CpuUsagePercent { get; init; }
    public double RamUsagePercent { get; init; }
    public double DiskUsagePercent { get; init; }
}

public sealed record RemoteSessionRequestDto
{
    public string SessionId { get; init; } = Guid.NewGuid().ToString("N");
    public string TargetRemoteId { get; init; } = string.Empty;
    public string RequesterName { get; init; } = string.Empty;
    public string Mode { get; init; } = "RemoteControl"; // RemoteControl | FileTransfer
    public string? UnattendedPassword { get; init; }
}

public sealed record RemoteSignalMessageDto
{
    public string SessionId { get; init; } = string.Empty;
    public string TargetRemoteId { get; init; } = string.Empty;
    public string SignalType { get; init; } = string.Empty; // offer | answer | ice | status
    public string Payload { get; init; } = string.Empty;
}

public sealed record TicketDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string DeviceId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public string Category { get; init; } = "Donanım";
    public string Priority { get; init; } = "Orta"; // Düşük | Orta | Yüksek | Kritik
    public string Status { get; init; } = "Yeni"; // Yeni | Devam Ediyor | Çözüldü | Kapandı
    public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record AlertEventDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8];
    public string DeviceId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public string Severity { get; init; } = "Warning"; // Info | Warning | Critical
    public string RuleName { get; init; } = string.Empty;
    public string Message { get; init; } = string.Empty;
    public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
}
