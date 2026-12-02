using System.Text.Json;
using System.Text.RegularExpressions;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed record CveVersionRule(
    string[] Keywords,
    string? FixedVersion,
    string CveId,
    string Severity,
    double CvssScore,
    string Summary,
    string Remediation,
    string Source = "Kurumsal CVE Katalogu");

public sealed class CisaKevEntry
{
    public string CveID { get; set; } = string.Empty;
    public string VendorProject { get; set; } = string.Empty;
    public string Product { get; set; } = string.Empty;
    public string VulnerabilityName { get; set; } = string.Empty;
    public string ShortDescription { get; set; } = string.Empty;
    public string RequiredAction { get; set; } = string.Empty;
    public string DateAdded { get; set; } = string.Empty;
}

/// <summary>
/// Version-aware CVE catalog combining 38+ curated enterprise software vulnerability rules
/// with the live CISA Known Exploited Vulnerabilities (KEV) feed (~1,200+ active CVEs).
/// </summary>
public sealed class CveCatalogService
{
    private const string KevUrl = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";
    private const string KevCacheFile = "cisa-kev-cache.json";

    private volatile List<CisaKevEntry> _kevEntries = [];
    private DateTime? _lastSyncUtc;
    private string _lastSyncStatus = "Henüz senkronize edilmedi";
    private readonly SemaphoreSlim _syncLock = new(1, 1);

