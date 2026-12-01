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
    private const string HierarchyFileName = "org-hierarchy.json";
    private readonly ConcurrentDictionary<string, string> _parentByChildOrgId = new();

    public TenantLicenseService()
    {
        var saved = PersistentStoreHelper.Load<List<OrganizationDto>>(OrgsFileName);
        if (saved is not null)
        {
            foreach (var o in saved)
                _orgs[o.Id] = o;
        }
        var hierarchy = PersistentStoreHelper.Load<Dictionary<string, string>>(HierarchyFileName);
        if (hierarchy is not null)
        {
            foreach (var kv in hierarchy)
                _parentByChildOrgId[kv.Key] = kv.Value;
        }
    }

    public IReadOnlyList<OrganizationDto> GetOrganizations() =>
        _orgs.Values.OrderBy(o => o.RoleType).ThenBy(o => o.Name).ToList();

    public IReadOnlyList<OrganizationDto> GetOrganizationsForReseller(string resellerOrgId) =>
        _orgs.Values
            .Where(o => o.Id == resellerOrgId ||
                        (_parentByChildOrgId.TryGetValue(o.Id, out var parentId) && parentId == resellerOrgId))
            .OrderBy(o => o.RoleType).ThenBy(o => o.Name)
            .ToList();

    public string? GetParentOrgId(string orgId) =>
        _parentByChildOrgId.TryGetValue(orgId, out var p) ? p : null;

    public OrganizationDto CreateOrganization(OrganizationDto org, string? parentResellerOrgId = null)
    {
        var normalized = org.RoleType == "Customer" && org.MaxDevices <= 0
            ? org with { PlanTier = "Standard", MaxDevices = 5, TrialEndsAtUtc = DateTime.UtcNow.AddDays(30) }
            : org;

        _orgs[normalized.Id] = normalized;
        PersistentStoreHelper.Save(OrgsFileName, _orgs.Values.ToList());

        if (!string.IsNullOrWhiteSpace(parentResellerOrgId))
        {
            _parentByChildOrgId[normalized.Id] = parentResellerOrgId.Trim();
            PersistentStoreHelper.Save(HierarchyFileName, _parentByChildOrgId.ToDictionary(k => k.Key, v => v.Value));
        }

        return normalized;
    }

    public bool TransferSeats(string fromResellerOrgId, string toCustomerOrgId, int seats)
    {
        if (seats <= 0) return false;
        if (!_orgs.TryGetValue(fromResellerOrgId, out var reseller) || !_orgs.TryGetValue(toCustomerOrgId, out var customer))
            return false;
        if (reseller.MaxDevices < seats) return false;

        _orgs[reseller.Id] = reseller with { MaxDevices = reseller.MaxDevices - seats };
        _orgs[customer.Id] = customer with { MaxDevices = customer.MaxDevices + seats };
        PersistentStoreHelper.Save(OrgsFileName, _orgs.Values.ToList());
        return true;
    }

    public bool DeleteOrganization(string orgId)
    {
        if (!_orgs.TryRemove(orgId, out _)) return false;
        _parentByChildOrgId.TryRemove(orgId, out _);
        PersistentStoreHelper.Save(OrgsFileName, _orgs.Values.ToList());
        PersistentStoreHelper.Save(HierarchyFileName, _parentByChildOrgId.ToDictionary(k => k.Key, v => v.Value));
        return true;
    }

    public void ClearAllOrganizations()
    {
        _orgs.Clear();
        _parentByChildOrgId.Clear();
        PersistentStoreHelper.Save(OrgsFileName, new List<OrganizationDto>());
        PersistentStoreHelper.Save(HierarchyFileName, new Dictionary<string, string>());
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
