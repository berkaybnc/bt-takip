using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class AssetManagementService
{
    private const string AssetsFile = "assets.json";
    private const string WarrantiesFile = "warranties.json";
    private const string LicensesFile = "licenses.json";

    private readonly ConcurrentDictionary<string, ManualAssetDto> _assets = new();
    private readonly ConcurrentDictionary<string, WarrantyRecordDto> _warranties = new();
    private readonly ConcurrentDictionary<string, SoftwareLicenseDto> _licenses = new();
    private readonly ConcurrentDictionary<string, SoftwarePackageDto> _packages = new();
    private readonly ConcurrentDictionary<string, SmartGroupDto> _smartGroups = new();

    public AssetManagementService()
    {
        foreach (var a in PersistentStoreHelper.Load<List<ManualAssetDto>>(AssetsFile) ?? []) _assets[a.Id] = a;
        foreach (var w in PersistentStoreHelper.Load<List<WarrantyRecordDto>>(WarrantiesFile) ?? []) _warranties[w.Id] = w;
        foreach (var l in PersistentStoreHelper.Load<List<SoftwareLicenseDto>>(LicensesFile) ?? []) _licenses[l.Id] = l;
    }

    // --- Manual Assets + 30-day Recycle Bin ---
    public ManualAssetDto AddAsset(ManualAssetDto asset)
    {
        var tag = string.IsNullOrWhiteSpace(asset.AssetTag)
            ? $"MED-{DateTime.UtcNow:yyyy}-{asset.Id[..4]}"
            : asset.AssetTag;

        var created = asset with { AssetTag = tag, IsDeleted = false, DeletedAtUtc = null };
        _assets[created.Id] = created;
        PersistentStoreHelper.Save(AssetsFile, _assets.Values.ToList());
        return created;
    }

    public IReadOnlyList<ManualAssetDto> GetAssets(bool includeDeleted = false) =>
        _assets.Values
            .Where(a => includeDeleted ? a.IsDeleted : !a.IsDeleted)
            .OrderByDescending(a => a.CreatedAtUtc)
            .ToList();

    public bool SoftDeleteAsset(string id)
    {
        if (!_assets.TryGetValue(id, out var existing)) return false;
        _assets[id] = existing with { IsDeleted = true, DeletedAtUtc = DateTime.UtcNow };
        PersistentStoreHelper.Save(AssetsFile, _assets.Values.ToList());
        return true;
    }

    public bool RestoreAsset(string id)
    {
        if (!_assets.TryGetValue(id, out var existing) || !existing.IsDeleted) return false;
        if (existing.DeletedAtUtc.HasValue && (DateTime.UtcNow - existing.DeletedAtUtc.Value).TotalDays > 30)
            return false;

        _assets[id] = existing with { IsDeleted = false, DeletedAtUtc = null };
        PersistentStoreHelper.Save(AssetsFile, _assets.Values.ToList());
        return true;
    }

    public bool PermanentDeleteAsset(string id)
    {
        if (!_assets.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(AssetsFile, _assets.Values.ToList());
        return true;
    }

    /// <summary>Generates a printable 50x25mm SVG asset label with deterministic matrix pattern.</summary>
    public string? GenerateAssetLabelSvg(string id)
    {
        if (!_assets.TryGetValue(id, out var asset)) return null;

        var hash = SHA256.HashData(Encoding.UTF8.GetBytes($"{asset.AssetTag}|{asset.SerialNumber}"));
        var cells = new StringBuilder();
        const int grid = 11;
        for (var y = 0; y < grid; y++)
        {
            for (var x = 0; x < grid; x++)
            {
                var bitIndex = (y * grid + x) % (hash.Length * 8);
                var isFinder = (x < 3 && y < 3) || (x >= grid - 3 && y < 3) || (x < 3 && y >= grid - 3);
                var isSet = isFinder || ((hash[bitIndex / 8] >> (bitIndex % 8)) & 1) == 1;
                if (isSet)
                {
                    cells.Append($"<rect x=\"{10 + x * 5}\" y=\"{10 + y * 5}\" width=\"4.5\" height=\"4.5\" fill=\"#111827\"/>");
                }
            }
        }

        return $"""
                <svg xmlns="http://www.w3.org/2000/svg" width="50mm" height="25mm" viewBox="0 0 200 100">
                  <rect x="1" y="1" width="198" height="98" rx="6" fill="#FFFFFF" stroke="#111827" stroke-width="1.5"/>
                  {cells}
                  <text x="76" y="26" font-family="Inter, Arial, sans-serif" font-size="11" font-weight="bold" fill="#5B46F6">IT PLATFORM</text>
                  <text x="76" y="44" font-family="monospace" font-size="12" font-weight="bold" fill="#111827">{EscapeXml(asset.AssetTag)}</text>
                  <text x="76" y="60" font-family="Inter, Arial, sans-serif" font-size="9" fill="#374151">{EscapeXml(asset.Name)}</text>
                  <text x="76" y="74" font-family="Inter, Arial, sans-serif" font-size="8" fill="#6B7280">SN: {EscapeXml(asset.SerialNumber)}</text>
                  <text x="76" y="88" font-family="Inter, Arial, sans-serif" font-size="8" fill="#6B7280">Dept: {EscapeXml(asset.Department)}</text>
                </svg>
                """;
    }

    // --- Warranties ---
    public WarrantyRecordDto AddWarranty(WarrantyRecordDto w)
    {
        _warranties[w.Id] = w;
        PersistentStoreHelper.Save(WarrantiesFile, _warranties.Values.ToList());
        return w;
    }

    public WarrantyRecordDto? DeleteWarranty(string id)
    {
        if (!_warranties.TryRemove(id, out var removed)) return null;
        PersistentStoreHelper.Save(WarrantiesFile, _warranties.Values.ToList());
        return removed;
    }

    public IReadOnlyList<WarrantyRecordDto> GetWarranties() =>
        _warranties.Values.OrderBy(w => w.ExpiryDate).ToList();

    public IReadOnlyList<WarrantyRecordDto> GetExpiringWarranties(int withinDays = 30) =>
        _warranties.Values.Where(w => w.DaysRemaining <= withinDays).OrderBy(w => w.ExpiryDate).ToList();

    // --- Software Licenses ---
    public SoftwareLicenseDto AddLicense(SoftwareLicenseDto license)
    {
        _licenses[license.Id] = license;
        PersistentStoreHelper.Save(LicensesFile, _licenses.Values.ToList());
        return license;
    }

    public SoftwareLicenseDto? DeleteLicense(string id)
    {
        if (!_licenses.TryRemove(id, out var removed)) return null;
        PersistentStoreHelper.Save(LicensesFile, _licenses.Values.ToList());
        return removed;
    }

    public IReadOnlyList<SoftwareLicenseDto> GetLicenses() =>
        _licenses.Values.OrderBy(l => l.ExpiryDate).ToList();

    // --- Software Packages & Smart Groups ---
    public SoftwarePackageDto AddPackage(SoftwarePackageDto pkg)
    {
        _packages[pkg.Id] = pkg;
        return pkg;
    }

    public IReadOnlyList<SoftwarePackageDto> GetPackages() => _packages.Values.ToList();
    public SoftwarePackageDto? GetPackage(string id) => _packages.TryGetValue(id, out var p) ? p : null;

    public SmartGroupDto AddSmartGroup(SmartGroupDto group)
    {
        _smartGroups[group.Id] = group;
        return group;
    }

    public IReadOnlyList<SmartGroupDto> GetSmartGroups() => _smartGroups.Values.ToList();

    // --- CSV Exports (UTF-8 BOM for Excel) ---
    public byte[] ExportDevicesCsv(IReadOnlyList<DeviceSummaryDto> devices)
    {
        var sb = new StringBuilder();
        sb.AppendLine("DeviceId,Hostname,OS,ActiveUser,RemoteId,Online,CPU%,RAM%,Disk%,Antivirus,LastSeenUtc");
        foreach (var d in devices)
        {
            sb.AppendLine($"{Csv(d.DeviceId)},{Csv(d.Hostname)},{Csv(d.OsName)},{Csv(d.ActiveUser)},{Csv(d.RemoteId)},{d.IsOnline},{d.CpuUsagePercent:F1},{d.RamUsagePercent:F1},{d.DiskUsagePercent:F1},{Csv(d.AntivirusStatus)},{d.LastSeenUtc:O}");
        }
        return WithUtf8Bom(sb.ToString());
    }

    public byte[] ExportWarrantiesCsv()
    {
        var sb = new StringBuilder();
        sb.AppendLine("Id,AssetName,SerialNumber,Vendor,Coverage,ExpiryDate,DaysRemaining,Status");
        foreach (var w in GetWarranties())
        {
            sb.AppendLine($"{Csv(w.Id)},{Csv(w.AssetName)},{Csv(w.SerialNumber)},{Csv(w.Vendor)},{Csv(w.CoverageLevel)},{w.ExpiryDate:yyyy-MM-dd},{w.DaysRemaining},{Csv(w.Status)}");
        }
        return WithUtf8Bom(sb.ToString());
    }

    private static byte[] WithUtf8Bom(string content) =>
        [.. Encoding.UTF8.GetPreamble(), .. Encoding.UTF8.GetBytes(content)];

    private static string Csv(string? value) =>
        $"\"{(value ?? string.Empty).Replace("\"", "\"\"")}\"";

    private static string EscapeXml(string? value) =>
        (value ?? string.Empty).Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;");
}
