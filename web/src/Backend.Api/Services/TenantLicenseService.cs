using System.Collections.Concurrent;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class TenantLicenseService
{
    private readonly ConcurrentDictionary<string, OrganizationDto> _orgs = new();

    public IReadOnlyList<PlanFeatureMatrixDto> PlanMatrix { get; } =
    [
        new()
        {
            Tier = "Free", InventoryLevel = "Temel", MaxDevices = 5,
            SoftwareWarrantyTracking = false, SoftwareDeployment = false, SmartGroups = false,
            AlertsLevel = "Temel", ReportingLevel = "Standart", BenchmarkNetwork = false,
            RbacAnd2Fa = false, CredentialVault = false, RansomwareProtection = false,
            ComplianceCve = false, RemoteDesktopPolicy = "Sınırlı (7g)", TicketLevel = "Temel",
            TechnicalSupport = "5/8 Mail"
        },
        new()
        {
            Tier = "Basic", InventoryLevel = "Temel", MaxDevices = null,
            SoftwareWarrantyTracking = true, SoftwareDeployment = true, SmartGroups = true,
            AlertsLevel = "Gelişmiş", ReportingLevel = "Özel", BenchmarkNetwork = false,
            RbacAnd2Fa = false, CredentialVault = false, RansomwareProtection = false,
            ComplianceCve = false, RemoteDesktopPolicy = "N/Lisans", TicketLevel = "Sınırsız",
            TechnicalSupport = "5/8 Mail+Tel"
        },
        new()
        {
            Tier = "Standard", InventoryLevel = "Gelişmiş", MaxDevices = null,
            SoftwareWarrantyTracking = true, SoftwareDeployment = true, SmartGroups = true,
            AlertsLevel = "Gelişmiş", ReportingLevel = "Özel", BenchmarkNetwork = true,
            RbacAnd2Fa = false, CredentialVault = true, RansomwareProtection = false,
            ComplianceCve = true, RemoteDesktopPolicy = "N/Lisans", TicketLevel = "Sınırsız",
            TechnicalSupport = "5/8 Mail+Tel"
        },
        new()
        {
            Tier = "Enterprise", InventoryLevel = "Sınırsız", MaxDevices = null,
            SoftwareWarrantyTracking = true, SoftwareDeployment = true, SmartGroups = true,
            AlertsLevel = "Sınırsız", ReportingLevel = "Özel", BenchmarkNetwork = true,
            RbacAnd2Fa = true, CredentialVault = true, RansomwareProtection = true,
            ComplianceCve = true, RemoteDesktopPolicy = "N/Lisans", TicketLevel = "Sınırsız",
            TechnicalSupport = "7/24 veya 5/8"
        },
        new()
        {
            Tier = "Demo", InventoryLevel = "Sınırsız", MaxDevices = null,
            SoftwareWarrantyTracking = true, SoftwareDeployment = true, SmartGroups = true,
            AlertsLevel = "Sınırsız", ReportingLevel = "Özel", BenchmarkNetwork = true,
            RbacAnd2Fa = true, CredentialVault = true, RansomwareProtection = true,
            ComplianceCve = true, RemoteDesktopPolicy = "N/Lisans", TicketLevel = "Sınırsız",
            TechnicalSupport = "5/8 Mail+Tel"
        }
    ];

    public TenantLicenseService()
    {
    }

    public IReadOnlyList<OrganizationDto> GetOrganizations() =>
        _orgs.Values.OrderBy(o => o.RoleType).ThenBy(o => o.Name).ToList();

    public OrganizationDto CreateOrganization(OrganizationDto org)
    {
        // New customers automatically get 5 free Standard licenses + 30-day trial option
        var normalized = org.RoleType == "Customer" && org.MaxDevices <= 0
            ? org with { PlanTier = "Standard", MaxDevices = 5, TrialEndsAtUtc = DateTime.UtcNow.AddDays(30) }
            : org;

        _orgs[normalized.Id] = normalized;
        return normalized;
    }

    public OrganizationDto? FindByToken(string customerToken) =>
        _orgs.Values.FirstOrDefault(o => string.Equals(o.CustomerToken, customerToken, StringComparison.Ordinal));

    public PlanFeatureMatrixDto GetFeaturesForTier(string tier) =>
        PlanMatrix.FirstOrDefault(p => string.Equals(p.Tier, tier, StringComparison.OrdinalIgnoreCase))
        ?? PlanMatrix[0];
}