    private static readonly CveVersionRule[] CuratedRules =
    [
        // Browsers
        new(["google chrome", "chrome"], "131.0", "CVE-2024-10826", "High", 8.8, "Google Chrome V8/Use-After-Free güvenlik açığı (sürüm < 131.0).", "Google Chrome'u 131.0 veya üzeri sürüme güncelleyin."),
        new(["mozilla firefox", "firefox"], "133.0", "CVE-2024-11691", "High", 8.1, "Mozilla Firefox bellek güvenliği ve sandbox zafiyeti (sürüm < 133.0).", "Mozilla Firefox'u 133.0+ sürümüne güncelleyin."),
        new(["microsoft edge"], "131.0", "CVE-2024-49038", "High", 8.0, "Microsoft Edge Chromium motoru güvenlik açığı (sürüm < 131.0).", "Microsoft Edge'i 131.0+ sürümüne güncelleyin."),
        new(["opera"], "114.0", "CVE-2024-9602", "High", 7.8, "Opera eski Chromium çekirdeği güvenlik zafiyeti (sürüm < 114.0).", "Opera tarayıcıyı 114.0+ sürümüne güncelleyin."),

        // Archivers & Utilities
        new(["winrar"], "7.01", "CVE-2023-38831", "Critical", 9.1, "WinRAR zararlı arşiv işleme / uzaktan kod çalıştırma zafiyeti (sürüm < 7.01).", "WinRAR'ı 7.01 veya üzeri sürüme güncelleyin."),
        new(["7-zip", "7zip"], "24.09", "CVE-2024-11477", "High", 7.8, "7-Zip Zstandard arşiv açma bellek taşması zafiyeti (sürüm < 24.09).", "7-Zip'i 24.09 veya üzeri sürüme güncelleyin."),
        new(["notepad++"], "8.7.0", "CVE-2023-40031", "High", 7.8, "Notepad++ bellek taşması güvenlik açığı (sürüm < 8.7.0).", "Notepad++ uygulamasını 8.7.0+ sürümüne güncelleyin."),
        new(["putty"], "0.81", "CVE-2024-31497", "Critical", 9.0, "PuTTY NIST P-521 ECDSA özel anahtar kurtarma zafiyeti (sürüm < 0.81).", "PuTTY'yi 0.81+ sürümüne güncelleyin ve eski SSH anahtarlarını yenileyin."),
        new(["filezilla"], "3.67.0", "CVE-2023-48795", "Medium", 5.9, "FileZilla SSH Terrapin protokol zafiyeti (sürüm < 3.67.0).", "FileZilla istemcisini 3.67.0+ sürümüne güncelleyin."),
        new(["winscp"], "6.3.5", "CVE-2024-46983", "High", 7.5, "WinSCP oturum/komut enjeksiyonu riski (sürüm < 6.3.5).", "WinSCP'yi 6.3.5+ sürümüne güncelleyin."),

        // PDF & Office
        new(["adobe acrobat", "adobe reader", "acrobat reader"], "24.004", "CVE-2024-45112", "Critical", 9.3, "Adobe Acrobat/Reader PDF işleme bellek bozulması zafiyeti (sürüm < 24.004).", "Adobe Acrobat/Reader'ı 24.004+ sürümüne güncelleyin."),
        new(["foxit pdf", "foxit reader"], "2024.3", "CVE-2024-29072", "High", 8.2, "Foxit PDF Reader uzaktan kod çalıştırma zafiyeti (sürüm < 2024.3).", "Foxit PDF Reader'ı 2024.3+ sürümüne güncelleyin."),
        new(["libreoffice"], "24.8", "CVE-2024-6472", "High", 7.5, "LibreOffice makro/belge işleme zafiyeti (sürüm < 24.8).", "LibreOffice'i 24.8+ sürümüne güncelleyin."),
        new(["office 2013", "office professional plus 2013", "office standard 2013"], null, "EOL-OFFICE-2013", "Critical", 9.0, "Microsoft Office 2013 desteği sona erdi (güvenlik yaması almıyor).", "Microsoft 365 veya Office 2021/2024 sürümüne geçin."),
        new(["office 2016", "office professional plus 2016"], null, "CVE-2024-38021", "High", 8.8, "Microsoft Office 2016 eski sürüm uzaktan kod çalıştırma riski.", "Office güvenlik güncelleştirmelerini yükleyin veya güncel sürüme geçin."),

        // Media & Communications
        new(["vlc media player", "vlc"], "3.0.21", "CVE-2024-46461", "High", 7.5, "VLC Media Player MMS/RTSP tam sayı taşması zafiyeti (sürüm < 3.0.21).", "VLC Media Player'ı 3.0.21+ sürümüne güncelleyin."),
        new(["zoom workplace", "zoom"], "6.2.0", "CVE-2024-45421", "High", 8.1, "Zoom istemcisi yetki yükseltme / bellek güvenliği zafiyeti (sürüm < 6.2.0).", "Zoom istemcisini 6.2.0+ sürümüne güncelleyin."),
        new(["teamviewer"], "15.58", "CVE-2024-7479", "High", 8.8, "TeamViewer sürücü/yetki yükseltme güvenlik açığı (sürüm < 15.58).", "TeamViewer'ı 15.58+ sürümüne güncelleyin."),
        new(["anydesk"], "8.1.0", "CVE-2024-12754", "High", 7.8, "AnyDesk eski sürüm kimlik/dosya erişim zafiyeti (sürüm < 8.1.0).", "AnyDesk'i 8.1.0+ sürümüne güncelleyin."),

        // Runtimes & Dev Tools
        new(["java 8", "java(tm)", "jre ", "jdk ", "openjdk"], "8.0.431", "CVE-2024-21235", "High", 8.2, "Java Runtime (JRE/JDK) eski sürüm uzaktan kod çalıştırma riski.", "Java Runtime'ı en güncel LTS güvenlik yamasına yükseltin."),
        new(["python 3."], "3.12.7", "CVE-2024-9287", "High", 7.8, "Python eski sürüm komut enjeksiyonu / stdlib zafiyeti (sürüm < 3.12.7).", "Python'u en güncel güvenlik yamasına yükseltin."),
        new(["node.js", "nodejs"], "20.18", "CVE-2024-36138", "High", 7.5, "Node.js eski sürüm dosya/yetki atlatma zafiyeti (sürüm < 20.18).", "Node.js'yi en güncel LTS sürümüne güncelleyin."),
        new(["openssl"], "3.0.15", "CVE-2024-5535", "High", 7.5, "OpenSSL SSL_select_next_proto bellek okuma zafiyeti (sürüm < 3.0.15).", "OpenSSL 3.0.15+ sürümüne güncelleyin."),
        new(["git version", "git "], "2.47.0", "CVE-2024-32002", "Critical", 9.0, "Git alt-modül klonlama uzaktan kod çalıştırma zafiyeti (sürüm < 2.47.0).", "Git'i 2.47.0+ sürümüne güncelleyin."),
        new(["openssh"], "9.8", "CVE-2024-6387", "Critical", 9.1, "OpenSSH regreSSHion uzaktan kod çalıştırma zafiyeti (sürüm < 9.8).", "OpenSSH'ı 9.8+ sürümüne güncelleyin."),
        new(["curl"], "8.10.1", "CVE-2024-8096", "Medium", 6.5, "cURL OCSP sertifika doğrulama zafiyeti (sürüm < 8.10.1).", "cURL'ü 8.10.1+ sürümüne güncelleyin."),

        // VPN & Network Clients
        new(["forticlient"], "7.4.1", "CVE-2024-47575", "Critical", 9.2, "FortiClient VPN kimlik doğrulama / yetki yükseltme zafiyeti (sürüm < 7.4.1).", "FortiClient'ı 7.4.1+ sürümüne güncelleyin."),
        new(["cisco anyconnect", "cisco secure client"], "4.10.08025", "CVE-2024-20337", "High", 8.2, "Cisco AnyConnect / Secure Client CRLF enjeksiyon zafiyeti.", "Cisco Secure Client'ı güncel yamaya yükseltin."),
        new(["openvpn"], "2.6.12", "CVE-2024-5594", "High", 7.5, "OpenVPN kontrol kanalı bellek/DoS zafiyeti (sürüm < 2.6.12).", "OpenVPN'i 2.6.12+ sürümüne güncelleyin."),
        new(["globalprotect"], "6.2.4", "CVE-2024-5921", "High", 7.8, "Palo Alto GlobalProtect istemci sertifika doğrulama zafiyeti (sürüm < 6.2.4).", "GlobalProtect'i 6.2.4+ sürümüne güncelleyin."),

        // Virtualization, DB & Enterprise Servers
        new(["vmware workstation", "vmware player"], "17.6", "CVE-2024-38811", "Critical", 9.3, "VMware Workstation/Player sanal makine kaçış (sandbox escape) zafiyeti (sürüm < 17.6).", "VMware Workstation'ı 17.6+ sürümüne güncelleyin."),
        new(["apache tomcat"], "10.1.31", "CVE-2024-50379", "Critical", 9.8, "Apache Tomcat TOCTOU uzaktan kod çalıştırma zafiyeti (sürüm < 10.1.31).", "Apache Tomcat'i en güncel güvenlik sürümüne yükseltin."),
        new(["postgresql"], "16.4", "CVE-2024-7348", "High", 8.8, "PostgreSQL pg_dump yetki yükseltme zafiyeti (sürüm < 16.4).", "PostgreSQL'i en güncel minor sürümüne güncelleyin."),
        new(["mysql server", "mysql "], "8.0.39", "CVE-2024-21193", "High", 7.5, "MySQL Server eski sürüm güvenlik zafiyeti (sürüm < 8.0.39).", "MySQL Server'ı 8.0.39+ sürümüne güncelleyin."),
        new(["veeam backup"], "12.2", "CVE-2024-40711", "Critical", 9.8, "Veeam Backup & Replication kimlik doğrulamasız RCE zafiyeti (sürüm < 12.2).", "Veeam Backup'ı 12.2+ sürümüne acil güncelleyin."),
        new(["tightvnc", "ultravnc"], "2.8.84", "CVE-2024-42049", "High", 8.0, "VNC sunucusu eski sürüm bellek/oturum zafiyeti.", "VNC istemcisini güncelleyin veya BT Takip RustDesk kullanın."),
        new(["autocad"], "2024", "CVE-2024-37010", "High", 7.8, "Autodesk AutoCAD eski sürüm DWG dosya işleme bellek taşması zafiyeti (sürüm < 2024).", "Autodesk güvenlik düzeltme paketini (Hotfix) yükleyin."),
        new(["solidworks"], "2023", "CVE-2023-39112", "Medium", 6.8, "SolidWorks eski sürüm dosya ayrıştırma güvenlik riski (sürüm < 2023).", "SolidWorks Service Pack güvenlik güncellemelerini uygulayın.")
    ];

