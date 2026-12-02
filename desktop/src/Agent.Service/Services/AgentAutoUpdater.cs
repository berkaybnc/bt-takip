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

    public static string GetEffectiveVersion()
    {
        try
        {
            var verFile = Path.Combine(AppContext.BaseDirectory, "installed-version.txt");
            if (File.Exists(verFile))
            {
                var v = File.ReadAllText(verFile).Trim();
                if (Version.TryParse(v, out _)) return v;
            }
        }
        catch { }
        return CurrentVersion;
    }

    private static string? GetInstalledSha256()
    {
        try
        {
            var shaFile = Path.Combine(AppContext.BaseDirectory, "installed-sha256.txt");
            if (File.Exists(shaFile))
            {
                var s = File.ReadAllText(shaFile).Trim();
                if (!string.IsNullOrWhiteSpace(s)) return s;
            }
        }
        catch { }
        return null;
    }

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

            var effectiveLocal = GetEffectiveVersion();
            var platformId = ResolvePlatformId();
            string? downloadUrl = null;
            string? expectedSha256 = null;
            string? remoteVersionStr = doc.RootElement.TryGetProperty("version", out var vEl) ? vEl.GetString() : null;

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
                        var itemVer = item.TryGetProperty("version", out var ivEl) ? ivEl.GetString() : null;
                        if (!string.IsNullOrWhiteSpace(itemVer)) remoteVersionStr = itemVer;
                        break;
                    }
                }
            }

            if (string.IsNullOrWhiteSpace(remoteVersionStr) || string.IsNullOrWhiteSpace(downloadUrl)) return;
            if (!Version.TryParse(remoteVersionStr, out var remoteVer) || !Version.TryParse(effectiveLocal, out var localVer)) return;
            if (remoteVer <= localVer) return;

            var installedSha = GetInstalledSha256();
            if (!string.IsNullOrWhiteSpace(expectedSha256) &&
                !string.IsNullOrWhiteSpace(installedSha) &&
                string.Equals(expectedSha256.Trim(), installedSha.Trim(), StringComparison.OrdinalIgnoreCase))
            {
                return; // Already applied this exact package SHA-256
            }

            var fullUrl = downloadUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? downloadUrl : $"{baseUrl}{downloadUrl}";
            logger.LogInformation("AutoUpdater: New version {Remote} available (current {Local}). Downloading {Url}", remoteVer, localVer, fullUrl);

            var workDir = Path.Combine(Path.GetTempPath(), $"bttakip-update-{remoteVer}");
            Directory.CreateDirectory(workDir);
            var zipPath = Path.Combine(workDir, "agent-update.zip");

            await using (var fs = File.Create(zipPath))
            await using (var stream = await http.GetStreamAsync(fullUrl, ct))
                await stream.CopyToAsync(fs, ct);

            string? actualHash = null;
            await using (var checkStream = File.OpenRead(zipPath))
                actualHash = Convert.ToHexString(await SHA256.HashDataAsync(checkStream, ct)).ToLowerInvariant();

            if (!string.IsNullOrWhiteSpace(expectedSha256) &&
                !string.Equals(actualHash, expectedSha256.Trim().ToLowerInvariant(), StringComparison.OrdinalIgnoreCase))
            {
                logger.LogWarning("AutoUpdater: SHA-256 mismatch! Expected={Expected}, Actual={Actual}. Aborting update.", expectedSha256, actualHash);
                return;
            }

            var extractDir = Path.Combine(workDir, "extracted");
            if (Directory.Exists(extractDir)) Directory.Delete(extractDir, recursive: true);
            ZipFile.ExtractToDirectory(zipPath, extractDir, overwriteFiles: true);

            // Preserve existing machine agent-config.json
            var extractedCfg = Path.Combine(extractDir, "agent-config.json");
            if (File.Exists(extractedCfg)) File.Delete(extractedCfg);

            // Persist applied version & sha256 so updated agent reports new version and never update-loops
            await File.WriteAllTextAsync(Path.Combine(extractDir, "installed-version.txt"), remoteVersionStr.Trim(), ct);
            if (!string.IsNullOrWhiteSpace(actualHash))
                await File.WriteAllTextAsync(Path.Combine(extractDir, "installed-sha256.txt"), actualHash, ct);

            var installDir = AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar);
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var lockFile = Path.Combine(installDir, "updating.lock");
                var scriptPath = Path.Combine(workDir, "apply-update.cmd");
                var script = $"""
@echo off
echo updating > "{lockFile}"
timeout /t 2 /nobreak >nul
sc stop BTTakipAgent >nul 2>&1
timeout /t 4 /nobreak >nul
xcopy "{extractDir}\*" "{installDir}\" /E /Y /I >nul
del /f /q "{lockFile}" >nul 2>&1
sc start BTTakipAgent >nul 2>&1
""";
                await File.WriteAllTextAsync(scriptPath, script, ct);
                Process.Start(new ProcessStartInfo { FileName = "cmd.exe", Arguments = $"/c \"{scriptPath}\"", UseShellExecute = false, CreateNoWindow = true });
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var scriptPath = Path.Combine(workDir, "apply-update.sh");
                var script = $"""
#!/bin/sh
sleep 3
rm -f "{extractDir}/KURULUM-MAC.command" "{extractDir}/KALDIR-MAC.command"
cp -rf "{extractDir}/." "{installDir}/"
[ -f "{installDir}/Agent.Service" ] && chmod +x "{installDir}/Agent.Service" || true
launchctl kickstart -k system/com.medicom.bttakip.agent || true
""";
                await File.WriteAllTextAsync(scriptPath, script, ct);
                Process.Start(new ProcessStartInfo { FileName = "/bin/sh", Arguments = $"\"{scriptPath}\"", UseShellExecute = false, CreateNoWindow = true });
            }
            else
            {
                var scriptPath = Path.Combine(workDir, "apply-update.sh");
                var script = $"""
#!/bin/sh
sleep 3
cp -rf "{extractDir}/." "{installDir}/"
chmod +x "{installDir}/Agent.Service"
systemctl restart bttakip-agent || true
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
