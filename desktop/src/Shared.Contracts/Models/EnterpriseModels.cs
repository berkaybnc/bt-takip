namespace Shared.Contracts.Models;

public sealed record OrganizationDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string Name { get; init; } = string.Empty;
    public string RoleType { get; init; } = "Customer"; // PlatformAdmin | Partner | Customer
    public string? ParentOrgId { get; init; }
    public string CustomerToken { get; init; } = Guid.NewGuid().ToString("N");
    public string PlanTier { get; init; } = "Standard"; // Free | Basic | Standard | Enterprise | Demo
    public int MaxDevices { get; init; } = 5;
    public DateTime? TrialEndsAtUtc { get; init; }
    public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record PlanFeatureMatrixDto
{
    public string Tier { get; init; } = string.Empty;
    public string InventoryLevel { get; init; } = string.Empty;
    public int? MaxDevices { get; init; } // null = Unlimited
    public bool SoftwareWarrantyTracking { get; init; }
    public bool DepartmentRecycleBin { get; init; } = true;
    public bool SoftwareDeployment { get; init; }
    public bool SmartGroups { get; init; }
    public string AlertsLevel { get; init; } = string.Empty;
    public string ReportingLevel { get; init; } = string.Empty;
    public bool BenchmarkNetwork { get; init; }
    public bool RbacAnd2Fa { get; init; }
    public bool CredentialVault { get; init; }
    public bool RansomwareProtection { get; init; }
    public bool ComplianceCve { get; init; }
    public string RemoteDesktopPolicy { get; init; } = string.Empty;
    public string TicketLevel { get; init; } = string.Empty;
    public string TechnicalSupport { get; init; } = string.Empty;
}

public sealed record TwoFactorSetupDto
{
    public string Email { get; init; } = string.Empty;
    public string SecretBase32 { get; init; } = string.Empty;
    public string OtpAuthUri { get; init; } = string.Empty;
}

public sealed record TwoFactorVerifyRequestDto
{
    public string Email { get; init; } = string.Empty;
    public string Code { get; init; } = string.Empty;
}

public sealed record CveFindingDto
{
    public string CveId { get; init; } = string.Empty;
    public string SoftwareName { get; init; } = string.Empty;
    public string InstalledVersion { get; init; } = string.Empty;
    public string Severity { get; init; } = "High"; // Medium | High | Critical
    public string Summary { get; init; } = string.Empty;
    public string Remediation { get; init; } = string.Empty;
}

public sealed record ComplianceReportDto
{
    public string DeviceId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public int ComplianceScore { get; init; } // 0-100
    public bool AntivirusCompliant { get; init; }
    public bool FirewallCompliant { get; init; }
    public List<CveFindingDto> CveFindings { get; init; } = new();
    public DateTime EvaluatedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record RansomwareAlertDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string DeviceId { get; init; } = string.Empty;
    public string Hostname { get; init; } = string.Empty;
    public string AffectedDirectory { get; init; } = string.Empty;
    public int ModifiedFilesPerMinute { get; init; }
    public string SuspiciousExtension { get; init; } = string.Empty;
    public DateTime DetectedAtUtc { get; init; } = DateTime.UtcNow;
}
