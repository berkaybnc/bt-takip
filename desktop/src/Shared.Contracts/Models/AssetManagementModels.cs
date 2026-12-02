namespace Shared.Contracts.Models;

public sealed record ManualAssetDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string AssetTag { get; init; } = string.Empty;
    public string DeviceType { get; init; } = "Masaüstü Bilgisayar";
    public string Name { get; init; } = string.Empty;
    public string SerialNumber { get; init; } = string.Empty;
    public string Manufacturer { get; init; } = string.Empty;
    public string Model { get; init; } = string.Empty;
    public string Department { get; init; } = "Genel";
    public bool IsDeleted { get; init; }
    public DateTime? DeletedAtUtc { get; init; }
    public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record WarrantyRecordDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string DeviceId { get; init; } = string.Empty;
    public string AssetName { get; init; } = string.Empty;
    public string SerialNumber { get; init; } = string.Empty;
    public string Vendor { get; init; } = string.Empty;
    public string CoverageLevel { get; init; } = "Standart";
    public DateTime PurchaseDate { get; init; } = DateTime.UtcNow;
    public DateTime ExpiryDate { get; init; } = DateTime.UtcNow.AddYears(2);
    public string? DocumentName { get; init; }
    public int DaysRemaining => (int)Math.Ceiling((ExpiryDate.Date - DateTime.UtcNow.Date).TotalDays);
    public string Status => DaysRemaining < 0 ? "Süresi Dolmuş" : DaysRemaining <= 30 ? "Yaklaşıyor" : "Aktif";
}

public sealed record SoftwareLicenseDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string SoftwareName { get; init; } = string.Empty;
    public string LicenseKey { get; init; } = string.Empty;
    public string Tier { get; init; } = "Standart"; // OEM | Retail | Kutu | Yıllık Abonelik | Standart
    public string BillingCycle { get; init; } = "Yıllık"; // Aylık | Yıllık | Tek Seferlik
    public int TotalSeats { get; init; } = 1;
    public List<string> AssignedDeviceIds { get; init; } = new();
    public string PurchaseDate { get; init; } = string.Empty;
    public string CompanyName { get; init; } = string.Empty;
    public string Location { get; init; } = string.Empty;
    public string StorageLocation { get; init; } = string.Empty;
    public string AssignedPerson { get; init; } = string.Empty;
    public string MicrosoftAccount { get; init; } = string.Empty;
    public string AccountPassword { get; init; } = string.Empty;
    public string Notes { get; init; } = string.Empty;
    public string BirthDate { get; init; } = string.Empty;
    public DateTime ExpiryDate { get; init; } = DateTime.UtcNow.AddYears(1);
    public int DaysRemaining => (int)Math.Ceiling((ExpiryDate.Date - DateTime.UtcNow.Date).TotalDays);
}

public sealed record CreateCredentialRequestDto
{
    public string Title { get; init; } = string.Empty;
    public string TargetHost { get; init; } = string.Empty;
    public string Protocol { get; init; } = "RDP"; // RDP | SSH | Web | Database
    public string Username { get; init; } = string.Empty;
    public string PlainSecret { get; init; } = string.Empty;
    public string Notes { get; init; } = string.Empty;
}

public sealed record CredentialSummaryDto
{
    public string Id { get; init; } = string.Empty;
    public string Title { get; init; } = string.Empty;
    public string TargetHost { get; init; } = string.Empty;
    public string Protocol { get; init; } = "RDP";
    public string Username { get; init; } = string.Empty;
    public string Notes { get; init; } = string.Empty;
    public DateTime CreatedAtUtc { get; init; }
    public int AccessCount { get; init; }
}

public sealed record SoftwarePackageDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string Name { get; init; } = string.Empty;
    public string Version { get; init; } = "1.0.0";
    public string TargetOs { get; init; } = "All"; // Windows | macOS | Linux | All
    public string BundleName { get; init; } = "Genel";
    public string InstallCommand { get; init; } = string.Empty;
}

public sealed record SoftwareDeploymentCommandDto
{
    public string DeploymentId { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string PackageId { get; init; } = string.Empty;
    public string PackageName { get; init; } = string.Empty;
    public string InstallCommand { get; init; } = string.Empty;
    public DateTime DispatchedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record SmartGroupDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string Name { get; init; } = string.Empty;
    public string OsFilter { get; init; } = "All";
    public string DepartmentFilter { get; init; } = "All";
    public string MaintenanceWindow { get; init; } = "Pazar 02:00-04:00";
}

public sealed record TicketStatusUpdateDto
{
    public string Status { get; init; } = "Devam Ediyor"; // Yeni | Devam Ediyor | Çözüldü | Kapandı
}
