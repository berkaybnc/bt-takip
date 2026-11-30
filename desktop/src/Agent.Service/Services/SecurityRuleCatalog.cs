using System.Net.NetworkInformation;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

public static class SecurityRuleCatalog
{
    public static IReadOnlyList<SecurityRuleDefinitionDto> AllRules { get; } =
    [
        new() { Code = "BRUTE_FORCE_LOGIN", Name = "Brute Force Giriş Denemesi Tespiti", Description = "5 dk içinde 5+ başarısız giriş denemesi tespiti", Severity = "Critical" },
        new() { Code = "PRIVILEGE_ESCALATION", Name = "Kullanıcı Yetki Yükseltme Tespiti", Description = "Yetkisiz yetki yükseltme girişimlerinin loglanması", Severity = "Critical" },
        new() { Code = "MULTI_SERVICE_CRASH", Name = "Çoklu Servis Çökmesi Tespiti", Description = "10 dk içinde 3+ sistem servisi çökmesi tespiti", Severity = "Warning" },
        new() { Code = "SUSPICIOUS_POWERSHELL", Name = "Şüpheli PowerShell Aktivitesi Tespiti", Description = "Zararlı veya şifrelenmiş PowerShell/komut aktivitesi tespiti", Severity = "Critical" },
        new() { Code = "RDP_BRUTE_FORCE", Name = "RDP Brute Force Denemesi Tespiti", Description = "10 dk içinde 10+ RDP bağlantı denemesi tespiti", Severity = "Critical" },
        new() { Code = "RDP_MONITORING", Name = "RDP Uzak Masaüstü İzleme", Description = "Tüm RDP bağlantılarının mesai saati kontrolüyle izlenmesi", Severity = "Warning" },
        new() { Code = "RDP_AFTER_HOURS", Name = "Mesai Dışı RDP Kullanımı Tespiti", Description = "Mesai dışı saatlerde (19:00-08:00 / hafta sonu) RDP erişim tespiti", Severity = "Warning" },
        new() { Code = "RDP_CONCURRENT_SESSIONS", Name = "Eş Zamanlı RDP Oturumu Tespiti", Description = "5 dk içinde 3+ eş zamanlı RDP oturumu tespiti", Severity = "Warning" },
        new() { Code = "RDP_SESSION_ANOMALY", Name = "RDP Oturum Anomali Tespiti", Description = "15 dk içinde 5+ anormal RDP kopması tespiti", Severity = "Warning" },
        new() { Code = "DISK_HARDWARE_FAILURE", Name = "Disk Donanım Arızası Tespiti", Description = "Bad sector ve S.M.A.R.T. disk donanım arızası tespiti", Severity = "Critical" },
        new() { Code = "NTFS_CORRUPTION", Name = "NTFS / Dosya Sistemi Bozulma Tespiti", Description = "Dosya sistemi bozulması ve veri kaybı riski tespiti", Severity = "Critical" },
        new() { Code = "STORAGE_SUBSYSTEM_ERROR", Name = "Depolama Altsistemi Hata Tespiti", Description = "Disk I/O, SCSI ve depolama altsistemi hata tespiti", Severity = "Warning" }
    ];

    public static List<SecurityEventDto> EvaluateLocalRules(
        string deviceId,
        string hostname,
        IReadOnlyList<RunningProcessDto> processes,
        IReadOnlyList<SmartDiskHealthDto> smartDisks)
    {
        var events = new List<SecurityEventDto>();

        // Rule 4: Suspicious PowerShell process check
        var suspiciousPs = processes.Where(p =>
            p.Name.Contains("powershell", StringComparison.OrdinalIgnoreCase) ||
            p.Name.Contains("pwsh", StringComparison.OrdinalIgnoreCase)).ToList();

        if (suspiciousPs.Count >= 3)
        {
            events.Add(CreateEvent(deviceId, hostname, "SUSPICIOUS_POWERSHELL",
                $"Aynı anda {suspiciousPs.Count} adet PowerShell oturumu tespit edildi."));
        }

        // Rules 6 & 7: RDP port 3389 active / after-hours check
        try
        {
            var rdpConnections = IPGlobalProperties.GetIPGlobalProperties()
                .GetActiveTcpConnections()
                .Where(c => c.LocalEndPoint.Port == 3389 || c.RemoteEndPoint.Port == 3389)
                .ToList();

            if (rdpConnections.Count > 0)
            {
                var now = DateTime.Now;
                var isAfterHours = now.Hour < 8 || now.Hour >= 19 ||
                                   now.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday;

                if (isAfterHours)
                {
                    events.Add(CreateEvent(deviceId, hostname, "RDP_AFTER_HOURS",
                        $"Mesai dışı saatte {rdpConnections.Count} aktif RDP (3389) bağlantısı tespit edildi."));
                }

                if (rdpConnections.Count >= 3)
                {
                    events.Add(CreateEvent(deviceId, hostname, "RDP_CONCURRENT_SESSIONS",
                        $"{rdpConnections.Count} eş zamanlı RDP bağlantısı aktif."));
                }
            }
        }
        catch
        {
            // Ignore restricted network table access
        }

        // Rule 10: Disk hardware failure / bad sector check
        foreach (var disk in smartDisks)
        {
            if (disk.BadSectors > 0 || string.Equals(disk.Status, "FAIL", StringComparison.OrdinalIgnoreCase) || disk.HealthPercent < 60)
            {
                events.Add(CreateEvent(deviceId, hostname, "DISK_HARDWARE_FAILURE",
                    $"Disk '{disk.DriveName}' ({disk.Model}) sağlık uyarısı: Durum={disk.Status}, Kalan Ömür=%{disk.HealthPercent}, Hatalı Sektör={disk.BadSectors}."));
            }
        }

        return events;
    }

    private static SecurityEventDto CreateEvent(string deviceId, string hostname, string code, string details)
    {
        var def = AllRules.FirstOrDefault(r => r.Code == code);
        return new SecurityEventDto
        {
            DeviceId = deviceId,
            Hostname = hostname,
            RuleCode = code,
            RuleName = def?.Name ?? code,
            Severity = def?.Severity ?? "Warning",
            Details = details,
            DetectedAtUtc = DateTime.UtcNow
        };
    }
}
