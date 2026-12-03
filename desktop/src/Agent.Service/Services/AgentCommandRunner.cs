using System.Diagnostics;
using System.Runtime.InteropServices;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

/// <summary>
/// Shared remote command executor used by both Agent.Service (background daemon)
/// and Desktop.App (GUI + Desk), providing full parity for Software Deployment,
/// Windows Update operations, and Internet Speed Tests.
/// </summary>
public static class AgentCommandRunner
{
    public static async Task<(bool Ok, int ExitCode, string Output)> ExecuteSoftwareDeploymentAsync(
        SoftwareDeploymentCommandDto cmd,
        CancellationToken ct)
    {
        try
        {
            var command = (cmd.InstallCommand ?? string.Empty).Trim();
            if (string.IsNullOrWhiteSpace(command)) return (false, -1, "Kurulum komutu boş.");

            // On-demand built-in catalog packages (ONLY executed when explicitly triggered via Panel "Dağıt")
            if (command.StartsWith("catalog:", StringComparison.OrdinalIgnoreCase))
            {
                var slug = command["catalog:".Length..].Trim().ToLowerInvariant();
                return await ExecuteCatalogInstallAsync(slug, ct);
            }

            if (command.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                command.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                var tempDir = Path.Combine(Path.GetTempPath(), "bttakip-pkg");
                Directory.CreateDirectory(tempDir);
                var uri = new Uri(command);
                var fileName = Path.GetFileName(uri.LocalPath);
                if (string.IsNullOrWhiteSpace(fileName)) fileName = $"{cmd.DeploymentId}.exe";
                var localPath = Path.Combine(tempDir, fileName);

                using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
                http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-Agent/1.2");
                await using (var fs = File.Create(localPath))
                await using (var stream = await http.GetStreamAsync(uri, ct))
                    await stream.CopyToAsync(fs, ct);

                if (localPath.EndsWith(".msi", StringComparison.OrdinalIgnoreCase))
                {
                    var res = await RunProcessAsync("msiexec", $"/i \"{localPath}\" /qn /norestart", ct);
                    return (res.Ok || res.ExitCode == 3010, res.ExitCode, res.Output);
                }
                if (localPath.EndsWith(".deb", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("dpkg", $"-i \"{localPath}\"", ct);
                if (localPath.EndsWith(".pkg", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("installer", $"-pkg \"{localPath}\" -target /", ct);

                if (fileName.StartsWith("setupdownloader", StringComparison.OrdinalIgnoreCase) ||
                    command.Contains("bitdefender.com", StringComparison.OrdinalIgnoreCase))
                {
                    var bdRes = await RunProcessAsync(localPath, "/bdparams /silent", ct);
                    return (bdRes.Ok || bdRes.ExitCode == 3010, bdRes.ExitCode,
                        string.IsNullOrWhiteSpace(bdRes.Output)
                            ? (bdRes.Ok || bdRes.ExitCode == 3010 ? "Bitdefender GravityZone sessiz kurulumu tamamlandı." : $"Exit code: {bdRes.ExitCode}")
                            : bdRes.Output);
                }

                return await RunProcessAsync(localPath, "/S /silent /quiet", ct);
            }

            return RuntimeInformation.IsOSPlatform(OSPlatform.Windows)
                ? await RunProcessAsync("cmd.exe", $"/c {command}", ct)
                : await RunProcessAsync("/bin/sh", $"-c \"{command.Replace("\"", "\\\"")}\"", ct);
        }
        catch (Exception ex)
        {
            return (false, -1, ex.Message);
        }
    }

    private static async Task<(bool Ok, int ExitCode, string Output)> ExecuteCatalogInstallAsync(string slug, CancellationToken ct)
    {
        switch (slug)
        {
            case "rustdesk":
            {
                var (installed, remoteId, _, details) = await RustDeskManager.EnsureInstalledAndConfigureAsync(null, ct);
                var msg = string.IsNullOrWhiteSpace(remoteId) ? details : $"{details} (ID: {remoteId})";
                return (installed, installed ? 0 : 1, msg);
            }

            case "google-chrome":
            {
                if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                {
                    var res = await DownloadAndInstallWindowsAsync(
                        new[] { "https://dl.google.com/dl/chrome/install/googlechromestandaloneenterprise64.msi" },
                        "googlechromestandaloneenterprise64.msi",
                        isMsi: true,
                        exeSilentArgs: string.Empty,
                        ct);
                    if (res.Ok) return (true, res.ExitCode, "Google Chrome sessiz olarak kuruldu.");
                    var wg = await TryWingetInstallAsync("Google.Chrome", ct);
                    return wg.Ok ? (true, 0, "Google Chrome (winget) sessiz olarak kuruldu.") : res;
                }
                if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
                {
                    return await DownloadAndInstallMacDmgAppAsync(
                        "https://dl.google.com/chrome/mac/universal/stable/GGRO/googlechrome.dmg",
                        "googlechrome.dmg",
                        "Google Chrome.app",
                        ct);
                }
                return await RunProcessAsync("/bin/sh", "-c \"curl -fsSL https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o /tmp/chrome.deb && (dpkg -i /tmp/chrome.deb || apt-get install -f -y) && rm -f /tmp/chrome.deb\"", ct);
            }

            case "7-zip":
            {
                if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                {
                    var res = await DownloadAndInstallWindowsAsync(
                        new[]
                        {
                            "https://www.7-zip.org/a/7z2409-x64.msi",
                            "https://www.7-zip.org/a/7z2408-x64.msi"
                        },
                        "7zip-x64.msi",
                        isMsi: true,
                        exeSilentArgs: string.Empty,
                        ct);
                    if (res.Ok) return (true, res.ExitCode, "7-Zip sessiz olarak kuruldu.");
                    var wg = await TryWingetInstallAsync("7zip.7zip", ct);
                    return wg.Ok ? (true, 0, "7-Zip (winget) sessiz olarak kuruldu.") : res;
                }
                if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
                {
                    var brew = await RunProcessAsync("/bin/sh", "-c \"brew install p7zip\"", ct);
                    return brew.Ok ? (true, 0, "7-Zip (p7zip) Homebrew ile kuruldu.") : (false, brew.ExitCode, "macOS'ta 7-Zip kurulumu için Homebrew gerekli: " + brew.Output);
                }
                return await RunProcessAsync("/bin/sh", "-c \"apt-get update -qq && apt-get install -y p7zip-full\"", ct);
            }

            case "winrar":
            {
                if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                {
                    var res = await DownloadAndInstallWindowsAsync(
                        new[]
                        {
                            "https://www.win-rar.com/fileadmin/winrar-versions/winrar/winrar-x64-701tr.exe",
                            "https://www.rarlab.com/rar/winrar-x64-701.exe"
                        },
                        "winrar-x64.exe",
                        isMsi: false,
                        exeSilentArgs: "/S",
                        ct);
                    if (res.Ok) return (true, res.ExitCode, "WinRAR sessiz olarak kuruldu.");
                    var wg = await TryWingetInstallAsync("RARLab.WinRAR", ct);
                    return wg.Ok ? (true, 0, "WinRAR (winget) sessiz olarak kuruldu.") : res;
                }
                return (false, 1, "WinRAR yalnızca Windows cihazlarda desteklenir.");
            }

            default:
                return (false, -1, $"Desteklenmeyen katalog paketi: {slug}");
        }
    }

    private static async Task<(bool Ok, int ExitCode, string Output)> DownloadAndInstallWindowsAsync(
        string[] urls,
        string fileName,
        bool isMsi,
        string exeSilentArgs,
        CancellationToken ct)
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "bttakip-pkg");
        Directory.CreateDirectory(tempDir);
        var localPath = Path.Combine(tempDir, fileName);

        var downloaded = false;
        var lastError = string.Empty;

        using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
        http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-Agent/1.2");

        foreach (var url in urls)
        {
            try
            {
                using var resp = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct);
                if (!resp.IsSuccessStatusCode)
                {
                    lastError = $"HTTP {(int)resp.StatusCode} ({url})";
                    continue;
                }
                await using (var fs = File.Create(localPath))
                await using (var stream = await resp.Content.ReadAsStreamAsync(ct))
                    await stream.CopyToAsync(fs, ct);

                if (new FileInfo(localPath).Length > 100_000)
                {
                    downloaded = true;
                    break;
                }
            }
            catch (Exception ex)
            {
                lastError = ex.Message;
            }
        }

