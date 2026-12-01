using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class EnterpriseSecurityService
{
    private readonly ConcurrentDictionary<string, string> _totpSecrets = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentQueue<RansomwareAlertDto> _ransomwareAlerts = new();

    private static readonly (string Keyword, string CveId, string Severity, string Summary, string Remediation)[] KnownCveRules =
    [
        ("Java", "CVE-2024-21147", "High", "Eski Java Runtime sürümü uzaktan kod çalıştırma riski taşıyabilir.", "JRE/JDK'yı en güncel LTS sürümüne yükseltin."),
        ("WinRAR", "CVE-2023-38831", "Critical", "WinRAR arşiv işleme zafiyeti.", "WinRAR 6.23 veya üzeri sürüme güncelleyin."),
        ("OpenSSL", "CVE-2024-5535", "High", "OpenSSL bellek okuma zafiyeti.", "OpenSSL 3.0.14+ sürümüne güncelleyin."),
        ("Chrome", "CVE-2024-7971", "High", "Tarayıcı V8 motoru güvenlik açığı kontrolü önerilir.", "Google Chrome otomatik güncellemelerini doğrulayın.")
    ];

    // --- RFC 6238 TOTP 2FA ---
    public TwoFactorSetupDto SetupTwoFactor(string email)
    {
        var secret = GenerateBase32Secret(20);
        _totpSecrets[email] = secret;
        var uri = $"otpauth://totp/BT-Takip:{Uri.EscapeDataString(email)}?secret={secret}&issuer=BT-Takip&digits=6&period=30";

        return new TwoFactorSetupDto
        {
            Email = email,
            SecretBase32 = secret,
            OtpAuthUri = uri
        };
    }

    public string? GetPendingSecret(string email) =>
        _totpSecrets.TryGetValue(email, out var secret) ? secret : null;

    public bool VerifyCodeWithSecret(string secretBase32, string code)
    {
        if (string.IsNullOrWhiteSpace(secretBase32) || string.IsNullOrWhiteSpace(code)) return false;
        var cleanCode = code.Replace(" ", string.Empty).Trim();
        var keyBytes = Base32Decode(secretBase32);
        var currentStep = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30;
        for (var offset = -1; offset <= 1; offset++)
        {
            if (ComputeTotp(keyBytes, currentStep + offset) == cleanCode)
                return true;
        }
        return false;
    }

    public bool VerifyTwoFactorCode(string email, string code) =>
        _totpSecrets.TryGetValue(email, out var secret) && VerifyCodeWithSecret(secret, code);

    // --- CVE & Compliance Audit ---
    public ComplianceReportDto EvaluateCompliance(DeviceSummaryDto device)
    {
        var avOk = !string.IsNullOrWhiteSpace(device.AntivirusStatus) &&
                   !device.AntivirusStatus.Contains("Disabled", StringComparison.OrdinalIgnoreCase) &&
                   !device.AntivirusStatus.Contains("Off", StringComparison.OrdinalIgnoreCase) &&
                   !device.AntivirusStatus.Contains("Unknown", StringComparison.OrdinalIgnoreCase);
        var fwOk = !string.IsNullOrWhiteSpace(device.FirewallStatus) &&
                   !device.FirewallStatus.Contains("Disabled", StringComparison.OrdinalIgnoreCase) &&
                   !device.FirewallStatus.Contains("Off", StringComparison.OrdinalIgnoreCase) &&
                   !device.FirewallStatus.Contains("Kapalı", StringComparison.OrdinalIgnoreCase) &&
                   !device.FirewallStatus.Contains("Unknown", StringComparison.OrdinalIgnoreCase);
        var findings = new List<CveFindingDto>();

        if (device.LatestInventory is not null)
        {
            foreach (var sw in device.LatestInventory.InstalledSoftware)
            {
                foreach (var rule in KnownCveRules)
                {
                    if (sw.Name.Contains(rule.Keyword, StringComparison.OrdinalIgnoreCase))
                    {
                        findings.Add(new CveFindingDto
                        {
                            CveId = rule.CveId,
                            SoftwareName = sw.Name,
                            InstalledVersion = sw.Version,
                            Severity = rule.Severity,
                            Summary = rule.Summary,
                            Remediation = rule.Remediation
                        });
                    }
                }
            }
        }

        var score = 100;
        if (!avOk) score -= 35;
        if (!fwOk) score -= 25;
        score -= Math.Min(40, findings.Count * 10);

        return new ComplianceReportDto
        {
            DeviceId = device.DeviceId,
            Hostname = device.Hostname,
            ComplianceScore = Math.Clamp(score, 0, 100),
            AntivirusCompliant = avOk,
            FirewallCompliant = fwOk,
            CveFindings = findings,
            EvaluatedAtUtc = DateTime.UtcNow
        };
    }

    // --- Ransomware Protection ---
    private const string RansomwareFile = "ransomware-alerts.json";

    public EnterpriseSecurityService()
    {
        foreach (var a in PersistentStoreHelper.Load<List<RansomwareAlertDto>>(RansomwareFile) ?? [])
            _ransomwareAlerts.Enqueue(a);
    }

    public RansomwareAlertDto RecordRansomwareAlert(RansomwareAlertDto alert)
    {
        _ransomwareAlerts.Enqueue(alert);
        while (_ransomwareAlerts.Count > 200) _ransomwareAlerts.TryDequeue(out _);
        PersistentStoreHelper.Save(RansomwareFile, _ransomwareAlerts.ToList());
        return alert;
    }

    public IReadOnlyList<RansomwareAlertDto> GetRansomwareAlerts() =>
        _ransomwareAlerts.Reverse().Take(100).ToList();

    private static string GenerateBase32Secret(int byteLength)
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        var bytes = RandomNumberGenerator.GetBytes(byteLength);
        var sb = new StringBuilder();
        foreach (var b in bytes)
            sb.Append(alphabet[b % alphabet.Length]);
        return sb.ToString();
    }

    private static byte[] Base32Decode(string base32)
    {
        const string alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
        var output = new List<byte>();
        int buffer = 0, bitsLeft = 0;

        foreach (var c in base32.ToUpperInvariant())
        {
            var val = alphabet.IndexOf(c);
            if (val < 0) continue;
            buffer = (buffer << 5) | val;
            bitsLeft += 5;
            if (bitsLeft >= 8)
            {
                output.Add((byte)((buffer >> (bitsLeft - 8)) & 0xFF));
                bitsLeft -= 8;
            }
        }
        return output.ToArray();
    }

    private static string ComputeTotp(byte[] key, long timestep)
    {
        var counter = BitConverter.GetBytes(timestep);
        if (BitConverter.IsLittleEndian) Array.Reverse(counter);

        using var hmac = new HMACSHA1(key);
        var hash = hmac.ComputeHash(counter);
        var offset = hash[^1] & 0x0F;
        var binary = ((hash[offset] & 0x7F) << 24)
                     | ((hash[offset + 1] & 0xFF) << 16)
                     | ((hash[offset + 2] & 0xFF) << 8)
                     | (hash[offset + 3] & 0xFF);
        return (binary % 1_000_000).ToString("D6");
    }
}
