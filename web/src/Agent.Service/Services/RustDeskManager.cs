using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace Agent.Service.Services;

/// <summary>
/// Detects, silently installs, configures unattended passwords, and reads real IDs
/// from the official RustDesk client across Windows, macOS, and Linux.
/// </summary>
public static class RustDeskManager
{
    public static string? FindExecutable()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var cands = new List<string>
            {
                @"C:\Program Files\RustDesk\rustdesk.exe",
                @"C:\Program Files (x86)\RustDesk\rustdesk.exe"
            };
            try
            {
                if (Directory.Exists(@"C:\Users"))
                {
                    foreach (var userDir in Directory.GetDirectories(@"C:\Users"))
                    {
                        var name = Path.GetFileName(userDir);
                        if (name is "Public" or "Default" or "Default User" or "All Users") continue;
                        cands.Add(Path.Combine(userDir, @"AppData\Local\Programs\RustDesk\rustdesk.exe"));
                    }
                }
            }
            catch { }
            return cands.FirstOrDefault(File.Exists);
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            const string macExe = "/Applications/RustDesk.app/Contents/MacOS/RustDesk";
            return File.Exists(macExe) ? macExe : null;
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
        {
            var cands = new[] { "/usr/bin/rustdesk", "/usr/local/bin/rustdesk" };
            return cands.FirstOrDefault(File.Exists);
        }