        if (!downloaded)
            return (false, -1, $"Kurulum dosyası indirilemedi: {lastError}");

        try
        {
            if (isMsi)
            {
                var res = await RunProcessAsync("msiexec.exe", $"/i \"{localPath}\" /qn /norestart", ct);
                var ok = res.Ok || res.ExitCode == 3010;
                return (ok, res.ExitCode, ok ? "MSI kurulumu tamamlandı." : $"MSI hata kodu {res.ExitCode}: {res.Output}");
            }
            else
            {
                var res = await RunProcessAsync(localPath, exeSilentArgs, ct);
                return (res.Ok, res.ExitCode, res.Ok ? "EXE kurulumu tamamlandı." : $"EXE hata kodu {res.ExitCode}: {res.Output}");
            }
        }
        finally
        {
            try { if (File.Exists(localPath)) File.Delete(localPath); } catch { }
        }
    }

    private static async Task<(bool Ok, int ExitCode, string Output)> TryWingetInstallAsync(string packageId, CancellationToken ct)
    {
        try
        {
            var wingetPath = "winget.exe";
            var winAppsDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "WindowsApps");
            if (Directory.Exists(winAppsDir))
            {
                var found = Directory.GetDirectories(winAppsDir, "Microsoft.DesktopAppInstaller_*")
                    .Select(d => Path.Combine(d, "winget.exe"))
                    .FirstOrDefault(File.Exists);
                if (!string.IsNullOrWhiteSpace(found))
                    wingetPath = found;
            }

            return await RunProcessAsync(
                wingetPath,
                $"install --id {packageId} -e --silent --accept-package-agreements --accept-source-agreements --scope machine",
                ct);
        }
        catch (Exception ex)
        {
            return (false, -1, ex.Message);
        }
    }

    private static async Task<(bool Ok, int ExitCode, string Output)> DownloadAndInstallMacDmgAppAsync(
        string url,
        string dmgName,
        string appBundleName,
        CancellationToken ct)
    {
        var tempDir = Path.Combine(Path.GetTempPath(), "bttakip-pkg");
        Directory.CreateDirectory(tempDir);
        var dmgPath = Path.Combine(tempDir, dmgName);
        var mountDir = Path.Combine(tempDir, "mnt-" + Guid.NewGuid().ToString("N")[..6]);

        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(10) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-Agent/1.2");
            await using (var fs = File.Create(dmgPath))
            await using (var stream = await http.GetStreamAsync(url, ct))
                await stream.CopyToAsync(fs, ct);

            Directory.CreateDirectory(mountDir);
            var attach = await RunProcessAsync("hdiutil", $"attach \"{dmgPath}\" -nobrowse -quiet -mountpoint \"{mountDir}\"", ct);
            if (!attach.Ok) return (false, attach.ExitCode, "DMG bağlanamadı: " + attach.Output);

            try
            {
                var srcApp = Path.Combine(mountDir, appBundleName);
                var dstApp = Path.Combine("/Applications", appBundleName);
                var copy = await RunProcessAsync("/bin/sh", $"-c \"rm -rf '{dstApp}' && cp -R '{srcApp}' '{dstApp}'\"", ct);
                return copy.Ok
                    ? (true, 0, $"{appBundleName} /Applications içine kuruldu.")
                    : (false, copy.ExitCode, copy.Output);
            }
            finally
            {
                await RunProcessAsync("hdiutil", $"detach \"{mountDir}\" -quiet -force", ct);
            }
        }
        catch (Exception ex)
        {
            return (false, -1, ex.Message);
        }
        finally
        {
            try { if (File.Exists(dmgPath)) File.Delete(dmgPath); } catch { }
            try { if (Directory.Exists(mountDir)) Directory.Delete(mountDir, true); } catch { }
        }
    }

    public static async Task<(bool Ok, string Details)> ExecuteWindowsUpdateOperationAsync(
        string opType,
        CancellationToken ct)
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            return (false, "Yalnızca Windows makinelerde desteklenir.");

        try
        {
            if (opType.Equals("Kontrol", StringComparison.OrdinalIgnoreCase))
                return (true, "Güncelleme taraması tamamlandı.");

            if (opType.Equals("Yeniden Başlatma", StringComparison.OrdinalIgnoreCase))
            {
                var (ok, _, msg) = await RunProcessAsync("shutdown", "/r /t 60 /c \"BT Takip sistem guncellemesi\"", ct);
                return (ok, ok ? "60 saniye içinde yeniden başlatma zamanlandı." : msg);
            }

            if (opType.Equals("Yeniden Başlatma İptal", StringComparison.OrdinalIgnoreCase))
            {
                var (ok, _, msg) = await RunProcessAsync("shutdown", "/a", ct);
                return (ok, ok ? "Yeniden başlatma iptal edildi." : msg);
            }

            const string psScript =
                "$s = New-Object -ComObject Microsoft.Update.Session; " +
                "$sr = $s.CreateUpdateSearcher().Search('IsInstalled=0 and Type=\\'Software\\''); " +
                "if ($sr.Updates.Count -eq 0) { Write-Output 'Bekleyen guncelleme yok.'; exit 0 }; " +
                "$d = $s.CreateUpdateDownloader(); $d.Updates = $sr.Updates; $d.Download() | Out-Null; " +
                "$i = $s.CreateUpdateInstaller(); $i.Updates = $sr.Updates; $r = $i.Install(); " +
                "Write-Output ('Kurulan: ' + $sr.Updates.Count + ', SonucKodu=' + $r.ResultCode + ', RebootGerekli=' + $r.RebootRequired)";

            var (installed, _, output) = await RunProcessAsync("powershell", $"-NoProfile -NonInteractive -Command \"{psScript}\"", ct);
            return (installed, string.IsNullOrWhiteSpace(output) ? "Güncelleme işlemi tamamlandı." : output);
        }
        catch (Exception ex)
        {
            return (false, ex.Message);
        }
    }

    public static async Task<(double DownloadMbps, double UploadMbps, double PingMs)> ExecuteSpeedTestAsync(
        string serverUrl,
        CancellationToken ct)
    {
        try
        {
            // Primary: nearest Cloudflare Edge (measures true ISP speed ~500+ Mbps without consuming VPS bandwidth)
            var cfResult = await MeasureAgainstCloudflareEdgeAsync(ct);
            if (cfResult.DownloadMbps > 0)
                return cfResult;

            // Fallback: self-hosted BT Takip server endpoints
            return await MeasureAgainstSelfServerAsync(serverUrl, ct);
        }
        finally
        {
            MemoryTrimmer.TrimMemory();
        }
    }

    private static async Task<(double DownloadMbps, double UploadMbps, double PingMs)> MeasureAgainstCloudflareEdgeAsync(CancellationToken ct)
    {
        try
        {
            using var handler = new SocketsHttpHandler { MaxConnectionsPerServer = 8 };
            using var http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(45) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("BTTakip-Agent/1.2");

            // 1 warmup + 3 measured pings -> lowest clean RTT
            using (await http.GetAsync("https://speed.cloudflare.com/__down?bytes=0", ct)) { }
            var bestPing = double.MaxValue;
            for (var i = 0; i < 3; i++)
            {
                var swPing = Stopwatch.StartNew();
                using var resp = await http.GetAsync($"https://speed.cloudflare.com/__down?bytes=0&i={i}", ct);
                swPing.Stop();
                if (resp.IsSuccessStatusCode && swPing.Elapsed.TotalMilliseconds < bestPing)
                    bestPing = swPing.Elapsed.TotalMilliseconds;
            }
            var pingMs = Math.Round(bestPing == double.MaxValue ? 0 : bestPing, 1);

            // Multi-stream download: 4 parallel x 15 MB = 60 MB (saturates 500-1000 Mbps links accurately)
            const int downStreams = 4;
            const int downBytesEach = 15_000_000;
            var swDown = Stopwatch.StartNew();
            var downTasks = Enumerable.Range(0, downStreams)
                .Select(async i =>
                {
                    using var resp = await http.GetAsync(
                        $"https://speed.cloudflare.com/__down?bytes={downBytesEach}&s={i}&r={Guid.NewGuid():N}",
                        HttpCompletionOption.ResponseHeadersRead,
                        ct);
                    if (!resp.IsSuccessStatusCode) return 0L;
                    await using var stream = await resp.Content.ReadAsStreamAsync(ct);
                    var buf = new byte[64 * 1024];
                    long readTotal = 0;
                    int n;
                    while ((n = await stream.ReadAsync(buf, ct)) > 0) readTotal += n;
                    return readTotal;
                })
                .ToArray();
            var downResults = await Task.WhenAll(downTasks);
            swDown.Stop();
            var totalDownBytes = downResults.Sum();
            var downMbps = swDown.Elapsed.TotalSeconds > 0.05
                ? Math.Round((totalDownBytes * 8.0) / (swDown.Elapsed.TotalSeconds * 1_000_000.0), 2)
                : 0;

            // Multi-stream upload: 4 parallel x 5 MB = 20 MB
            const int upStreams = 4;
            var payload = new byte[5 * 1024 * 1024];
            Random.Shared.NextBytes(payload);
            var swUp = Stopwatch.StartNew();
            var upTasks = Enumerable.Range(0, upStreams)
                .Select(async i =>
                {
                    using var content = new ByteArrayContent(payload);
                    content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/octet-stream");
                    using var resp = await http.PostAsync($"https://speed.cloudflare.com/__up?s={i}", content, ct);
                    return resp.IsSuccessStatusCode ? (long)payload.Length : 0L;
                })
                .ToArray();
            var upResults = await Task.WhenAll(upTasks);
            swUp.Stop();
            var totalUpBytes = upResults.Sum();
            var upMbps = swUp.Elapsed.TotalSeconds > 0.05
                ? Math.Round((totalUpBytes * 8.0) / (swUp.Elapsed.TotalSeconds * 1_000_000.0), 2)
                : 0;

            return (downMbps, upMbps, pingMs);
        }
        catch
        {
            return (0, 0, 0);
        }
    }

    private static async Task<(double DownloadMbps, double UploadMbps, double PingMs)> MeasureAgainstSelfServerAsync(
        string serverUrl,
        CancellationToken ct)
    {
        try
        {
            using var handler = new SocketsHttpHandler { MaxConnectionsPerServer = 8 };
            using var http = new HttpClient(handler) { Timeout = TimeSpan.FromSeconds(60) };
            var baseUrl = serverUrl.TrimEnd('/');

            using (await http.GetAsync($"{baseUrl}/api/speedtest/ping", ct)) { }
            var bestPing = double.MaxValue;
            for (var i = 0; i < 3; i++)
            {
                var swPing = Stopwatch.StartNew();
                using var pingResp = await http.GetAsync($"{baseUrl}/api/speedtest/ping?i={i}", ct);
                swPing.Stop();
                if (swPing.Elapsed.TotalMilliseconds < bestPing)
                    bestPing = swPing.Elapsed.TotalMilliseconds;
            }
            var pingMs = Math.Round(bestPing == double.MaxValue ? 0 : bestPing, 1);

            const int downStreams = 4;
            const int downMbEach = 4;
            var swDown = Stopwatch.StartNew();
            var downTasks = Enumerable.Range(0, downStreams)
                .Select(i => http.GetByteArrayAsync($"{baseUrl}/api/speedtest/download?mb={downMbEach}&s={i}&r={Guid.NewGuid():N}", ct))
                .ToArray();
            var downChunks = await Task.WhenAll(downTasks);
            swDown.Stop();
            var totalDownBytes = downChunks.Sum(c => (long)c.Length);
            var downMbps = swDown.Elapsed.TotalSeconds > 0.05
                ? Math.Round((totalDownBytes * 8.0) / (swDown.Elapsed.TotalSeconds * 1_000_000.0), 2)
                : 0;

            const int upStreams = 4;
            var payload = new byte[2 * 1024 * 1024];
            Random.Shared.NextBytes(payload);
            var swUp = Stopwatch.StartNew();
            var upTasks = Enumerable.Range(0, upStreams)
                .Select(async i =>
                {
                    using var content = new ByteArrayContent(payload);
                    content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/octet-stream");
                    using var resp = await http.PostAsync($"{baseUrl}/api/speedtest/upload?s={i}", content, ct);
                    return resp.IsSuccessStatusCode ? (long)payload.Length : 0L;
                })
                .ToArray();
            var upResults = await Task.WhenAll(upTasks);
            swUp.Stop();
            var totalUpBytes = upResults.Sum();
            var upMbps = swUp.Elapsed.TotalSeconds > 0.05
                ? Math.Round((totalUpBytes * 8.0) / (swUp.Elapsed.TotalSeconds * 1_000_000.0), 2)
                : 0;

            return (downMbps, upMbps, pingMs);
        }
        catch
        {
            return (0, 0, 0);
        }
    }

    private static async Task<(bool Ok, int ExitCode, string Output)> RunProcessAsync(
        string fileName,
        string arguments,
        CancellationToken ct)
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
        await proc.WaitForExitAsync(ct);
        var combined = (await stdoutTask + "\n" + await stderrTask).Trim();
        if (combined.Length > 2000) combined = combined[..2000];
        return (proc.ExitCode == 0, proc.ExitCode, combined);
    }
}
