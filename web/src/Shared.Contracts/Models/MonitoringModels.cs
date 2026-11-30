namespace Shared.Contracts.Models;

public sealed record ThermalSensorDto
{
    public double? CpuTempCelsius { get; init; }
    public double? GpuTempCelsius { get; init; }
    public double? MotherboardTempCelsius { get; init; }
    public int? CpuFanRpm { get; init; }
    public int? SystemFanRpm { get; init; }
    public Dictionary<string, double> DiskTempsCelsius { get; init; } = new();
}

public sealed record SmartDiskHealthDto
{
    public string DriveName { get; init; } = string.Empty;
    public string Model { get; init; } = string.Empty;
    public string Status { get; init; } = "PASS"; // PASS | WARN | FAIL
    public double? TempCelsius { get; init; }
    public int PowerOnDays { get; init; }
    public int HealthPercent { get; init; } = 100;
    public int BadSectors { get; init; }
    public double TotalWrittenTb { get; init; }
}

public sealed record RunningProcessDto
{
    public int Pid { get; init; }
    public string Name { get; init; } = string.Empty;
    public double MemoryMb { get; init; }
    public string Status { get; init; } = "Running";
}

public sealed record UpdateStatusDto
{
    public string LastUpdateDate { get; init; } = "-";
    public int InstalledCount { get; init; }
    public int PendingCount { get; init; }
    public bool RebootRequired { get; init; }
    public bool AutoUpdateEnabled { get; init; } = true;
    public string ServiceStatus { get; init; } = "Çalışıyor";
    public List<string> RecentUpdates { get; init; } = new();
}

public sealed record SecurityRuleDefinitionDto
{
    public string Code { get; init; } = string.Empty;
    public string Name { get; init; } = string.Empty;
    public string Description { get; init; } = string.Empty;
    public string Severity { get; init; } = "Warning"; // Warning | Critical
}

public sealed record SecurityEventDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8];
    public string DeviceId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public string RuleCode { get; init; } = string.Empty;
    public string RuleName { get; init; } = string.Empty;
    public string Severity { get; init; } = "Warning";
    public string Details { get; init; } = string.Empty;
    public DateTime DetectedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record AdvancedMonitoringSnapshotDto
{
    public string DeviceId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public ThermalSensorDto Thermal { get; init; } = new();
    public List<SmartDiskHealthDto> SmartDisks { get; init; } = new();
    public List<RunningProcessDto> TopProcesses { get; init; } = new();
    public UpdateStatusDto UpdateStatus { get; init; } = new();
    public List<SecurityEventDto> SecurityEvents { get; init; } = new();
    public DateTime CollectedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record AlertRuleConfigDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8];
    public string Name { get; init; } = string.Empty;
    public string RuleType { get; init; } = string.Empty;
    // CpuUsage | RamUsage | DiskUsage | AntivirusOff | FirewallOff | IpChanged | SoftwareChanged | ServiceStopped | SecurityRule
    public double Threshold { get; init; }
    public string Severity { get; init; } = "Warning"; // Info | Warning | Critical
    public bool Enabled { get; init; } = true;
    public string? EmailTarget { get; init; }
    public string? WebhookUrl { get; init; }
}