        return null;
    }

    public static bool IsInstalled() => FindExecutable() is not null;

    public static string? GetRealId()
    {
        try
        {
            // 1. Prefer the active RustDesk service / desktop user config (RustDesk.toml)
            //    so running as LocalSystem/root never creates a separate phantom ID!
            var tomlFiles = GetTomlCandidates()
                .Where(File.Exists)
                .OrderByDescending(p => File.GetLastWriteTimeUtc(p))
                .ToList();

            foreach (var toml in tomlFiles)
            {
                var id = ParseTomlId(toml);
                if (!string.IsNullOrWhiteSpace(id))
                    return FormatId(id);
            }

            // 2. On macOS, RustDesk stores enc_id (encrypted) in user's Preferences; query --get-id as the logged-in console user
            var exe = FindExecutable();
            if (exe is not null)
            {
                if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
                {
                    var consoleUser = GetMacConsoleUser();
                    if (!string.IsNullOrWhiteSpace(consoleUser) && !string.Equals(consoleUser, "root", StringComparison.OrdinalIgnoreCase))
                    {
                        var userId = RunCommand("su", $"- \"{consoleUser}\" -c \"\\\"{exe}\\\" --get-id\"", 8000).Trim();
                        var digits = ExtractDigits(userId);
                        if (digits.Length >= 6)
                            return FormatId(digits);
                    }
                }

                if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                {
                    // Official RustDesk Windows CLI quirk: rustdesk.exe is a GUI subsystem binary and ONLY outputs --get-id when piped (| more or PowerShell Out-String)
                    var pipedOut = RunCommand("cmd.exe", $"/c \"\"{exe}\" --get-id | more\"", 8000).Trim();
                    var pipedDigits = ExtractDigits(pipedOut);
                    if (pipedDigits.Length >= 6)
                        return FormatId(pipedDigits);

                    var psOut = RunCommand("powershell", $"-NoProfile -NonInteractive -Command \"& '{exe.Replace("'", "''")}' --get-id | Out-String\"", 8000).Trim();
                    var psDigits = ExtractDigits(psOut);
                    if (psDigits.Length >= 6)
                        return FormatId(psDigits);
                }

                var id = ExtractDigits(RunCommand(exe, "--get-id", 6000).Trim());
                if (id.Length >= 6)
                    return FormatId(id);
            }
        }
        catch { }

        return null;
    }

    public static async Task WakeInBackgroundAsync(CancellationToken ct)
    {
        try
        {
            var exe = FindExecutable();
            if (exe is null) return;

            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var (qCode, qOut) = await RunCommandAsync("sc.exe", "query RustDesk", 5000, ct);
                if (qCode != 0)
                {
                    await RunCommandAsync(exe, "--install-service", 15000, ct);
                    await RunCommandAsync("sc.exe", "config RustDesk start= auto", 5000, ct);
                    await RunCommandAsync("sc.exe", "start RustDesk", 10000, ct);
                }
                else if (!qOut.Contains("RUNNING", StringComparison.OrdinalIgnoreCase))
                {
                    await RunCommandAsync("sc.exe", "start RustDesk", 10000, ct);
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                // Ensure RustDesk is running silently in background (hidden, no focus steal)
                var (pgCode, _) = await RunCommandAsync("pgrep", "-x RustDesk", 3000, ct);
                if (pgCode != 0)
                {
                    var consoleUser = GetMacConsoleUser();
                    if (!string.IsNullOrWhiteSpace(consoleUser) && !string.Equals(consoleUser, "root", StringComparison.OrdinalIgnoreCase))
                    {
                        await RunCommandAsync("su", $"- \"{consoleUser}\" -c \"open -g -j -a /Applications/RustDesk.app\"", 8000, ct);
                    }
                    else
                    {
                        await RunCommandAsync("open", "-g -j -a /Applications/RustDesk.app", 8000, ct);
                    }
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                var (aCode, _) = await RunCommandAsync("systemctl", "is-active --quiet rustdesk", 5000, ct);
                if (aCode != 0)
                    await RunCommandAsync("systemctl", "start rustdesk", 10000, ct);
            }
        }
        catch { }
    }

    public static async Task<(bool Installed, string RemoteId, string? Password, string Details)> EnsureInstalledAndConfigureAsync(
        string? desiredPassword,
        CancellationToken ct)
    {
        try
        {
            var exe = FindExecutable();
            var justInstalled = false;

            if (exe is null)
            {
                var (ok, installMsg) = await InstallOfficialRustDeskAsync(ct);
                if (!ok)
                    return (false, string.Empty, desiredPassword, $"RustDesk kurulumu başarısız: {installMsg}");

                justInstalled = true;
                // rustdesk-setup.exe --silent-install spawns a background installer and exits immediately; wait up to 60s for binary
                for (var i = 0; i < 30; i++)
                {
                    exe = FindExecutable();
                    if (exe is not null) break;
                    await Task.Delay(2000, ct);
                }

                if (exe is null)
                    return (false, string.Empty, desiredPassword, "RustDesk kuruldu ancak çalıştırılabilir dosya henüz bulunamadı.");
            }

            if (string.Equals(desiredPassword, "__DISABLE_UNATTENDED__", StringComparison.OrdinalIgnoreCase))
            {
                RunRustDeskOption(exe, "--option approve-mode click");
                return (true, GetRealId() ?? string.Empty, null, "Gözetimsiz erişim kapatıldı (bağlantıda karşı taraf onayı istenecek).");
            }

            // Ensure the RustDesk background service is installed and RUNNING first so ID & config initialize cleanly!
            await EnsureServiceRunningAsync(exe, ct);

            if (!string.IsNullOrWhiteSpace(desiredPassword))
            {
                RunRustDeskOption(exe, $"--password \"{desiredPassword.Trim()}\"");
                RunRustDeskOption(exe, "--option approve-mode password");
                RunRustDeskOption(exe, "--option verification-method use-permanent-password");
            }

            // Wait up to 20 seconds for RustDesk ID generation & relay registration
            string? realId = null;
            for (var i = 0; i < 10; i++)
            {
                realId = GetRealId();
                if (!string.IsNullOrWhiteSpace(realId)) break;
                await Task.Delay(2000, ct);
            }

            var status = justInstalled
                ? "RustDesk kuruldu, servis başlatıldı ve katılımsız şifre tanımlandı."
                : "RustDesk servisi başlatıldı ve katılımsız şifre güncellendi.";

            return (true, realId ?? string.Empty, desiredPassword, status);
        }
        catch (Exception ex)
        {
            return (IsInstalled(), GetRealId() ?? string.Empty, desiredPassword, $"Hata: {ex.Message}");
        }
    }

    private static async Task EnsureServiceRunningAsync(string exe, CancellationToken ct)
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                // Install RustDesk Windows Service if missing, set auto-start, and start it
                var (qCode, qOut) = await RunCommandAsync("sc.exe", "query RustDesk", 8000, ct);
                if (qCode != 0)
                {
                    await RunCommandAsync(exe, "--install-service", 20000, ct);
                    await Task.Delay(2000, ct);
                }
                await RunCommandAsync("sc.exe", "config RustDesk start= auto", 8000, ct);
                if (!qOut.Contains("RUNNING", StringComparison.OrdinalIgnoreCase))
                {
                    await RunCommandAsync("sc.exe", "start RustDesk", 15000, ct);
                    await Task.Delay(3000, ct);
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                await RunCommandAsync(exe, "--install-service", 15000, ct);
                await RunCommandAsync("launchctl", "kickstart -k system/com.carriez.RustDesk_service", 10000, ct);
                await Task.Delay(2000, ct);
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                await RunCommandAsync("systemctl", "enable --now rustdesk", 15000, ct);
                await Task.Delay(2000, ct);
            }
        }
        catch { }
    }

    private static async Task<(bool Ok, string Message)> InstallOfficialRustDeskAsync(CancellationToken ct)
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            // 1. Try direct official GitHub release installer (works cleanly under LocalSystem service!)
            var url = await ResolveLatestAssetUrlAsync(name =>
                name.EndsWith("x86_64.exe", StringComparison.OrdinalIgnoreCase) &&
                name.StartsWith("rustdesk-", StringComparison.OrdinalIgnoreCase), ct);

            if (!string.IsNullOrWhiteSpace(url))
            {
                var tmpExe = Path.Combine(Path.GetTempPath(), "rustdesk-setup.exe");
                await DownloadFileAsync(url, tmpExe, ct);
                var (code, output) = await RunCommandAsync(tmpExe, "--silent-install", 180_000, ct);
                try { File.Delete(tmpExe); } catch { }
                if (code == 0 || FindExecutable() is not null)
                    return (true, "Official RustDesk installer succeeded.");
                return (false, string.IsNullOrWhiteSpace(output) ? $"Exit code {code}" : output);
            }

            // 2. Fallback to winget
            var (wCode, wOut) = await RunCommandAsync("winget",
                "install --id RustDesk.RustDesk -e --silent --accept-package-agreements --accept-source-agreements",
                180_000, ct);
            return (wCode == 0 || FindExecutable() is not null, wOut);
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var isArm = RuntimeInformation.ProcessArchitecture == Architecture.Arm64;
            var url = await ResolveLatestAssetUrlAsync(name =>
                name.EndsWith(".dmg", StringComparison.OrdinalIgnoreCase) &&
                (isArm
                    ? name.Contains("aarch64", StringComparison.OrdinalIgnoreCase) || name.Contains("arm64", StringComparison.OrdinalIgnoreCase)
                    : name.Contains("x86_64", StringComparison.OrdinalIgnoreCase)), ct);

            if (string.IsNullOrWhiteSpace(url))
                return (false, "macOS RustDesk indirme bağlantısı bulunamadı.");

            var dmgPath = Path.Combine(Path.GetTempPath(), "rustdesk-mac.dmg");
            const string mountPoint = "/Volumes/RustDeskInstallTmp";
            await DownloadFileAsync(url, dmgPath, ct);

            await RunCommandAsync("hdiutil", $"attach \"{dmgPath}\" -mountpoint \"{mountPoint}\" -nobrowse -quiet", 60_000, ct);
            var appSrc = Path.Combine(mountPoint, "RustDesk.app");
            if (Directory.Exists(appSrc))
            {
                await RunCommandAsync("rm", "-rf /Applications/RustDesk.app", 15_000, ct);
                await RunCommandAsync("cp", $"-R \"{appSrc}\" /Applications/RustDesk.app", 60_000, ct);
            }
            await RunCommandAsync("hdiutil", $"detach \"{mountPoint}\" -quiet", 30_000, ct);
            try { File.Delete(dmgPath); } catch { }
            return (FindExecutable() is not null, "macOS RustDesk kurulumu tamamlandı.");
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
        {
            var url = await ResolveLatestAssetUrlAsync(name =>
                name.EndsWith("x86_64.deb", StringComparison.OrdinalIgnoreCase), ct);
            if (string.IsNullOrWhiteSpace(url))
                return (false, "Linux RustDesk .deb paketi bulunamadı.");

            var debPath = Path.Combine(Path.GetTempPath(), "rustdesk.deb");
            await DownloadFileAsync(url, debPath, ct);
            await RunCommandAsync("dpkg", $"-i \"{debPath}\"", 120_000, ct);
            await RunCommandAsync("apt-get", "install -f -y", 120_000, ct);
            try { File.Delete(debPath); } catch { }
            return (FindExecutable() is not null, "Linux RustDesk kurulumu tamamlandı.");
        }

        return (false, "Desteklenmeyen işletim sistemi.");
    }

    private static async Task<string?> ResolveLatestAssetUrlAsync(Func<string, bool> predicate, CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(30) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-Agent/1.2");
        var json = await http.GetStringAsync("https://api.github.com/repos/rustdesk/rustdesk/releases/latest", ct);
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("assets", out var assets)) return null;

        foreach (var asset in assets.EnumerateArray())
        {
            var name = asset.TryGetProperty("name", out var nEl) ? nEl.GetString() : null;
            var url = asset.TryGetProperty("browser_download_url", out var uEl) ? uEl.GetString() : null;
            if (!string.IsNullOrWhiteSpace(name) && !string.IsNullOrWhiteSpace(url) && predicate(name))
                return url;
        }
        return null;
    }

    private static async Task DownloadFileAsync(string url, string destination, CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(5) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-Agent/1.2");
        await using var fs = File.Create(destination);
        await using var stream = await http.GetStreamAsync(url, ct);
        await stream.CopyToAsync(fs, ct);
    }

    private static IEnumerable<string> GetTomlCandidates()
    {
        var list = new List<string>();
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            // Priority 1: Windows RustDesk service profile (LocalService)
            list.Add(@"C:\Windows\ServiceProfiles\LocalService\AppData\Roaming\RustDesk\config\RustDesk.toml");
            // Priority 2: Logged-in user profiles (C:\Users\<user>\AppData\Roaming\RustDesk\config\RustDesk.toml)
            try
            {
                if (Directory.Exists(@"C:\Users"))
                {
                    foreach (var userDir in Directory.GetDirectories(@"C:\Users"))
                    {
                        var name = Path.GetFileName(userDir);
                        if (name is "Public" or "Default" or "Default User" or "All Users") continue;
                        list.Add(Path.Combine(userDir, "AppData", "Roaming", "RustDesk", "config", "RustDesk.toml"));
                    }
                }
            }
            catch { }
            // Priority 3: Current process AppData / LocalSystem fallback
            list.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RustDesk", "config", "RustDesk.toml"));
            list.Add(@"C:\Windows\System32\config\systemprofile\AppData\Roaming\RustDesk\config\RustDesk.toml");
            return list.Distinct(StringComparer.OrdinalIgnoreCase);
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            try
            {
                if (Directory.Exists("/Users"))
                {
                    foreach (var userDir in Directory.GetDirectories("/Users"))
                    {
                        var name = Path.GetFileName(userDir);
                        if (name is "Shared" or "Guest") continue;
                        list.Add(Path.Combine(userDir, "Library", "Preferences", "com.carriez.RustDesk", "RustDesk.toml"));
                    }
                }
            }
            catch { }
            list.Add("/var/root/Library/Preferences/com.carriez.RustDesk/RustDesk.toml");
            return list.Distinct();
        }

        try
        {
            if (Directory.Exists("/home"))
            {
                foreach (var userDir in Directory.GetDirectories("/home"))
                    list.Add(Path.Combine(userDir, ".config", "rustdesk", "RustDesk.toml"));
            }
        }
        catch { }
        list.Add("/root/.config/rustdesk/RustDesk.toml");
        return list.Distinct();
    }

    private static string? ParseTomlId(string path)
    {
        try
        {
            if (!File.Exists(path)) return null;
            foreach (var line in File.ReadLines(path))
            {
                var trimmed = line.Trim();
                if (trimmed.StartsWith("id ", StringComparison.OrdinalIgnoreCase) || trimmed.StartsWith("id=", StringComparison.OrdinalIgnoreCase))
                {
                    var parts = trimmed.Split('=', 2);
                    if (parts.Length == 2)
                    {
                        var val = parts[1].Trim().Trim('\'', '"', ' ');
                        if (val.Length >= 6 && val.All(char.IsDigit)) return val;
                    }
                }
            }
        }
        catch { }
        return null;
    }

    private static void RunRustDeskOption(string exe, string args)
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var consoleUser = GetMacConsoleUser();
            if (!string.IsNullOrWhiteSpace(consoleUser) && !string.Equals(consoleUser, "root", StringComparison.OrdinalIgnoreCase))
            {
                var escaped = args.Replace("\"", "\\\"");
                RunCommand("su", $"- \"{consoleUser}\" -c \"\\\"{exe}\\\" {escaped}\"", 10000);
                return;
            }
        }
        RunCommand(exe, args, 10000);
    }

    private static string? GetMacConsoleUser()
    {
        try
        {
            var u = RunCommand("stat", "-f%Su /dev/console", 3000).Trim();
            if (!string.IsNullOrWhiteSpace(u) && u != "loginwindow") return u;
        }
        catch { }
        return null;
    }

    private static string ExtractDigits(string raw)
    {
        foreach (var line in raw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Reverse())
        {
            var clean = new string(line.Where(char.IsDigit).ToArray());
            if (clean.Length >= 6 && clean.Length <= 12) return clean;
        }
        return string.Empty;
    }

    private static string FormatId(string digits)
    {
        var clean = new string(digits.Where(char.IsDigit).ToArray());
        if (clean.Length == 9) return $"{clean[..3]} {clean[3..6]} {clean[6..9]}";
        return clean;
    }

    private static string RunCommand(string fileName, string arguments, int timeoutMs)
    {
        try
        {
            using var proc = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = fileName,
                    Arguments = arguments,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            proc.Start();
            var output = proc.StandardOutput.ReadToEnd();
            proc.WaitForExit(timeoutMs);
            return output;
        }
        catch { return string.Empty; }
    }

    private static async Task<(int ExitCode, string Output)> RunCommandAsync(string fileName, string arguments, int timeoutMs, CancellationToken ct)
    {
        try
        {
            using var proc = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = fileName,
                    Arguments = arguments,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            proc.Start();
            var stdoutTask = proc.StandardOutput.ReadToEndAsync(ct);
            var stderrTask = proc.StandardError.ReadToEndAsync(ct);
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(timeoutMs);
            await proc.WaitForExitAsync(timeoutCts.Token);
            var combined = (await stdoutTask + "\n" + await stderrTask).Trim();
            return (proc.ExitCode, combined.Length > 500 ? combined[..500] : combined);
        }
        catch (Exception ex)
        {
            return (-1, ex.Message);
        }
    }
}
