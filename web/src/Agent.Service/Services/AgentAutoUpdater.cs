using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;

namespace Agent.Service.Services;

/// <summary>
/// Checks {serverUrl}/api/downloads/manifest for newer agent releases, verifies SHA-256,
/// and applies a safe background update while preserving agent-config.json.
/// </summary>
public static class AgentAutoUpdater
{
    public const string CurrentVersion = "1.2.0";

    private static string ResolvePlatformId()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return "win-x64-agent";
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            return RuntimeInformation.ProcessArchitecture == Architecture.Arm64 ? "osx-arm64" : "osx-x64";
        return "linux-x64";
    }

    public static async Task CheckAndApplyUpdateAsync(string serverUrl, ILogger logger, CancellationToken ct)
    {
        try
        {
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
            var baseUrl = serverUrl.TrimEnd('/');
            var json = await http.GetStringAsync($"{baseUrl}/api/downloads/manifest", ct);
            using var doc = JsonDocument.Parse(json);

            var remoteVersionStr = doc.RootElement.TryGetProperty("version", out var vEl) ? vEl.GetString() : null;
            if (string.IsNullOrWhiteSpace(remoteVersionStr)) return;
            if (!Version.TryParse(remoteVersionStr, out var remoteVer) || !Version.TryParse(CurrentVersion, out var localVer)) return;
            if (remoteVer <= localVer) return;

            var platformId = ResolvePlatformId();
            string? downloadUrl = null;
            string? expectedSha256 = null;
            if (doc.RootElement.TryGetProperty("items", out var itemsEl))
            {
                foreach (var item in itemsEl.EnumerateArray())
                {
                    var id = item.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
                    var avail = item.TryGetProperty("available", out var avEl) && avEl.GetBoolean();
                    if (string.Equals(id, platformId, StringComparison.OrdinalIgnoreCase) && avail)
                    {
                        downloadUrl = item.TryGetProperty("downloadUrl", out var dlEl) ? dlEl.GetString() : null;
                        expectedSha256 = item.TryGetProperty("sha256", out var shEl) ? shEl.GetString() : null;
                        break;
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(downloadUrl)) return;
            var fullUrl = downloadUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? downloadUrl : $"{baseUrl}{downloadUrl}";
            logger.LogInformation("AutoUpdater: New version {Remote} available (current {Local}). Downloading {Url}", remoteVer, localVer, fullUrl);

            var workDir = Path.Combine(Path.GetTempPath(), $"bttakip-update-{remoteVer}");
            Directory.CreateDirectory(workDir);
            var zipPath = Path.Combine(workDir, "agent-update.zip");

            await using (var fs = File.Create(zipPath))
            await using (var stream = await http.GetStreamAsync(fullUrl, ct))
                await stream.CopyToAsync(fs, ct);

            // Verify SHA-256 if provided by manifest
            if (!string.IsNullOrWhiteSpace(expectedSha256))
            {
                await using var checkStream = File.OpenRead(zipPath);
                var actualHash = Convert.ToHexString(await SHA256.HashDataAsync(checkStream, ct)).ToLowerInvariant();
                if (!string.Equals(actualHash, expectedSha256.Trim().ToLowerInvariant(), StringComparison.OrdinalIgnoreCase))
                {
                    logger.LogWarning("AutoUpdater: SHA-256 mismatch! Expected={Expected}, Actual={Actual}. Aborting update.", expectedSha256, actualHash);
                    return;
                }
            }

            var extractDir = Path.Combine(workDir, "extracted");
            if (Directory.Exists(extractDir)) Directory.Delete(extractDir, recursive: true);
            ZipFile.ExtractToDirectory(zipPath, extractDir, overwriteFiles: true);

            // Remove any agent-config.json from extracted update so existing machine config is preserved
            var extractedCfg = Path.Combine(extractDir, "agent-config.json");
            if (File.Exists(extractedCfg)) File.Delete(extractedCfg);

            var installDir = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var scriptPath = Path.Combine(workDir, "apply-update.cmd");
                var script = $"""
@echo off
timeout /t 3 /nobreak >nul
net stop BTTakipAgent >nul 2>&1
xcopy "{extractDir}\*" "{installDir}\" /E /Y /I >nul
net start BTTakipAgent >nul 2>&1
""";
                await File.WriteAllTextAsync(scriptPath, script, ct);
                Process.Start(new ProcessStartInfo { FileName = "cmd.exe", Arguments = $"/c \"{scriptPath}\"", UseShellExecute = false, CreateNoWindow = true });
            }
            else
            {
                var scriptPath = Path.Combine(workDir, "apply-update.sh");
                var restartCmd = RuntimeInformation.IsOSPlatform(OSPlatform.OSX)
                    ? "launchctl kickstart -k system/com.medicom.bttakip.agent || true"
                    : "systemctl restart bttakip-agent || true";
                var script = $"""
#!/bin/sh
sleep 3
cp -rf "{extractDir}/." "{installDir}/"
{restartCmd}
""";
                await File.WriteAllTextAsync(scriptPath, script, ct);
                Process.Start(new ProcessStartInfo { FileName = "/bin/sh", Arguments = $"\"{scriptPath}\"", UseShellExecute = false, CreateNoWindow = true });
            }

            logger.LogInformation("AutoUpdater: Update script launched for version {Remote}.", remoteVer);
        }
        catch (Exception ex)
        {
            logger.LogWarning("AutoUpdater check failed: {Msg}", ex.Message);
        }
    }
}
