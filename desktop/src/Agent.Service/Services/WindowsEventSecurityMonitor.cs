using System.Diagnostics;
using System.Runtime.InteropServices;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

/// <summary>
/// Evaluates the 12 Windows Event Log security rules (Brute Force, Privilege Escalation,
/// Multi-Service Crash, Suspicious PowerShell, RDP rules, Disk/NTFS/Storage errors).
/// </summary>
public static class WindowsEventSecurityMonitor
{
    private static readonly string[] SuspiciousScriptIndicators =
        ["-EncodedCommand", "-enc ", "DownloadString", "FromBase64String", "Invoke-Expression", "IEX(", "Net.WebClient"];

    private static readonly string[] BenignAgentPatterns =
        ["Get-WinEvent", "SoftwareLicensingProduct", "MSAcpi_ThermalZoneTemperature", "Win32_ComputerSystem", "AntiVirusProduct", "MSStorageDriver_FailurePredictStatus", "HKEY_USERS", "Win32_PhysicalMemory", "Win32_Processor"];

    public static List<SecurityEventDto> EvaluateEventLogRules(string deviceId, string hostname)
    {
        var events = new List<SecurityEventDto>();
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return events;

        try
        {
            // 1. Security Log (last 10 min): 4625 (Failed Logon), 4672 (Special Privileges)
            var secRaw = RunPs(
                "$t=(Get-Date).AddMinutes(-10); " +
                "Get-WinEvent -FilterHashtable @{LogName='Security';Id=@(4625,4672);StartTime=$t} -MaxEvents 100 -ErrorAction SilentlyContinue | " +
                "ForEach-Object { Write-Output ($_.Id.ToString() + '|' + ($_.Message -replace '\\r?\\n',' ').Substring(0, [Math]::Min(180, ($_.Message -replace '\\r?\\n',' ').Length))) }");

            var failedLogons = 0;
            var rdpFailed = 0;
            var privEscalations = 0;
            foreach (var line in SplitLines(secRaw))
            {
                if (line.StartsWith("4625|"))
                {
                    failedLogons++;
                    if (line.Contains("Logon Type:\t\t10", StringComparison.OrdinalIgnoreCase) || line.Contains("Logon Type: 10", StringComparison.OrdinalIgnoreCase))
                        rdpFailed++;
                }
                else if (line.StartsWith("4672|"))
                {
                    privEscalations++;
                }
            }

            if (failedLogons >= 5)
                events.Add(Make(deviceId, hostname, "SEC-01", "Brute Force Giriş Denemesi Tespiti", "Critical", $"Son 10 dakikada {failedLogons} başarısız giriş denemesi (Event 4625)."));
            if (rdpFailed >= 10)
                events.Add(Make(deviceId, hostname, "SEC-05", "RDP Brute Force Denemesi Tespiti", "Critical", $"Son 10 dakikada {rdpFailed} başarısız RDP giriş denemesi."));
            if (privEscalations >= 25)
                events.Add(Make(deviceId, hostname, "SEC-02", "Kullanıcı Yetki Yükseltme Tespiti", "Warning", $"Son 10 dakikada {privEscalations} yüksek yetkili oturum olayı (Event 4672)."));

            // 2. System Log (last 10 min): 7031/7034 (Service Crash), 7 (Disk Bad Block), 55 (NTFS), 153/129 (Storage)
            var sysRaw = RunPs(
                "$t=(Get-Date).AddMinutes(-10); " +
                "Get-WinEvent -FilterHashtable @{LogName='System';Id=@(7031,7034,7,55,153,129);StartTime=$t} -MaxEvents 60 -ErrorAction SilentlyContinue | " +
                "ForEach-Object { Write-Output $_.Id }");

            var sysIds = SplitLines(sysRaw);
            var svcCrashes = sysIds.Count(x => x is "7031" or "7034");
            if (svcCrashes >= 3)
                events.Add(Make(deviceId, hostname, "SEC-03", "Çoklu Servis Çökmesi Tespiti", "High", $"Son 10 dakikada {svcCrashes} Windows servisi beklenmedik şekilde sonlandı."));
            if (sysIds.Any(x => x == "7"))
                events.Add(Make(deviceId, hostname, "SEC-10", "Disk Donanım Arızası Tespiti", "Critical", "Windows System günlüğünde bozuk blok / disk donanım hatası (Event 7)."));
            if (sysIds.Any(x => x == "55"))
                events.Add(Make(deviceId, hostname, "SEC-11", "NTFS Bozulma Durumu Tespiti", "Critical", "NTFS dosya sistemi bozulma uyarısı tespit edildi (Event 55)."));
            if (sysIds.Any(x => x is "153" or "129"))
                events.Add(Make(deviceId, hostname, "SEC-12", "Depolama Altsistemi Hata Tespiti", "High", "Disk I/O yeniden deneme veya depolama altsistemi zaman aşımı (Event 129/153)."));

            // 3. PowerShell Operational (4104)
            var psRaw = RunPs(
                "$t=(Get-Date).AddMinutes(-10); " +
                "Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-PowerShell/Operational';Id=4104;StartTime=$t} -MaxEvents 25 -ErrorAction SilentlyContinue | " +
                "ForEach-Object { ($_.Message -replace '\\r?\\n',' ') }");
            foreach (var line in SplitLines(psRaw))
            {
                if (BenignAgentPatterns.Any(b => line.Contains(b, StringComparison.OrdinalIgnoreCase)))
                    continue;
                var matched = SuspiciousScriptIndicators.FirstOrDefault(tok => line.Contains(tok, StringComparison.OrdinalIgnoreCase));
                if (matched is not null)
                {
                    events.Add(Make(deviceId, hostname, "SEC-04", "Şüpheli PowerShell Aktivitesi Tespiti", "Critical", $"Şüpheli PowerShell komutu algılandı (belirteç: '{matched}')."));
                    break;
                }
            }

            // 4. TerminalServices-LocalSessionManager (21: Logon, 24: Disconnect)
            var rdpRaw = RunPs(
                "$t=(Get-Date).AddMinutes(-15); " +
                "Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TerminalServices-LocalSessionManager/Operational';Id=@(21,24);StartTime=$t} -MaxEvents 50 -ErrorAction SilentlyContinue | " +
                "ForEach-Object { Write-Output $_.Id }");
            var rdpIds = SplitLines(rdpRaw);
            var rdpLogons = rdpIds.Count(x => x == "21");
            var rdpDisconnects = rdpIds.Count(x => x == "24");
            if (rdpLogons > 0)
            {
                events.Add(Make(deviceId, hostname, "SEC-06", "RDP Uzak Masaüstü İzleme", "Info", $"Son 15 dakikada {rdpLogons} RDP oturumu açıldı."));
                var nowLocal = DateTime.Now;
                if (nowLocal.DayOfWeek is DayOfWeek.Saturday or DayOfWeek.Sunday || nowLocal.Hour < 8 || nowLocal.Hour >= 19)
                    events.Add(Make(deviceId, hostname, "SEC-07", "Mesai Dışı RDP Kullanımı Tespiti", "Warning", $"Mesai dışı saatte ({nowLocal:HH:mm}) RDP bağlantısı tespit edildi."));
                if (rdpLogons >= 3)
                    events.Add(Make(deviceId, hostname, "SEC-08", "Eş Zamanlı RDP Oturumu Tespiti", "Warning", $"Kısa sürede {rdpLogons} eş zamanlı RDP oturumu açıldı."));
            }
            if (rdpDisconnects >= 5)
                events.Add(Make(deviceId, hostname, "SEC-09", "RDP Oturum Anomali Tespiti", "Warning", $"Son 15 dakikada {rdpDisconnects} anormal RDP oturum kopması."));
        }
        catch
        {
            // Ignore when running without event log read privileges
        }

        return events;
    }

    private static SecurityEventDto Make(string deviceId, string hostname, string code, string name, string severity, string details) =>
        new()
        {
            DeviceId = deviceId,
            Hostname = hostname,
            RuleCode = code,
            RuleName = name,
            Severity = severity,
            Details = details,
            DetectedAtUtc = DateTime.UtcNow
        };

    private static List<string> SplitLines(string raw) =>
        raw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).ToList();

    private static string RunPs(string script)
    {
        try
        {
            using var p = Process.Start(new ProcessStartInfo
            {
                FileName = "powershell",
                Arguments = $"-NoProfile -NonInteractive -Command \"{script}\"",
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            });
            if (p is null) return string.Empty;
            var output = p.StandardOutput.ReadToEnd();
            p.WaitForExit(4000);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }
}
