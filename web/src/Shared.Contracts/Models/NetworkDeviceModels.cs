namespace Shared.Contracts.Models;

public sealed record SnmpPollTargetDto
{
    public string TargetId { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string DeviceType { get; init; } = "Diğer"; // QNAP | NAS | Firewall | Switch | Yazıcı | Diğer
    public string IpAddress { get; init; } = string.Empty;
    public int Port { get; init; } = 161;
    public string Community { get; init; } = "public";
    public string SnmpVersion { get; init; } = "SNMPv2c";
}

public sealed record SnmpPollResultDto
{
    public string TargetId { get; init; } = string.Empty;
    public string ScannerDeviceId { get; init; } = string.Empty;
    public bool Reachable { get; init; }
    public double PingMs { get; init; }
    public bool SnmpResponding { get; init; }
    public string SysName { get; init; } = string.Empty;
    public string SysDescr { get; init; } = string.Empty;
    public string SysLocation { get; init; } = string.Empty;
    public string UptimeFormatted { get; init; } = string.Empty;
    public double? CpuPercent { get; init; }
    public double? MemoryPercent { get; init; }
    public double? TemperatureC { get; init; }
    public string PortSummary { get; init; } = string.Empty;
    public string StorageSummary { get; init; } = string.Empty;
    public string DiskHealthSummary { get; init; } = string.Empty;
    public string TonerSummary { get; init; } = string.Empty;
    public long? PageCount { get; init; }
    public long? ActiveSessions { get; init; }
    public string StatusMessage { get; init; } = string.Empty;
    public DateTime PolledAtUtc { get; init; } = DateTime.UtcNow;
}
