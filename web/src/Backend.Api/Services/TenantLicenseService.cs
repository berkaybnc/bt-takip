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

    private const string OrgsFileName = "organizations.json";

    public TenantLicenseService()
    {
        var saved = PersistentStoreHelper.Load<List<OrganizationDto>>(OrgsFileName);
        if (saved is not null)
        {
            foreach (var o in saved)
                _orgs[o.Id] = o;
        }
    }

    public IReadOnlyList<OrganizationDto> GetOrganizations() =>
        _orgs.Values.OrderBy(o => o.RoleType).ThenBy(o => o.Name).ToList();

    public OrganizationDto CreateOrganization(OrganizationDto org)
    {
        var normalized = org.RoleType == "Customer" && org.MaxDevices <= 0
            ? org with { PlanTier = "Standard", MaxDevices = 5, TrialEndsAtUtc = DateTime.UtcNow.AddDays(30) }
            : org;

        _orgs[normalized.Id] = normalized;
        PersistentStoreHelper.Save(OrgsFileName, _orgs.Values.ToList());
        return normalized;
    }

    public OrganizationDto? FindByToken(string customerToken) =>
        _orgs.Values.FirstOrDefault(o => string.Equals(o.CustomerToken, customerToken, StringComparison.Ordinal));

    public OrganizationDto? UpdatePlanAndSeats(string? customerToken, string planTier, int maxDevices)
    {
        var org = string.IsNullOrWhiteSpace(customerToken)
            ? _orgs.Values.FirstOrDefault()
            : FindByToken(customerToken);
        if (org is null) return null;

        var updated = org with
        {
            PlanTier = string.IsNullOrWhiteSpace(planTier) ? org.PlanTier : planTier,
            MaxDevices = Math.Max(org.MaxDevices, maxDevices)
        };
        _orgs[updated.Id] = updated;
        PersistentStoreHelper.Save(OrgsFileName, _orgs.Values.ToList());
        return updated;
    }

    public PlanFeatureMatrixDto GetFeaturesForTier(string tier) =>
        PlanMatrix.FirstOrDefault(p => string.Equals(p.Tier, tier, StringComparison.OrdinalIgnoreCase))
        ?? PlanMatrix[0];
}