    public CveCatalogService()
    {
        var cached = PersistentStoreHelper.Load<List<CisaKevEntry>>(KevCacheFile);
        if (cached is { Count: > 0 })
        {
            _kevEntries = cached;
            _lastSyncStatus = $"Önbellekten yüklendi ({cached.Count} CISA KEV kaydı)";
        }
    }

    public object GetStats() => new
    {
        curatedRuleCount = CuratedRules.Length,
        cisaKevCount = _kevEntries.Count,
        totalCatalogSize = CuratedRules.Length + _kevEntries.Count,
        lastSyncUtc = _lastSyncUtc,
        status = _lastSyncStatus
    };

    public async Task<(bool Ok, int KevCount, string Message)> RefreshCisaKevAsync(CancellationToken ct = default)
    {
        await _syncLock.WaitAsync(ct);
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-CveScanner/1.2");
            var json = await http.GetStringAsync(KevUrl, ct);

            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("vulnerabilities", out var arr) || arr.ValueKind != JsonValueKind.Array)
            {
                _lastSyncStatus = "CISA KEV formatı okunamadı";
                return (false, _kevEntries.Count, _lastSyncStatus);
            }

            var list = new List<CisaKevEntry>();
            foreach (var el in arr.EnumerateArray())
            {
                var cveId = el.TryGetProperty("cveID", out var c) ? c.GetString() ?? "" : "";
                var product = el.TryGetProperty("product", out var p) ? p.GetString() ?? "" : "";
                if (string.IsNullOrWhiteSpace(cveId) || string.IsNullOrWhiteSpace(product)) continue;

                list.Add(new CisaKevEntry
                {
                    CveID = cveId,
                    VendorProject = el.TryGetProperty("vendorProject", out var v) ? v.GetString() ?? "" : "",
                    Product = product,
                    VulnerabilityName = el.TryGetProperty("vulnerabilityName", out var vn) ? vn.GetString() ?? "" : "",
                    ShortDescription = el.TryGetProperty("shortDescription", out var sd) ? sd.GetString() ?? "" : "",
                    RequiredAction = el.TryGetProperty("requiredAction", out var ra) ? ra.GetString() ?? "" : "",
                    DateAdded = el.TryGetProperty("dateAdded", out var da) ? da.GetString() ?? "" : ""
                });
            }

