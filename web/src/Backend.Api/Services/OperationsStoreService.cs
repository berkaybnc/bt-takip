using System.Collections.Concurrent;

namespace Backend.Api.Services;

// --- CVSS Preferences ---
public sealed class CvssOverrideRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string CveId { get; set; } = string.Empty;
    public string Vector { get; set; } = string.Empty;
    public double Score { get; set; }
    public string Rationale { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class CvssAcceptedRiskRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string CveId { get; set; } = string.Empty;
    public string Rationale { get; set; } = string.Empty;
    public string ExpiresAt { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class CvssPreferencesRecord
{
    public string ScopeKey { get; set; } = "global";
    public string IndustryPreset { get; set; } = string.Empty;
    public string ConfidentialityReq { get; set; } = "Tanımsız";
    public string IntegrityReq { get; set; } = "Tanımsız";
    public string AvailabilityReq { get; set; } = "Tanımsız";
    public double CriticalThreshold { get; set; } = 9.0;
    public double HighThreshold { get; set; } = 7.0;
    public double MediumThreshold { get; set; } = 4.0;
    public double LowThreshold { get; set; } = 0.0;
    public List<CvssOverrideRecord> Overrides { get; set; } = [];
    public List<CvssAcceptedRiskRecord> AcceptedRisks { get; set; } = [];
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

// --- Network (SNMP & Blocking) ---
public sealed class SnmpCredentialRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Version { get; set; } = "SNMPv2c";
    public string CommunityString { get; set; } = "public";
    public bool IsDefault { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class NetworkBlockRuleRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string RuleType { get; set; } = "IP Engelleme";
    public string Direction { get; set; } = "Giden";
    public string TargetValue { get; set; } = string.Empty;
    public List<string> TargetDeviceIds { get; set; } = [];
    public int Priority { get; set; }
    public bool Enabled { get; set; } = true;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

// --- Software Deployment ---
public sealed class SoftwarePackageRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Version { get; set; } = "1.0.0";
    public string Slug { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Category { get; set; } = "Yardımcı Araç";
    public string InstallerType { get; set; } = "EXE";
    public string SilentArgs { get; set; } = "/S";
    public string Tags { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class PackageDeploymentRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string PackageName { get; set; } = string.Empty;
    public string PackageVersion { get; set; } = string.Empty;
    public string Mode { get; set; } = "Hızlı Dağıtım"; // Hızlı Dağıtım | Ringli Dağıtım
    public List<string> TargetDeviceIds { get; set; } = [];
    public string Status { get; set; } = "Kuyrukta";
    public string LastOutput { get; set; } = string.Empty;
    public string CreatedBy { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class MaintenanceWindowRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Scope { get; set; } = "Org Geneli";
    public List<string> Days { get; set; } = ["Pzt", "Sal", "Çrş", "Prş", "Cum"];
    public string StartTime { get; set; } = "22:00";
    public string EndTime { get; set; } = "04:00";
    public string TimeZone { get; set; } = "Europe/Istanbul";
    public bool Enabled { get; set; } = true;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class SmartGroupRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Context { get; set; } = "Dağıtım";
    public string Description { get; set; } = string.Empty;
    public List<string> Rules { get; set; } = [];
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class PackageBundleRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public List<string> PackageNames { get; set; } = [];
    public string FailurePolicy { get; set; } = "continue"; // continue | stop
    public string CreatedBy { get; set; } = string.Empty;
    public int DeployCount { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class OperationsStoreService
{
    private const string CvssFile = "cvss-prefs.json";
    private const string SnmpFile = "snmp-creds.json";
    private const string BlockFile = "net-block.json";
    private const string PackagesFile = "sw-packages.json";
    private const string DeploymentsFile = "sw-deployments.json";
    private const string MaintFile = "sw-maint.json";
    private const string SmartGroupsFile = "sw-smartgroups.json";
    private const string BundlesFile = "sw-bundles.json";
    private const string DeskFlagsFile = "desk-unattended.json";

    private readonly ConcurrentDictionary<string, CvssPreferencesRecord> _cvss = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, SnmpCredentialRecord> _snmp = new();
    private readonly ConcurrentDictionary<string, NetworkBlockRuleRecord> _block = new();
    private readonly ConcurrentDictionary<string, SoftwarePackageRecord> _packages = new();
    private readonly ConcurrentDictionary<string, PackageDeploymentRecord> _deployments = new();
    private readonly ConcurrentDictionary<string, MaintenanceWindowRecord> _maint = new();
    private readonly ConcurrentDictionary<string, SmartGroupRecord> _smartGroups = new();
    private readonly ConcurrentDictionary<string, PackageBundleRecord> _bundles = new();
    private readonly ConcurrentDictionary<string, bool> _deskUnattended = new(StringComparer.OrdinalIgnoreCase);

    public OperationsStoreService()
    {
        foreach (var x in PersistentStoreHelper.Load<List<CvssPreferencesRecord>>(CvssFile) ?? []) _cvss[x.ScopeKey] = x;
        foreach (var x in PersistentStoreHelper.Load<List<SnmpCredentialRecord>>(SnmpFile) ?? []) _snmp[x.Id] = x;
        foreach (var x in PersistentStoreHelper.Load<List<NetworkBlockRuleRecord>>(BlockFile) ?? []) _block[x.Id] = x;
        foreach (var x in PersistentStoreHelper.Load<List<SoftwarePackageRecord>>(PackagesFile) ?? []) _packages[x.Id] = x;
        foreach (var x in PersistentStoreHelper.Load<List<PackageDeploymentRecord>>(DeploymentsFile) ?? []) _deployments[x.Id] = x;
        foreach (var x in PersistentStoreHelper.Load<List<MaintenanceWindowRecord>>(MaintFile) ?? []) _maint[x.Id] = x;
        foreach (var x in PersistentStoreHelper.Load<List<SmartGroupRecord>>(SmartGroupsFile) ?? []) _smartGroups[x.Id] = x;
        foreach (var x in PersistentStoreHelper.Load<List<PackageBundleRecord>>(BundlesFile) ?? []) _bundles[x.Id] = x;
        foreach (var kv in PersistentStoreHelper.Load<Dictionary<string, bool>>(DeskFlagsFile) ?? []) _deskUnattended[kv.Key] = kv.Value;
    }

    private static string Key(string? scope) => string.IsNullOrWhiteSpace(scope) ? "global" : scope.Trim();

    // --- CVSS ---
    public CvssPreferencesRecord GetCvssPrefs(string? scope) =>
        _cvss.GetOrAdd(Key(scope), k => new CvssPreferencesRecord { ScopeKey = k });

    public CvssPreferencesRecord SaveCvssPrefs(string? scope, CvssPreferencesRecord incoming)
    {
        var k = Key(scope);
        var existing = GetCvssPrefs(scope);
        existing.IndustryPreset = incoming.IndustryPreset;
        existing.ConfidentialityReq = incoming.ConfidentialityReq;
        existing.IntegrityReq = incoming.IntegrityReq;
        existing.AvailabilityReq = incoming.AvailabilityReq;
        existing.CriticalThreshold = incoming.CriticalThreshold;
        existing.HighThreshold = incoming.HighThreshold;
        existing.MediumThreshold = incoming.MediumThreshold;
        existing.LowThreshold = incoming.LowThreshold;
        existing.UpdatedAtUtc = DateTime.UtcNow;
        _cvss[k] = existing;
        PersistentStoreHelper.Save(CvssFile, _cvss.Values.ToList());
        return existing;
    }

    public CvssPreferencesRecord AddCvssOverride(string? scope, CvssOverrideRecord item)
    {
        var prefs = GetCvssPrefs(scope);
        prefs.Overrides.Insert(0, item);
        prefs.UpdatedAtUtc = DateTime.UtcNow;
        PersistentStoreHelper.Save(CvssFile, _cvss.Values.ToList());
        return prefs;
    }

    public CvssPreferencesRecord RemoveCvssOverride(string? scope, string id)
    {
        var prefs = GetCvssPrefs(scope);
        prefs.Overrides.RemoveAll(x => x.Id == id);
        PersistentStoreHelper.Save(CvssFile, _cvss.Values.ToList());
        return prefs;
    }

    public CvssPreferencesRecord AddAcceptedRisk(string? scope, CvssAcceptedRiskRecord item)
    {
        var prefs = GetCvssPrefs(scope);
        prefs.AcceptedRisks.Insert(0, item);
        prefs.UpdatedAtUtc = DateTime.UtcNow;
        PersistentStoreHelper.Save(CvssFile, _cvss.Values.ToList());
        return prefs;
    }

    public CvssPreferencesRecord RemoveAcceptedRisk(string? scope, string id)
    {
        var prefs = GetCvssPrefs(scope);
        prefs.AcceptedRisks.RemoveAll(x => x.Id == id);
        PersistentStoreHelper.Save(CvssFile, _cvss.Values.ToList());
        return prefs;
    }

    // --- SNMP ---
    public IReadOnlyList<SnmpCredentialRecord> GetSnmpCreds(string? scope) =>
        _snmp.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public SnmpCredentialRecord AddSnmpCred(string? scope, SnmpCredentialRecord rec)
    {
        rec.ScopeKey = Key(scope);
        if (rec.IsDefault)
        {
            foreach (var other in _snmp.Values.Where(x => x.ScopeKey == rec.ScopeKey)) other.IsDefault = false;
        }
        _snmp[rec.Id] = rec;
        PersistentStoreHelper.Save(SnmpFile, _snmp.Values.ToList());
        return rec;
    }

    public bool DeleteSnmpCred(string id)
    {
        if (!_snmp.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(SnmpFile, _snmp.Values.ToList());
        return true;
    }

    // --- Network Blocking ---
    public IReadOnlyList<NetworkBlockRuleRecord> GetBlockRules(string? scope) =>
        _block.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public NetworkBlockRuleRecord AddBlockRule(string? scope, NetworkBlockRuleRecord rec)
    {
        rec.ScopeKey = Key(scope);
        _block[rec.Id] = rec;
        PersistentStoreHelper.Save(BlockFile, _block.Values.ToList());
        return rec;
    }

    public bool DeleteBlockRule(string id)
    {
        if (!_block.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(BlockFile, _block.Values.ToList());
        return true;
    }

    // --- Software Deployment ---
    public IReadOnlyList<SoftwarePackageRecord> GetPackages(string? scope) =>
        _packages.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public SoftwarePackageRecord AddPackage(string? scope, SoftwarePackageRecord rec)
    {
        rec.ScopeKey = Key(scope);
        _packages[rec.Id] = rec;
        PersistentStoreHelper.Save(PackagesFile, _packages.Values.ToList());
        return rec;
    }

    public bool DeletePackage(string id)
    {
        if (!_packages.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(PackagesFile, _packages.Values.ToList());
        return true;
    }

    public IReadOnlyList<PackageDeploymentRecord> GetDeployments(string? scope) =>
        _deployments.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public PackageDeploymentRecord AddDeployment(string? scope, PackageDeploymentRecord rec)
    {
        rec.ScopeKey = Key(scope);
        _deployments[rec.Id] = rec;
        PersistentStoreHelper.Save(DeploymentsFile, _deployments.Values.ToList());
        return rec;
    }

    public bool UpdateDeploymentStatus(string id, string status, string? output = null)
    {
        if (!_deployments.TryGetValue(id, out var existing)) return false;
        existing.Status = status;
        if (!string.IsNullOrWhiteSpace(output))
            existing.LastOutput = output.Length > 1000 ? output[..1000] : output;
        PersistentStoreHelper.Save(DeploymentsFile, _deployments.Values.ToList());
        return true;
    }

    public IReadOnlyList<MaintenanceWindowRecord> GetMaintWindows(string? scope) =>
        _maint.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public MaintenanceWindowRecord AddMaintWindow(string? scope, MaintenanceWindowRecord rec)
    {
        rec.ScopeKey = Key(scope);
        _maint[rec.Id] = rec;
        PersistentStoreHelper.Save(MaintFile, _maint.Values.ToList());
        return rec;
    }

    public bool DeleteMaintWindow(string id)
    {
        if (!_maint.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(MaintFile, _maint.Values.ToList());
        return true;
    }

    public IReadOnlyList<SmartGroupRecord> GetSmartGroups(string? scope) =>
        _smartGroups.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public SmartGroupRecord AddSmartGroup(string? scope, SmartGroupRecord rec)
    {
        rec.ScopeKey = Key(scope);
        _smartGroups[rec.Id] = rec;
        PersistentStoreHelper.Save(SmartGroupsFile, _smartGroups.Values.ToList());
        return rec;
    }

    public bool DeleteSmartGroup(string id)
    {
        if (!_smartGroups.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(SmartGroupsFile, _smartGroups.Values.ToList());
        return true;
    }

    public IReadOnlyList<PackageBundleRecord> GetBundles(string? scope) =>
        _bundles.Values.Where(x => string.IsNullOrWhiteSpace(scope) || x.ScopeKey == scope).OrderByDescending(x => x.CreatedAtUtc).ToList();

    public PackageBundleRecord AddBundle(string? scope, PackageBundleRecord rec)
    {
        rec.ScopeKey = Key(scope);
        _bundles[rec.Id] = rec;
        PersistentStoreHelper.Save(BundlesFile, _bundles.Values.ToList());
        return rec;
    }

    public bool DeleteBundle(string id)
    {
        if (!_bundles.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(BundlesFile, _bundles.Values.ToList());
        return true;
    }

    // --- Desk Unattended Access Flags ---
    public Dictionary<string, bool> GetDeskUnattendedFlags() =>
        _deskUnattended.ToDictionary(kv => kv.Key, kv => kv.Value);

    public bool SetDeskUnattended(string key, bool enabled)
    {
        _deskUnattended[key] = enabled;
        PersistentStoreHelper.Save(DeskFlagsFile, _deskUnattended.ToDictionary(kv => kv.Key, kv => kv.Value));
        return enabled;
    }
}
