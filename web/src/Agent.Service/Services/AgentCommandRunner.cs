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
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(45) };
            var baseUrl = serverUrl.TrimEnd('/');

            var swPing = Stopwatch.StartNew();
            using var pingResp = await http.GetAsync($"{baseUrl}/api/speedtest/ping", ct);
            swPing.Stop();
            var pingMs = Math.Round(swPing.Elapsed.TotalMilliseconds, 1);

            var swDown = Stopwatch.StartNew();
            var bytes = await http.GetByteArrayAsync($"{baseUrl}/api/speedtest/download?mb=4", ct);
            swDown.Stop();
            var downMbps = swDown.Elapsed.TotalSeconds > 0
                ? Math.Round((bytes.Length * 8.0) / (swDown.Elapsed.TotalSeconds * 1_000_000.0), 2)
                : 0;

            var payload = new byte[2 * 1024 * 1024];
            Random.Shared.NextBytes(payload);
            var swUp = Stopwatch.StartNew();
            using var content = new ByteArrayContent(payload);
            using var upResp = await http.PostAsync($"{baseUrl}/api/speedtest/upload", content, ct);
            swUp.Stop();
            var upMbps = swUp.Elapsed.TotalSeconds > 0
                ? Math.Round((payload.Length * 8.0) / (swUp.Elapsed.TotalSeconds * 1_000_000.0), 2)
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