            if (list.Count > 0)
            {
                // Order newest KEV vulnerabilities first
                _kevEntries = list.OrderByDescending(x => x.DateAdded).ToList();
                _lastSyncUtc = DateTime.UtcNow;
                _lastSyncStatus = $"CISA KEV güncel ({list.Count} aktif istismar kaydı)";
                PersistentStoreHelper.Save(KevCacheFile, _kevEntries);
                return (true, list.Count, _lastSyncStatus);
            }

            return (false, _kevEntries.Count, "Boş CISA KEV yanıtı");
        }
        catch (Exception ex)
        {
            _lastSyncStatus = $"CISA KEV güncelleme hatası: {ex.Message}";
            return (false, _kevEntries.Count, _lastSyncStatus);
        }
        finally
        {
            _syncLock.Release();
        }
    }

    public List<CveFindingDto> ScanInstalledSoftware(
        IReadOnlyList<InstalledSoftwareDto> software,
        CvssPreferencesRecord? prefs = null)
    {
        var findings = new List<CveFindingDto>();
        var seenKey = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        var acceptedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (prefs?.AcceptedRisks is { Count: > 0 })
        {
            var today = DateOnly.FromDateTime(DateTime.UtcNow);
            foreach (var r in prefs.AcceptedRisks)
            {
                if (!DateOnly.TryParse(r.ExpiresAt, out var exp) || exp >= today)
                    acceptedSet.Add(r.CveId);
            }
        }

        var overrideMap = prefs?.Overrides?
            .GroupBy(o => o.CveId, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.Last(), StringComparer.OrdinalIgnoreCase);

        // 1. Version-aware Curated Enterprise CVE Rules (zero false positives on up-to-date versions)
        foreach (var sw in software)
        {
            var swLower = (sw.Name ?? string.Empty).ToLowerInvariant();
            if (string.IsNullOrWhiteSpace(swLower)) continue;

            foreach (var rule in CuratedRules)
            {
                if (!rule.Keywords.Any(kw => swLower.Contains(kw, StringComparison.Ordinal)))
                    continue;

                if (!string.IsNullOrWhiteSpace(rule.FixedVersion) && !IsVersionOutdated(sw.Version, rule.FixedVersion))
                    continue;

                if (acceptedSet.Contains(rule.CveId))
                    continue;

                if (!seenKey.Add($"{sw.Name}|{rule.CveId}"))
                    continue;

                var severity = rule.Severity;
                if (overrideMap is not null && overrideMap.TryGetValue(rule.CveId, out var ov))
                    severity = ScoreToSeverity(ov.Score, prefs);

                findings.Add(new CveFindingDto
                {
                    CveId = rule.CveId,
                    SoftwareName = sw.Name ?? string.Empty,
                    InstalledVersion = string.IsNullOrWhiteSpace(sw.Version) ? "-" : sw.Version,
                    Severity = severity,
                    Summary = rule.Summary,
                    Remediation = rule.Remediation
                });
            }
        }

        // 2. Live CISA KEV matching for other installed enterprise software (strict exact-product matching, max 2 newest per app)
        var kevList = _kevEntries;
        if (kevList.Count > 0)
        {
            foreach (var sw in software)
            {
                var swName = (sw.Name ?? string.Empty).Trim();
                if (swName.Length < 5) continue;

                // Skip apps already covered by version-aware curated rules to avoid duplicate/unversioned noise
                if (CuratedRules.Any(r => r.Keywords.Any(kw => swName.Contains(kw, StringComparison.OrdinalIgnoreCase))))
                    continue;

                var matchedForApp = 0;
                foreach (var kev in kevList)
                {
                    if (kev.Product.Length < 6) continue;
                    // Require strong product + vendor match to prevent false positives on generic words
                    if (!swName.Contains(kev.Product, StringComparison.OrdinalIgnoreCase)) continue;
                    if (kev.VendorProject.Length >= 3 &&
                        !swName.Contains(kev.VendorProject, StringComparison.OrdinalIgnoreCase) &&
                        !(sw.Publisher ?? string.Empty).Contains(kev.VendorProject, StringComparison.OrdinalIgnoreCase))
                        continue;

                    if (acceptedSet.Contains(kev.CveID)) continue;
                    if (!seenKey.Add($"{swName}|{kev.CveID}")) continue;

                    var severity = "High";
                    if (overrideMap is not null && overrideMap.TryGetValue(kev.CveID, out var ov))
                        severity = ScoreToSeverity(ov.Score, prefs);

                    findings.Add(new CveFindingDto
                    {
                        CveId = kev.CveID,
                        SoftwareName = swName,
                        InstalledVersion = string.IsNullOrWhiteSpace(sw.Version) ? "-" : sw.Version,
                        Severity = severity,
                        Summary = $"[CISA KEV] {kev.VulnerabilityName}",
                        Remediation = string.IsNullOrWhiteSpace(kev.RequiredAction) ? "Üretici güvenlik güncellemesini uygulayın." : kev.RequiredAction
                    });

                    matchedForApp++;
                    if (matchedForApp >= 2) break;
                }
            }
        }

        return findings;
    }

    private static string ScoreToSeverity(double score, CvssPreferencesRecord? prefs)
    {
        var crit = prefs?.CriticalThreshold ?? 9.0;
        var high = prefs?.HighThreshold ?? 7.0;
        var med = prefs?.MediumThreshold ?? 4.0;
        if (score >= crit) return "Critical";
        if (score >= high) return "High";
        if (score >= med) return "Medium";
        return "Low";
    }

    /// <summary>
    /// Returns true if installedVersion is strictly older than fixedVersion (or unknown/unparseable).
    /// Returns false when installedVersion >= fixedVersion (so patched software is NOT flagged!).
    /// </summary>
    private static bool IsVersionOutdated(string? installedRaw, string fixedRaw)
    {
        if (string.IsNullOrWhiteSpace(installedRaw) || installedRaw == "-" || installedRaw.Equals("Installed", StringComparison.OrdinalIgnoreCase))
            return true;

        var instParts = ExtractVersionNumbers(installedRaw);
        var fixParts = ExtractVersionNumbers(fixedRaw);
        if (instParts.Length == 0 || fixParts.Length == 0)
            return true;

        var maxLen = Math.Max(instParts.Length, fixParts.Length);
        for (var i = 0; i < maxLen; i++)
        {
            var a = i < instParts.Length ? instParts[i] : 0;
            var b = i < fixParts.Length ? fixParts[i] : 0;
            if (a < b) return true;
            if (a > b) return false;
        }
        return false; // Equal => already patched!
    }

    private static int[] ExtractVersionNumbers(string raw)
    {
        var m = Regex.Match(raw, @"\d+(\.\d+){0,3}");
        if (!m.Success) return [];
        return m.Value.Split('.', StringSplitOptions.RemoveEmptyEntries)
            .Select(s => int.TryParse(s, out var n) ? n : 0)
            .ToArray();
    }
}

/// <summary>
/// Refreshes the CISA KEV vulnerability catalog on startup and every 12 hours in the background.
/// </summary>
public sealed class CveCatalogRefreshBackgroundService(
    CveCatalogService catalog,
    ILogger<CveCatalogRefreshBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        try { await Task.Delay(TimeSpan.FromSeconds(15), stoppingToken); }
        catch (OperationCanceledException) { return; }

        while (!stoppingToken.IsCancellationRequested)
        {
            var (ok, count, msg) = await catalog.RefreshCisaKevAsync(stoppingToken);
            if (ok)
                logger.LogInformation("CISA KEV vulnerability catalog synced: {Count} active CVEs.", count);
            else
                logger.LogWarning("CISA KEV sync note: {Message}", msg);

            try { await Task.Delay(TimeSpan.FromHours(12), stoppingToken); }
            catch (OperationCanceledException) { break; }
        }
    }
}
