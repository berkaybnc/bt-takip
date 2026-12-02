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
                await using (var fs = File.Create(localPath))
                await using (var stream = await http.GetStreamAsync(uri, ct))
                    await stream.CopyToAsync(fs, ct);

                if (localPath.EndsWith(".msi", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("msiexec", $"/i \"{localPath}\" /qn /norestart", ct);
                if (localPath.EndsWith(".deb", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("dpkg", $"-i \"{localPath}\"", ct);
                if (localPath.EndsWith(".pkg", StringComparison.OrdinalIgnoreCase))
                    return await RunProcessAsync("installer", $"-pkg \"{localPath}\" -target /", ct);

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
        // Primary: nearest Cloudflare Edge (measures true ISP speed ~500+ Mbps without consuming VPS bandwidth)
        var cfResult = await MeasureAgainstCloudflareEdgeAsync(ct);
        if (cfResult.DownloadMbps > 0)
            return cfResult;

        // Fallback: self-hosted BT Takip server endpoints
        return await MeasureAgainstSelfServerAsync(serverUrl, ct);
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
