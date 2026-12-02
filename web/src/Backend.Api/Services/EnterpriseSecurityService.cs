using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class EnterpriseSecurityService
{
    private readonly ConcurrentDictionary<string, string> _totpSecrets = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentQueue<RansomwareAlertDto> _ransomwareAlerts = new();
    private readonly CveCatalogService _cveCatalog;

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
    public ComplianceReportDto EvaluateCompliance(DeviceSummaryDto device, CvssPreferencesRecord? prefs = null)
    {
        var avOk = !string.IsNullOrWhiteSpace(device.AntivirusStatus) &&
                   !device.AntivirusStatus.Contains("Disabled", StringComparison.OrdinalIgnoreCase) &&
                   !device.AntivirusStatus.Contains("Off", StringComparison.OrdinalIgnoreCase) &&
                   !device.AntivirusStatus.Contains("Tespit Edilemedi", StringComparison.OrdinalIgnoreCase) &&
                   !device.AntivirusStatus.Contains("Unknown", StringComparison.OrdinalIgnoreCase);
        var fwOk = !string.IsNullOrWhiteSpace(device.FirewallStatus) &&
                   !device.FirewallStatus.Contains("Disabled", StringComparison.OrdinalIgnoreCase) &&
                   !device.FirewallStatus.Contains("Off", StringComparison.OrdinalIgnoreCase) &&
                   !device.FirewallStatus.Contains("Kapalı", StringComparison.OrdinalIgnoreCase) &&
                   !device.FirewallStatus.Contains("Unknown", StringComparison.OrdinalIgnoreCase);

        var findings = device.LatestInventory is not null
            ? _cveCatalog.ScanInstalledSoftware(device.LatestInventory.InstalledSoftware, prefs)
            : [];

        var score = 100;
        if (!avOk) score -= 30;
        if (!fwOk) score -= 20;
        var critCount = findings.Count(f => f.Severity.Equals("Critical", StringComparison.OrdinalIgnoreCase));
        var highCount = findings.Count(f => f.Severity.Equals("High", StringComparison.OrdinalIgnoreCase));
        var otherCount = findings.Count - critCount - highCount;
        score -= Math.Min(50, critCount * 15 + highCount * 8 + otherCount * 3);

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

    // --- Ransomware Protection & SuperAdmin Uninstall Key ---
    private const string RansomwareFile = "ransomware-alerts.json";
    private const string UninstallKeyFile = "uninstall-key.json";
    private UninstallKeyRecord _uninstallKey;

    public EnterpriseSecurityService(CveCatalogService cveCatalog)
    {
        _cveCatalog = cveCatalog;
        foreach (var a in PersistentStoreHelper.Load<List<RansomwareAlertDto>>(RansomwareFile) ?? [])
            _ransomwareAlerts.Enqueue(a);

        var loadedKey = PersistentStoreHelper.Load<UninstallKeyRecord>(UninstallKeyFile);
        if (loadedKey is not null && !string.IsNullOrWhiteSpace(loadedKey.Key))
        {
            _uninstallKey = loadedKey;
        }
        else
        {
            _uninstallKey = new UninstallKeyRecord { Key = GenerateUninstallKey(), UpdatedAtUtc = DateTime.UtcNow };
            PersistentStoreHelper.Save(UninstallKeyFile, _uninstallKey);
        }
    }

    public UninstallKeyRecord GetUninstallKey() => _uninstallKey;

    public UninstallKeyRecord RotateUninstallKey()
    {
        _uninstallKey = new UninstallKeyRecord { Key = GenerateUninstallKey(), UpdatedAtUtc = DateTime.UtcNow };
        PersistentStoreHelper.Save(UninstallKeyFile, _uninstallKey);
        return _uninstallKey;
    }

    public bool VerifyUninstallKey(string? candidate)
    {
        if (string.IsNullOrWhiteSpace(candidate)) return false;
        var a = Encoding.UTF8.GetBytes(candidate.Trim().ToUpperInvariant());
        var b = Encoding.UTF8.GetBytes(_uninstallKey.Key.Trim().ToUpperInvariant());
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }

    private static string GenerateUninstallKey()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var chars = new char[8];
        Span<byte> buf = stackalloc byte[8];
        RandomNumberGenerator.Fill(buf);
        for (var i = 0; i < 8; i++)
            chars[i] = alphabet[buf[i] % alphabet.Length];
        return $"MDC-{new string(chars[..4])}-{new string(chars[4..])}";
    }

    public sealed class UninstallKeyRecord
    {
        public string Key { get; set; } = string.Empty;
        public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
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
