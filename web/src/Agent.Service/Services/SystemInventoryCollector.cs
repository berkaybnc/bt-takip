using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

public sealed class SystemInventoryCollector
{
    private readonly string _deviceId;
    private readonly string _remoteId;
    private string _cachedAntivirus = "Bilinmiyor";
    private string _cachedFirewall = "Bilinmiyor";
    private DateTime _lastSecurityCheckUtc = DateTime.MinValue;

    public SystemInventoryCollector()
    {
        var stableId = GetStableMachineIdentity();
        var seed = $"{Environment.MachineName}-{stableId}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(seed));
        _deviceId = Convert.ToHexString(hash)[..16].ToLowerInvariant();

        var rustDeskId = RustDeskManager.GetRealId();
        if (!string.IsNullOrWhiteSpace(rustDeskId))
        {
            _remoteId = rustDeskId;
        }
        else
        {
            var numeric = BitConverter.ToUInt32(hash, 0) % 900_000_000 + 100_000_000;
            var raw = numeric.ToString("D9");
            _remoteId = $"{raw[..3]} {raw[3..6]} {raw[6..9]}";
        }
    }

    private static string GetStableMachineIdentity()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var regOut = RunShellCommand("reg", @"query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid");
                foreach (var line in regOut.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                {
                    if (line.Contains("MachineGuid", StringComparison.OrdinalIgnoreCase))
                    {
                        var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
                        if (parts.Length >= 3 && parts[^1].Length >= 16)
                            return parts[^1].Trim();
                    }
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var ioOut = RunShellCommand("ioreg", "-rd1 -c IOPlatformExpertDevice");
                foreach (var line in ioOut.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                {
                    if (line.Contains("IOPlatformUUID", StringComparison.OrdinalIgnoreCase))
                    {
                        var lastQuote = line.LastIndexOf('"');
                        var prevQuote = lastQuote > 0 ? line.LastIndexOf('"', lastQuote - 1) : -1;
                        if (prevQuote >= 0 && lastQuote > prevQuote)
                            return line[(prevQuote + 1)..lastQuote].Trim();
                    }
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                foreach (var p in new[] { "/etc/machine-id", "/var/lib/dbus/machine-id" })
                {
                    if (File.Exists(p))
                    {
                        var id = File.ReadAllText(p).Trim();
                        if (!string.IsNullOrWhiteSpace(id)) return id;
                    }
                }
            }
        }
        catch { }

        return Environment.MachineName;
    }

    private static string? DetectRustDeskId()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var exePaths = new[]
                {
                    @"C:\Program Files\RustDesk\rustdesk.exe",
                    @"C:\Program Files (x86)\RustDesk\rustdesk.exe"
                };
                foreach (var exe in exePaths)
                {
                    if (File.Exists(exe))
                    {
                        var id = RunShellCommand(exe, "--get-id").Trim();
                        if (id.Length >= 6 && id.All(char.IsDigit)) return id;
                    }
                }

                var tomlPaths = new[]
                {
                    Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "RustDesk", "config", "RustDesk.toml"),
                    @"C:\Windows\ServiceProfiles\LocalService\AppData\Roaming\RustDesk\config\RustDesk.toml"
                };
                foreach (var toml in tomlPaths)
                {
                    var id = ParseRustDeskTomlId(toml);
                    if (!string.IsNullOrWhiteSpace(id)) return id;
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var macExe = "/Applications/RustDesk.app/Contents/MacOS/RustDesk";
                if (File.Exists(macExe))
                {
                    var id = RunShellCommand(macExe, "--get-id").Trim();
                    if (id.Length >= 6 && id.All(char.IsDigit)) return id;
                }
                var macToml = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "Library", "Preferences", "com.carriez.RustDesk", "RustDesk.toml");
                var parsed = ParseRustDeskTomlId(macToml);
                if (!string.IsNullOrWhiteSpace(parsed)) return parsed;
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                var id = RunShellCommand("rustdesk", "--get-id").Trim();
                if (id.Length >= 6 && id.All(char.IsDigit)) return id;
                var linToml = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".config", "rustdesk", "RustDesk.toml");
                var parsed = ParseRustDeskTomlId(linToml);
                if (!string.IsNullOrWhiteSpace(parsed)) return parsed;
            }
        }
        catch
        {
            // Fallback to generated ID if RustDesk is not installed
        }

        return null;
    }

    private static string? ParseRustDeskTomlId(string path)
    {
        if (!File.Exists(path)) return null;
        foreach (var line in File.ReadLines(path))
        {
            var trimmed = line.Trim();
            if (trimmed.StartsWith("id", StringComparison.OrdinalIgnoreCase) && trimmed.Contains('='))
            {
                var val = trimmed.Split('=', 2)[1].Trim().Trim('\'', '"');
                if (val.Length >= 6 && val.All(char.IsDigit)) return val;
            }
        }
        return null;
    }

    public string DeviceId => _deviceId;
    public string RemoteId => _remoteId;

    public HardwareInventoryDto CollectInventory(string customerToken)
    {
        var disks = CollectDisks();
        var networks = CollectNetworkInterfaces();
        var software = CollectInstalledSoftware();

        var (osName, osVersion) = GetOsNameAndVersion();
        var (realUser, detectedEmail, detectedAccType, detectedMsAccount) = DetectLoggedInUserAndMailProfile();
        var rdInstalled = RustDeskManager.IsInstalled();
        var liveRdId = rdInstalled ? RustDeskManager.GetRealId() : null;
        var effectiveRemoteId = !string.IsNullOrWhiteSpace(liveRdId) ? liveRdId : _remoteId;

        return new HardwareInventoryDto
        {
            DeviceId = _deviceId,
            RemoteId = effectiveRemoteId,
            Hostname = Environment.MachineName,
            OsName = osName,
            OsVersion = osVersion,
            OsProductKey = GetOsProductKey(),
            OsLicenseStatus = GetOsLicenseStatus(),
            OfficeLicenseInfo = GetOfficeLicenseInfo(),
            Architecture = RuntimeInformation.OSArchitecture.ToString(),
            CpuModel = GetCpuModel(),
            CpuCores = Environment.ProcessorCount,
            TotalRamMb = GetTotalRamMb(),
            RamType = GetRamType(),
            Manufacturer = GetManufacturer(),
            Model = GetHardwareModel(),
            SerialNumber = GetSerialNumber(),
            BiosVersion = GetBiosVersion(),
            GpuModel = GetGpuModel(),
            ChassisType = DetectChassisType(osName),
            VirtualizationType = GetVirtualizationType(),
            DomainName = Environment.UserDomainName,
            ActiveUser = string.IsNullOrWhiteSpace(realUser) ? Environment.UserName : realUser,
            DetectedUserEmail = detectedEmail,
            DetectedAccountType = detectedAccType,
            DetectedMicrosoftAccount = detectedMsAccount,
            AgentVersion = AgentAutoUpdater.GetEffectiveVersion(),
            CustomerToken = customerToken,
            RustDeskInstalled = rdInstalled,
            Disks = disks,
            NetworkInterfaces = networks,
            InstalledSoftware = software,
            CollectedAtUtc = DateTime.UtcNow
        };
    }

    public TelemetrySnapshotDto CollectTelemetry()
    {
        var disks = CollectDisks();
        var avgDiskUsed = disks.Count > 0 ? Math.Round(disks.Average(d => d.UsedPercent), 1) : 0;
        var totalRamMb = GetTotalRamMb();
        var usedRamMb = GetUsedRamMb(totalRamMb);
        var ramPct = totalRamMb > 0 ? Math.Round((double)usedRamMb / totalRamMb * 100.0, 1) : 0;

        var openPorts = new List<int>();
        try
        {
            openPorts = IPGlobalProperties.GetIPGlobalProperties()
                .GetActiveTcpListeners()
                .Select(ep => ep.Port)
                .Distinct()
                .OrderBy(p => p)
                .Take(25)
                .ToList();
        }
        catch
        {
            // Ignore permission-restricted port inspection
        }

        if ((DateTime.UtcNow - _lastSecurityCheckUtc).TotalMinutes >= 5)
        {
            _cachedAntivirus = DetectAntivirusStatus();
            _cachedFirewall = DetectFirewallStatus();
            _lastSecurityCheckUtc = DateTime.UtcNow;
        }

        return new TelemetrySnapshotDto
        {
            DeviceId = _deviceId,
            RemoteId = _remoteId,
            Hostname = Environment.MachineName,
            CpuUsagePercent = GetCpuUsagePercent(),
            RamUsagePercent = ramPct,
            RamUsedMb = usedRamMb,
            RamTotalMb = totalRamMb,
            DiskUsagePercent = avgDiskUsed,
            UptimeSeconds = Environment.TickCount64 / 1000,
            ActiveUser = Environment.UserName,
            AntivirusStatus = _cachedAntivirus,
            FirewallStatus = _cachedFirewall,
            OpenPorts = openPorts,
            TimestampUtc = DateTime.UtcNow
        };
    }

    private static List<DiskInfoDto> CollectDisks()
    {
        var result = new List<DiskInfoDto>();
        foreach (var drive in DriveInfo.GetDrives())
        {
            try
            {
                if (!drive.IsReady || drive.DriveType != DriveType.Fixed || drive.TotalSize <= 0)
                    continue;

                var name = drive.Name ?? string.Empty;
                var totalGb = Math.Round(drive.TotalSize / 1_073_741_824.0, 1);
                var freeGb = Math.Round(drive.AvailableFreeSpace / 1_073_741_824.0, 1);

                // macOS: filter out APFS container sub-volumes (/System/Volumes/*) and mounted .dmg disk images (< 2 GB or 100% read-only under /Volumes/)
                if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
                {
                    if (name.StartsWith("/System/Volumes/", StringComparison.OrdinalIgnoreCase) ||
                        name.StartsWith("/private/", StringComparison.OrdinalIgnoreCase) ||
                        name.StartsWith("/dev", StringComparison.OrdinalIgnoreCase))
                        continue;

                    if (name.StartsWith("/Volumes/", StringComparison.OrdinalIgnoreCase) &&
                        (totalGb < 2.0 || (freeGb == 0 && totalGb < 20.0)))
                        continue;
                }
                else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
                {
                    if (name.StartsWith("/snap/", StringComparison.OrdinalIgnoreCase) ||
                        name.StartsWith("/boot", StringComparison.OrdinalIgnoreCase) ||
                        name.StartsWith("/run", StringComparison.OrdinalIgnoreCase) ||
                        totalGb < 1.0)
                        continue;
                }

                result.Add(new DiskInfoDto
                {
                    Name = name,
                    FileSystem = drive.DriveFormat,
                    TotalGb = totalGb,
                    FreeGb = freeGb
                });
            }
            catch
            {
                // Skip inaccessible mounts
            }
        }
        return result;
    }

    private static List<NetworkInterfaceDto> CollectNetworkInterfaces()
    {
        var list = new List<NetworkInterfaceDto>();
        try
        {
            foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback)
                    continue;

                var ipProps = nic.GetIPProperties();
                var ip = ipProps.UnicastAddresses
                    .FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?
                    .Address.ToString() ?? string.Empty;

                if (string.IsNullOrWhiteSpace(ip))
                    continue;

                var gateway = ipProps.GatewayAddresses
                    .FirstOrDefault(g => g.Address.AddressFamily == AddressFamily.InterNetwork)?
                    .Address.ToString() ?? "-";

                var dns = string.Join(", ", ipProps.DnsAddresses
                    .Where(d => d.AddressFamily == AddressFamily.InterNetwork)
                    .Select(d => d.ToString())
                    .Take(2));

                var stats = nic.GetIPv4Statistics();

                list.Add(new NetworkInterfaceDto
                {
                    Name = nic.Name,
                    IpAddress = ip,
                    MacAddress = BitConverter.ToString(nic.GetPhysicalAddress().GetAddressBytes()),
                    Status = nic.OperationalStatus.ToString(),
                    GatewayIp = gateway,
                    DnsServers = string.IsNullOrWhiteSpace(dns) ? "-" : dns,
                    LinkSpeedMbps = nic.Speed > 0 ? nic.Speed / 1_000_000 : 0,
                    BytesSentMb = Math.Round(stats.BytesSent / (1024.0 * 1024.0), 1),
                    BytesReceivedMb = Math.Round(stats.BytesReceived / (1024.0 * 1024.0), 1)
                });
            }
        }
        catch
        {
            // Ignore NIC enumeration errors
        }
        return list
            .OrderByDescending(n => n.Status == "Up" && !n.IpAddress.StartsWith("169.254."))
            .ThenByDescending(n => n.Status == "Up")
            .ToList();
    }

    private static List<InstalledSoftwareDto> CollectInstalledSoftware()
    {
        var software = new List<InstalledSoftwareDto>();
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX) && Directory.Exists("/Applications"))
            {
                foreach (var appDir in Directory.GetDirectories("/Applications", "*.app").OrderBy(x => x).Take(60))
                {
                    software.Add(new InstalledSoftwareDto
                    {
                        Name = Path.GetFileNameWithoutExtension(appDir),
                        Version = "macOS App",
                        Publisher = "Installed Application"
                    });
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                // Full Windows Registry Uninstall scan (64-bit, 32-bit WOW6432Node, and per-user) to detect Office, CAD, ERP & all apps
                const string psApps =
                    "$paths = @(" +
                    "'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
                    "'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*'," +
                    "'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*');" +
                    "Get-ItemProperty $paths -ErrorAction SilentlyContinue | " +
                    "Where-Object { $_.DisplayName -and $_.DisplayName.Trim().Length -gt 0 } | " +
                    "Sort-Object DisplayName -Unique | Select-Object -First 300 | " +
                    "ForEach-Object { Write-Output ($_.DisplayName.Trim() + '|' + ([string]$_.DisplayVersion).Trim() + '|' + ([string]$_.Publisher).Trim()) }";

                var detectedAppLicenses = CollectReadableWindowsAppLicenses();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var regOut = RunPowerShellScript(psApps, 12000);
                foreach (var line in regOut.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                {
                    var parts = line.Split('|');
                    var name = parts[0].Trim();
                    if (string.IsNullOrWhiteSpace(name) || !seen.Add(name)) continue;
                    software.Add(new InstalledSoftwareDto
                    {
                        Name = name,
                        Version = parts.Length > 1 && !string.IsNullOrWhiteSpace(parts[1]) ? parts[1].Trim() : "-",
                        Publisher = parts.Length > 2 && !string.IsNullOrWhiteSpace(parts[2]) ? parts[2].Trim() : "-",
                        LicenseInfo = MatchDetectedAppLicense(name, detectedAppLicenses)
                    });
                }

                // Supplement with Program Files directories if not already captured
                foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86) })
                {
                    if (string.IsNullOrWhiteSpace(root) || !Directory.Exists(root)) continue;
                    foreach (var dir in Directory.GetDirectories(root).OrderBy(x => x))
                    {
                        var folderName = Path.GetFileName(dir);
                        if (string.IsNullOrWhiteSpace(folderName) || seen.Any(s => s.Contains(folderName, StringComparison.OrdinalIgnoreCase))) continue;
                        if (software.Count >= 350) break;
                        seen.Add(folderName);
                        software.Add(new InstalledSoftwareDto
                        {
                            Name = folderName,
                            Version = "Installed",
                            Publisher = "Program Files",
                            LicenseInfo = MatchDetectedAppLicense(folderName, detectedAppLicenses)
                        });
                    }
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                var output = RunShellCommand("dpkg-query", "-W -f=${Package}|${Version}\\n");
                foreach (var line in output.Split('\n', StringSplitOptions.RemoveEmptyEntries).Take(60))
                {
                    var parts = line.Split('|');
                    software.Add(new InstalledSoftwareDto
                    {
                        Name = parts[0],
                        Version = parts.Length > 1 ? parts[1] : "-",
                        Publisher = "dpkg"
                    });
                }
            }
        }
        catch
        {
            // Keep inventory resilient if software scan is restricted
        }

        return software;
    }

    private static Dictionary<string, string> CollectReadableWindowsAppLicenses()
    {
        var map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return map;
        try
        {
            const string psLic = @"
$ErrorActionPreference = 'SilentlyContinue'
# 1) SolidWorks Serial Number or SNL Server
$swSerial = ''
$swReg = Get-ItemProperty 'HKLM:\SOFTWARE\SolidWorks\Licenses\Serial Numbers'
if ($swReg) {
    foreach ($p in $swReg.PSObject.Properties) {
        if ($p.Name -notmatch '^PS' -and $p.Value -and ([string]$p.Value).Trim().Length -ge 8) {
            $swSerial = ([string]$p.Value).Trim(); break
        }
    }
}
$swSrv = [Environment]::GetEnvironmentVariable('SW_D_LICENSE_FILE', 'Machine')
if (-not $swSrv) { $swSrv = [Environment]::GetEnvironmentVariable('SNL_LICENSE_FILE', 'Machine') }
if ($swSerial) { Write-Output ('solidworks|Lisans: ' + $swSerial) }
elseif ($swSrv) { Write-Output ('solidworks|Lisans Sunucusu: ' + $swSrv.Trim()) }

# 2) Creo / PTC License Server
$ptc = [Environment]::GetEnvironmentVariable('PTC_D_LICENSE_FILE', 'Machine')
if (-not $ptc) { $ptc = [Environment]::GetEnvironmentVariable('PTCD_LICENSE_FILE', 'Machine') }
if ($ptc) { Write-Output ('creo|Lisans Sunucusu: ' + $ptc.Trim()) }

# 3) AutoCAD / NavisWorks / Autodesk License Server
$adsk = [Environment]::GetEnvironmentVariable('ADSKFLEX_LICENSE_FILE', 'Machine')
if ($adsk) {
    Write-Output ('autocad|Lisans Sunucusu: ' + $adsk.Trim())
    Write-Output ('navisworks|Lisans Sunucusu: ' + $adsk.Trim())
}

# 4) GStarCAD License Server / Key (Registry)
$gcFound = ''
foreach ($gPath in @('HKLM:\SOFTWARE\Gstarsoft', 'HKLM:\SOFTWARE\WOW6432Node\Gstarsoft')) {
    if (Test-Path $gPath) {
        $gKeys = Get-ChildItem $gPath -Recurse | Select-Object -First 60
        foreach ($gk in $gKeys) {
            $gp = Get-ItemProperty $gk.PSPath
            foreach ($propName in @('LicenseServer', 'ServerName', 'SerialNumber', 'LicenseKey', 'SN')) {
                $val = [string]$gp.$propName
                if ($val -and $val.Trim().Length -ge 4) { $gcFound = $val.Trim(); break }
            }
            if ($gcFound) { break }
        }
    }
    if ($gcFound) { break }
}
if ($gcFound) { Write-Output ('gstarcad|Lisans: ' + $gcFound) }

# 5) WinRAR License File (rarreg.key)
foreach ($wrPath in @('C:\Program Files\WinRAR\rarreg.key', 'C:\Program Files (x86)\WinRAR\rarreg.key')) {
    if (Test-Path $wrPath) { Write-Output 'winrar|Lisanslı (rarreg.key)'; break }
}
";
            var raw = RunPowerShellScript(psLic, 8000);
            foreach (var line in raw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                var idx = line.IndexOf('|');
                if (idx <= 0) continue;
                var key = line[..idx].Trim();
                var val = line[(idx + 1)..].Trim();
                if (!string.IsNullOrWhiteSpace(key) && !string.IsNullOrWhiteSpace(val))
                    map[key] = val;
            }
        }
        catch { }
        return map;
    }

    private static string MatchDetectedAppLicense(string softwareName, Dictionary<string, string> detected)
    {
        if (detected.Count == 0 || string.IsNullOrWhiteSpace(softwareName)) return string.Empty;
        var lower = softwareName.ToLowerInvariant();
        if (lower.Contains("solidworks") && detected.TryGetValue("solidworks", out var sw)) return sw;
        if ((lower.Contains("creo") || lower.Contains("ptc ")) && detected.TryGetValue("creo", out var cr)) return cr;
        if (lower.Contains("autocad") && detected.TryGetValue("autocad", out var ac)) return ac;
        if (lower.Contains("navisworks") && detected.TryGetValue("navisworks", out var nw)) return nw;
        if (lower.Contains("gstarcad") && detected.TryGetValue("gstarcad", out var gc)) return gc;
        if (lower.Contains("winrar") && detected.TryGetValue("winrar", out var wr)) return wr;
        return string.Empty;
    }

    private static string GetPrimaryMacAddress()
    {
        try
        {
            var nic = NetworkInterface.GetAllNetworkInterfaces()
                .FirstOrDefault(n => n.OperationalStatus == OperationalStatus.Up &&
                                     n.NetworkInterfaceType != NetworkInterfaceType.Loopback);
            if (nic is not null)
                return BitConverter.ToString(nic.GetPhysicalAddress().GetAddressBytes());
        }
        catch
        {
            // Fallback
        }
        return "00-00-00-00-00-00";
    }

    /// <summary>
    /// Detects the real logged-in desktop user (FullName), Outlook email address,
    /// mail protocol (POP3 / IMAP / Exchange / M365), and Office/Windows Microsoft account
    /// by reading the logged-in user's loaded HKEY_USERS\<SID> hive (works even as LocalSystem service).
    /// </summary>
    private static (string FullName, string Email, string AccountType, string MicrosoftAccount) DetectLoggedInUserAndMailProfile()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var consoleUser = RunShellCommand("/usr/bin/stat", "-f%Su /dev/console").Trim();
                var realName = Environment.UserName;
                var macEmail = string.Empty;
                var macAccType = string.Empty;
                var macMsAcct = string.Empty;

                var candidateUsers = new List<string>();
                if (!string.IsNullOrWhiteSpace(consoleUser) && !consoleUser.Equals("root", StringComparison.OrdinalIgnoreCase))
                {
                    var macFullName = RunShellCommand("/usr/bin/id", $"-F {consoleUser}").Trim();
                    realName = string.IsNullOrWhiteSpace(macFullName) ? consoleUser : macFullName;
                    candidateUsers.Add(consoleUser);
                }
                if (Directory.Exists("/Users"))
                {
                    foreach (var uDir in Directory.GetDirectories("/Users"))
                    {
                        var uName = Path.GetFileName(uDir);
                        if (!string.IsNullOrWhiteSpace(uName) && !uName.Equals("Shared", StringComparison.OrdinalIgnoreCase) && !uName.StartsWith(".") && !candidateUsers.Contains(uName))
                            candidateUsers.Add(uName);
                    }
                }

                foreach (var uName in candidateUsers)
                {
                    var profilesRoot = $"/Users/{uName}/Library/Group Containers/UBF8T346G9.Office/Outlook/Outlook 15 Profiles";
                    if (!Directory.Exists(profilesRoot)) continue;

                    foreach (var profDir in Directory.GetDirectories(profilesRoot))
                    {
                        var dbPath = Path.Combine(profDir, "Data", "Outlook.sqlite");
                        if (!File.Exists(dbPath)) continue;

                        // Use immutable=1 URI + ArgumentList so WAL locks while Outlook is open NEVER block reads
                        var dbUri = $"file://{Uri.EscapeDataString(dbPath).Replace("%2F", "/")}?mode=ro&immutable=1";
                        var mailOut = RunProcessArgs("/usr/bin/sqlite3",
                            dbUri,
                            "SELECT Account_EmailAddress, Account_ServerType FROM AccountsMail WHERE Account_EmailAddress LIKE '%@%' LIMIT 1;").Trim();

                        if (!string.IsNullOrWhiteSpace(mailOut) && mailOut.Contains('|'))
                        {
                            var mp = mailOut.Split('|');
                            macEmail = mp[0].Trim();
                            if (mp.Length > 1 && uint.TryParse(mp[1].Trim(), out var fourCc))
                            {
                                var tag = new string(new[]
                                {
                                    (char)((fourCc >> 24) & 0xFF),
                                    (char)((fourCc >> 16) & 0xFF),
                                    (char)((fourCc >> 8) & 0xFF),
                                    (char)(fourCc & 0xFF)
                                }).Trim();
                                if (tag.Contains("IMAP", StringComparison.OrdinalIgnoreCase)) macAccType = "IMAP";
                                else if (tag.Contains("POP", StringComparison.OrdinalIgnoreCase)) macAccType = "POP3";
                                else if (!string.IsNullOrWhiteSpace(tag)) macAccType = tag;
                            }
                        }

                        var exOut = RunProcessArgs("/usr/bin/sqlite3",
                            dbUri,
                            "SELECT Account_EmailAddress FROM AccountsExchange WHERE Account_EmailAddress LIKE '%@%' LIMIT 1;").Trim();
                        if (!string.IsNullOrWhiteSpace(exOut))
                        {
                            if (string.IsNullOrWhiteSpace(macEmail))
                            {
                                macEmail = exOut;
                                macAccType = "Exchange / M365";
                            }
                            if (string.IsNullOrWhiteSpace(macMsAcct))
                                macMsAcct = exOut;
                        }

                        if (!string.IsNullOrWhiteSpace(macEmail)) break;
                    }
                    if (!string.IsNullOrWhiteSpace(macEmail)) break;
                }
                return (realName, macEmail, macAccType, macMsAcct);
            }

            if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
                return (Environment.UserName, string.Empty, string.Empty, string.Empty);

            const string psDetect = @"
$ErrorActionPreference = 'SilentlyContinue'
$rawUser = (Get-CimInstance Win32_ComputerSystem).UserName
if (-not $rawUser) { $rawUser = (Get-Process explorer -IncludeUserName | Select-Object -First 1).UserName }
$shortUser = if ($rawUser -and $rawUser.Contains('\')) { $rawUser.Split('\')[-1] } else { $rawUser }
$fullName = ''
$primarySid = ''
if ($shortUser) {
  $ua = Get-CimInstance Win32_UserAccount -Filter ""Name='$shortUser'"" | Select-Object -First 1
  if ($ua) {
    if ($ua.FullName) { $fullName = $ua.FullName.Trim() }
    $primarySid = $ua.SID
  }
  if (-not $primarySid -and $rawUser) {
    try { $primarySid = (New-Object System.Security.Principal.NTAccount($rawUser)).Translate([System.Security.Principal.SecurityIdentifier]).Value } catch {}
  }
}

$sids = New-Object System.Collections.Generic.List[string]
if ($primarySid -and (Test-Path ('Registry::HKEY_USERS\' + $primarySid))) { $sids.Add($primarySid) }
foreach ($k in (Get-ChildItem 'Registry::HKEY_USERS')) {
  $n = $k.PSChildName
  if ($n -match '^S-1-5-21-[0-9-]+$' -and -not $n.EndsWith('_Classes') -and -not $sids.Contains($n)) {
    $sids.Add($n)
  }
}

$email = ''
$accType = ''
$msAcct = ''
$emailRx = '[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}'

function Read-RegStr($v) {
  if ($null -eq $v) { return '' }
  if ($v -is [byte[]]) {
    if ($v.Length -ge 2 -and $v[1] -eq 0) {
      return ([System.Text.Encoding]::Unicode.GetString($v) -replace ""`0"", '').Trim()
    }
    return ([System.Text.Encoding]::UTF8.GetString($v) -replace ""`0"", '').Trim()
  }
  return ([string]$v).Trim()
}

foreach ($sid in $sids) {
  $h = 'Registry::HKEY_USERS\' + $sid

  # 1) Classic Outlook Profiles (Office 16.0 / 15.0 / 14.0 + Windows Messaging Subsystem)
  $profRoots = @(
    ($h + '\Software\Microsoft\Office\16.0\Outlook\Profiles'),
    ($h + '\Software\Microsoft\Office\15.0\Outlook\Profiles'),
    ($h + '\Software\Microsoft\Office\14.0\Outlook\Profiles'),
    ($h + '\Software\Microsoft\Windows NT\CurrentVersion\Windows Messaging Subsystem\Profiles')
  )
  foreach ($profRoot in $profRoots) {
    if (-not (Test-Path $profRoot)) { continue }
    $acctKeys = Get-ChildItem $profRoot -Recurse | Where-Object { $_.Name -like '*9375CFF0413111d3B88A00104B2A6676*' }
    foreach ($ak in $acctKeys) {
      $p = Get-ItemProperty $ak.PSPath
      $cands = @(
        (Read-RegStr $p.Email),
        (Read-RegStr $p.'Account Name'),
        (Read-RegStr $p.'IMAP User'),
        (Read-RegStr $p.'POP3 User'),
        (Read-RegStr $p.'Display Name')
      )
      $foundEm = ''
      foreach ($c in $cands) {
        if ($c -match ('^' + $emailRx + '$')) { $foundEm = $c; break }
      }
      if (-not $foundEm) {
        foreach ($c in $cands) {
          if ($c -match $emailRx) { $foundEm = $Matches[0]; break }
        }
      }
      if ($foundEm) {
        $detectedType = ''
        if ($p.'POP3 Server') { $detectedType = 'POP3' }
        elseif ($p.'IMAP Server') { $detectedType = 'IMAP' }
        elseif ((Read-RegStr $p.'Service Name') -match 'MSEMS|EXCH' -or $p.'Mini UID' -or $p.'MAPI Provider' -or $p.'Identity Eid') { $detectedType = 'Exchange / M365' }

        if (-not $email) {
          $email = $foundEm
          if ($detectedType) { $accType = $detectedType }
        } elseif (-not $accType -and $detectedType) {
          $accType = $detectedType
        }
      }
    }
  }

  # 2) Microsoft / Office Identity & OneAuth Accounts
  foreach ($ver in @('16.0', '15.0')) {
    $idRoot = $h + '\Software\Microsoft\Office\' + $ver + '\Common\Identity\Identities'
    if (Test-Path $idRoot) {
      foreach ($ik in (Get-ChildItem $idRoot)) {
        $ip = Get-ItemProperty $ik.PSPath
        $me = Read-RegStr $ip.EmailAddress
        if (-not $msAcct -and $me -match ('^' + $emailRx + '$')) { $msAcct = $me }
        if (-not $fullName) { $fn = Read-RegStr $ip.FriendlyName; if ($fn) { $fullName = $fn } }
      }
    }
  }
  if (-not $msAcct) {
    $oneAuth = $h + '\Software\Microsoft\OneAuth\Accounts'
    if (Test-Path $oneAuth) {
      foreach ($ok in (Get-ChildItem $oneAuth)) {
        $op = Get-ItemProperty $ok.PSPath
        foreach ($prop in @('UserEmail', 'Email', 'AccountEmail', 'Username', 'UPN')) {
          $v = Read-RegStr $op.$prop
          if ($v -match ('^' + $emailRx + '$')) { $msAcct = $v; break }
        }
        if ($msAcct) { break }
      }
    }
  }
  if (-not $msAcct) {
    $crl = $h + '\Software\Microsoft\IdentityCRL\UserExtendedProperties'
    if (Test-Path $crl) {
      $firstCrl = Get-ChildItem $crl | Select-Object -First 1 -ExpandProperty PSChildName
      if ($firstCrl -match ('^' + $emailRx + '$')) { $msAcct = $firstCrl }
    }
  }
  if (-not $msAcct) {
    $idStore = 'HKLM:\SOFTWARE\Microsoft\IdentityStore\Cache\' + $sid + '\IdentityCache\' + $sid
    if (Test-Path $idStore) {
      $isp = Get-ItemProperty $idStore
      $un = Read-RegStr $isp.UserName
      if ($un -match ('^' + $emailRx + '$')) { $msAcct = $un }
      if (-not $fullName) { $dn = Read-RegStr $isp.DisplayName; if ($dn) { $fullName = $dn } }
    }
  }

  # 3) Profile folder checks: Classic Outlook .ost fallback + New Outlook (Olk)
  $profImg = (Get-ItemProperty ('HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList\' + $sid)).ProfileImagePath
  if ($profImg -and (Test-Path $profImg)) {
    if (-not $email) {
      $ostDir = Join-Path $profImg 'AppData\Local\Microsoft\Outlook'
      if (Test-Path $ostDir) {
        $ost = Get-ChildItem $ostDir -Filter '*.ost' | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if ($ost -and $ost.BaseName -match $emailRx) {
          $email = $Matches[0]
          if (-not $accType) {
            $accType = if ($ost.BaseName -match 'IMAP') { 'IMAP' } else { 'Exchange / M365' }
          }
        }
      }
    }

    # New Outlook for Windows (olk.exe / Microsoft Store)
    if (-not $email) {
      $olkDir = Join-Path $profImg 'AppData\Local\Microsoft\Olk'
      if (Test-Path $olkDir) {
        $olkFiles = Get-ChildItem $olkDir -File -Filter '*.json' | Select-Object -First 8
        foreach ($of in $olkFiles) {
          $txt = Get-Content $of.FullName -Raw
          if ($txt -match $emailRx) {
            $cand = $Matches[0]
            if ($cand -notmatch 'microsoft\.com$|outlook\.com\.invalid$|example\.com$') {
              $email = $cand
              if (-not $accType) {
                $accType = if ($txt -match 'imap') { 'IMAP' } elseif ($txt -match 'pop3') { 'POP3' } else { 'Exchange / M365' }
              }
              break
            }
          }
        }
        if (-not $email -and $msAcct) {
          $email = $msAcct
          if (-not $accType) { $accType = 'Exchange / M365' }
        }
      }
    }
  }

  if ($email -and $msAcct) { break }
}

if (-not $fullName -and $shortUser) { $fullName = $shortUser }
Write-Output ($fullName + '|' + $email + '|' + $accType + '|' + $msAcct)
";

            var raw = RunPowerShellScript(psDetect, 12000).Trim();
            var lastLine = raw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).LastOrDefault() ?? string.Empty;
            var parts = lastLine.Split('|');
            var fn = parts.Length > 0 ? parts[0].Trim() : string.Empty;
            var em = parts.Length > 1 ? parts[1].Trim() : string.Empty;
            var at = parts.Length > 2 ? parts[2].Trim() : string.Empty;
            var ms = parts.Length > 3 ? parts[3].Trim() : string.Empty;
            return (fn, em, at, ms);
        }
        catch
        {
            return (Environment.UserName, string.Empty, string.Empty, string.Empty);
        }
    }

    private static string GetOsProductKey()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            const string psKey = @"
$k = (Get-CimInstance -ClassName SoftwareLicensingService -ErrorAction SilentlyContinue).OA3xOriginalProductKey
if (-not $k) {
    $k = (Get-WmiObject -Query 'SELECT OA3xOriginalProductKey FROM SoftwareLicensingService' -ErrorAction SilentlyContinue).OA3xOriginalProductKey
}
if (-not $k) {
    $k = (Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\SoftwareProtectionPlatform' -Name BackupProductKeyDefault -ErrorAction SilentlyContinue).BackupProductKeyDefault
}
if (-not $k) {
    try {
        $id = (Get-ItemProperty -Path 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion' -Name DigitalProductId -ErrorAction SilentlyContinue).DigitalProductId
        if ($id -and $id.Length -ge 67) {
            $chars = 'BCDFGHJKMPQRTVWXY2346789'
            $buf = [byte[]]$id[52..66]
            $isWin8 = [int]($buf[14] / 6) -band 1
            $buf[14] = ($buf[14] -band 0xF7) -bor (($isWin8 -band 2) * 4)
            $keyOut = ''
            $last = 0
            for ($i = 24; $i -ge 0; $i--) {
                $cur = 0
                for ($j = 14; $j -ge 0; $j--) {
                    $cur = $cur * 256
                    $cur = $buf[$j] + $cur
                    $buf[$j] = [math]::Floor($cur / 24)
                    $cur = $cur % 24
                }
                $keyOut = $chars[$cur] + $keyOut
                $last = $cur
            }
            if ($isWin8 -eq 1) {
                $keyOut = $keyOut.Substring(1, $last) + 'N' + $keyOut.Substring($last + 1)
            }
            if ($keyOut.Length -eq 25 -and $keyOut -notmatch '^B+$') {
                $k = ($keyOut.Substring(0,5), $keyOut.Substring(5,5), $keyOut.Substring(10,5), $keyOut.Substring(15,5), $keyOut.Substring(20,5)) -join '-'
            }
        }
    } catch {}
}
if ($k) { Write-Output $k.Trim() }
";
            var key = RunPowerShellScript(psKey, 12000).Trim();
            return string.IsNullOrWhiteSpace(key) ? "Tespit Edilemedi" : key;
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            return "Ürün anahtarı yok (macOS)";

        if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            return "Ürün anahtarı yok (Linux)";

        return "-";
    }

    private static string GetOsLicenseStatus()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX)) return "Lisanslı (macOS)";
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux)) return "Açık Kaynak (Linux)";
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return "-";
        try
        {
            const string psWin = @"
$prods = Get-CimInstance -ClassName SoftwareLicensingProduct -ErrorAction SilentlyContinue | Where-Object {
    ($_.ApplicationID -eq '55c92734-d682-4d71-98e3-d6ec3f16059f' -or ($_.Name -like 'Windows*' -and $_.Name -notlike '*Office*')) -and
    ($_.LicenseStatus -eq 1 -or ($_.PartialProductKey -and $_.PartialProductKey.Trim().Length -gt 0))
}
if ($prods) {
    $best = $prods | Sort-Object @{Expression={$_.LicenseStatus -eq 1};Descending=$true}, @{Expression={[bool]$_.PartialProductKey};Descending=$true} | Select-Object -First 1
    $st = switch ([int]$best.LicenseStatus) {
        1 {'Lisanslı'}
        2 {'Deneme (OOB Grace)'}
        3 {'Deneme (OOT Grace)'}
        4 {'Geçersiz/Grace'}
        5 {'Bildirim (Lisanssız)'}
        6 {'Uzatılmış Deneme'}
        default {'Lisanssız'}
    }
    $pk = if ($best.PartialProductKey) { ' | Key: ...-' + $best.PartialProductKey.Trim() } else { '' }
    Write-Output ($st + $pk)
    exit 0
}
$xpr = (cscript //Nologo ""$env:SystemRoot\System32\slmgr.vbs"" /xpr 2>$null | Out-String)
if ($xpr -match 'permanently activated|kalıcı olarak etkinleştirildi|will expire|sona erecek') {
    Write-Output 'Lisanslı'
} else {
    Write-Output 'Lisanssız'
}
";

            var raw = RunPowerShellScript(psWin, 15000).Trim();
            return string.IsNullOrWhiteSpace(raw) ? "Tespit Edilemedi" : raw;
        }
        catch
        {
            return "Tespit Edilemedi";
        }
    }

    private static string GetOfficeLicenseInfo()
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return "-";
        try
        {
            // Microsoft Office standard ApplicationID in Windows SoftwareLicensingProduct
            const string psOffice =
                "$prods = Get-CimInstance -ClassName SoftwareLicensingProduct -Filter \"ApplicationID='0ff1ce15-a989-479d-af46-f275c6370663' AND PartialProductKey IS NOT NULL\" -ErrorAction SilentlyContinue;" +
                "if (-not $prods) { exit 0 };" +
                "$best = $prods | Sort-Object @{Expression={$_.LicenseStatus -eq 1};Descending=$true} | Select-Object -First 1;" +
                "$st = switch ([int]$best.LicenseStatus) { 1 {'Lisansli'} 2 {'Deneme (OOB Grace)'} 3 {'Deneme (OOT Grace)'} 4 {'Gecersiz/Grace'} 5 {'Bildirim (Lisanssiz)'} 6 {'Uzatilmis Deneme'} default {'Lisanssiz'} };" +
                "$nm = ($best.Name -replace '^Office\\s+\\d+,\\s*', '').Trim();" +
                "Write-Output ($nm + ' | ' + $st + ' | Key: ...-' + $best.PartialProductKey)";

            var raw = RunPowerShellScript(psOffice).Trim();
            return string.IsNullOrWhiteSpace(raw) ? "-" : raw;
        }
        catch
        {
            return "-";
        }
    }

    private static (string OsName, string OsVersion) GetOsNameAndVersion()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                const string psOs =
                    "$os = Get-CimInstance Win32_OperatingSystem -ErrorAction SilentlyContinue;" +
                    "$reg = Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion' -ErrorAction SilentlyContinue;" +
                    "$cap = if ($os -and $os.Caption) { $os.Caption.Trim() } elseif ($reg -and $reg.ProductName) { $reg.ProductName.Trim() } else { 'Windows' };" +
                    "$cap = $cap -replace '^Microsoft\\s+', '';" +
                    "$bld = if ($os -and $os.BuildNumber) { [int]$os.BuildNumber } elseif ($reg -and $reg.CurrentBuildNumber) { [int]$reg.CurrentBuildNumber } else { 0 };" +
                    "if ($bld -ge 22000 -and $cap -match 'Windows 10') { $cap = $cap -replace 'Windows 10', 'Windows 11' };" +
                    "$dv = if ($reg -and $reg.DisplayVersion) { $reg.DisplayVersion.Trim() } else { '' };" +
                    "Write-Output ($cap + '|' + $dv + '|' + $bld)";

                var raw = RunShellCommand("powershell", $"-NoProfile -NonInteractive -Command \"{psOs}\"").Trim();
                var parts = raw.Split('|');
                var caption = parts.Length > 0 && !string.IsNullOrWhiteSpace(parts[0]) ? parts[0].Trim() : string.Empty;
                var displayVer = parts.Length > 1 ? parts[1].Trim() : string.Empty;
                var buildStr = parts.Length > 2 ? parts[2].Trim() : string.Empty;

                if (string.IsNullOrWhiteSpace(caption))
                {
                    var build = Environment.OSVersion.Version.Build;
                    caption = build >= 22000 ? "Windows 11" : "Windows 10";
                    buildStr = build.ToString();
                }

                var versionLabel = !string.IsNullOrWhiteSpace(displayVer) && !string.IsNullOrWhiteSpace(buildStr)
                    ? $"{displayVer} (Build {buildStr})"
                    : (!string.IsNullOrWhiteSpace(buildStr) ? $"Build {buildStr}" : RuntimeInformation.OSDescription);

                return (caption, versionLabel);
            }

            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var prodVer = RunShellCommand("sw_vers", "-productVersion").Trim();
                var buildVer = RunShellCommand("sw_vers", "-buildVersion").Trim();
                if (!string.IsNullOrWhiteSpace(prodVer))
                {
                    var majorStr = prodVer.Split('.').FirstOrDefault() ?? "";
                    var codename = majorStr switch
                    {
                        "26" => "Tahoe",
                        "15" => "Sequoia",
                        "14" => "Sonoma",
                        "13" => "Ventura",
                        "12" => "Monterey",
                        "11" => "Big Sur",
                        "10" => "Catalina",
                        _ => ""
                    };
                    var name = string.IsNullOrWhiteSpace(codename)
                        ? $"macOS {prodVer}"
                        : $"macOS {prodVer} ({codename})";
                    var ver = string.IsNullOrWhiteSpace(buildVer)
                        ? prodVer
                        : $"{prodVer} (Build {buildVer})";
                    return (name, ver);
                }
                return ("macOS", RuntimeInformation.OSDescription);
            }

            if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                if (File.Exists("/etc/os-release"))
                {
                    var pretty = File.ReadLines("/etc/os-release")
                        .FirstOrDefault(l => l.StartsWith("PRETTY_NAME=", StringComparison.OrdinalIgnoreCase));
                    if (!string.IsNullOrWhiteSpace(pretty))
                    {
                        var val = pretty.Split('=', 2)[1].Trim().Trim('"');
                        if (!string.IsNullOrWhiteSpace(val))
                            return (val, RuntimeInformation.OSDescription);
                    }
                }
                return ("Linux", RuntimeInformation.OSDescription);
            }
        }
        catch { }

        return (RuntimeInformation.IsOSPlatform(OSPlatform.Windows) ? "Windows"
            : RuntimeInformation.IsOSPlatform(OSPlatform.OSX) ? "macOS"
            : RuntimeInformation.IsOSPlatform(OSPlatform.Linux) ? "Linux"
            : "Unknown OS", RuntimeInformation.OSDescription);
    }

    private static string GetManufacturer()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX)) return "Apple Inc.";
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var v = RunShellCommand("powershell", "-NoProfile -Command \"(Get-CimInstance Win32_ComputerSystem).Manufacturer\"").Trim();
            if (!string.IsNullOrWhiteSpace(v)) return v;
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux) && File.Exists("/sys/class/dmi/id/sys_vendor"))
        {
            return File.ReadAllText("/sys/class/dmi/id/sys_vendor").Trim();
        }
        return "Bilinmiyor";
    }

    private static string GetHardwareModel()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var m = RunShellCommand("sysctl", "-n hw.model").Trim();
            if (!string.IsNullOrWhiteSpace(m)) return m;
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var m = RunShellCommand("powershell", "-NoProfile -Command \"(Get-CimInstance Win32_ComputerSystem).Model\"").Trim();
            if (!string.IsNullOrWhiteSpace(m)) return m;
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux) && File.Exists("/sys/class/dmi/id/product_name"))
        {
            return File.ReadAllText("/sys/class/dmi/id/product_name").Trim();
        }
        return "Bilinmiyor";
    }

    private static string GetSerialNumber()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var raw = RunShellCommand("ioreg", "-rd1 -c IOPlatformExpertDevice");
            var line = raw.Split('\n').FirstOrDefault(l => l.Contains("IOPlatformSerialNumber"));
            if (line is not null)
            {
                var parts = line.Split('"');
                if (parts.Length >= 4) return parts[3].Trim();
            }
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            const string psSerial =
                "$bad = @('','0','none','default string','to be filled by o.e.m.','system serial number','not applicable','chassis serial number');" +
                "$cands = @(" +
                "  (Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue).SerialNumber," +
                "  (Get-CimInstance Win32_ComputerSystemProduct -ErrorAction SilentlyContinue).IdentifyingNumber," +
                "  (Get-CimInstance Win32_BaseBoard -ErrorAction SilentlyContinue).SerialNumber," +
                "  (Get-CimInstance Win32_ComputerSystemProduct -ErrorAction SilentlyContinue).UUID" +
                ");" +
                "foreach ($v in $cands) { if ($v) { $t = $v.ToString().Trim(); if ($t.Length -ge 4 -and -not ($bad -contains $t.ToLowerInvariant()) -and -not ($t -match '^[0\\-]+$')) { Write-Output $t; break } } }";
            var s = RunShellCommand("powershell", $"-NoProfile -NonInteractive -Command \"{psSerial}\"").Trim();
            if (!string.IsNullOrWhiteSpace(s)) return s;
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux) && File.Exists("/sys/class/dmi/id/product_serial"))
        {
            return File.ReadAllText("/sys/class/dmi/id/product_serial").Trim();
        }
        return "-";
    }

    private static string GetBiosVersion()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var b = RunShellCommand("sysctl", "-n kern.osversion").Trim();
            return string.IsNullOrWhiteSpace(b) ? "Apple EFI" : $"EFI / Build {b}";
        }
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var b = RunShellCommand("powershell", "-NoProfile -Command \"(Get-CimInstance Win32_BIOS).SMBIOSBIOSVersion\"").Trim();
            if (!string.IsNullOrWhiteSpace(b)) return b;
        }
        return "-";
    }

    private static string GetGpuModel()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var raw = RunShellCommand("system_profiler", "SPDisplaysDataType");
            var line = raw.Split('\n').FirstOrDefault(l => l.Contains("Chipset Model:"));
            if (line is not null && line.Contains(':')) return line.Split(':')[1].Trim();
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var g = RunShellCommand("powershell", "-NoProfile -Command \"(Get-CimInstance Win32_VideoController | Select-Object -First 1).Name\"").Trim();
            if (!string.IsNullOrWhiteSpace(g)) return g;
        }
        return "Bilinmiyor";
    }

    private static string DetectChassisType(string osName)
    {
        try
        {
            if (osName.Contains("Server", StringComparison.OrdinalIgnoreCase))
                return "Sunucu";

            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var model = GetHardwareModel();
                return model.Contains("Book", StringComparison.OrdinalIgnoreCase) ? "Laptop" : "Masaüstü";
            }

            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = RunShellCommand("powershell",
                    "-NoProfile -NonInteractive -Command \"$c = (Get-CimInstance Win32_SystemEnclosure -ErrorAction SilentlyContinue).ChassisTypes; if ($c) { ($c -join ',') } else { if (Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue) { '9' } else { '3' } }\"").Trim();

                var codes = raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                var laptopCodes = new HashSet<string> { "8", "9", "10", "11", "12", "14", "18", "21", "30", "31", "32" };
                var serverCodes = new HashSet<string> { "17", "23", "28", "29" };
                if (codes.Any(serverCodes.Contains)) return "Sunucu";
                if (codes.Any(laptopCodes.Contains)) return "Laptop";
                return "Masaüstü";
            }

            if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux) && File.Exists("/sys/class/dmi/id/chassis_type"))
            {
                var code = File.ReadAllText("/sys/class/dmi/id/chassis_type").Trim();
                if (code is "8" or "9" or "10" or "11" or "14" or "30" or "31" or "32") return "Laptop";
                if (code is "17" or "23") return "Sunucu";
                return "Masaüstü";
            }
        }
        catch { }
        return "Masaüstü";
    }

    private static string GetVirtualizationType()
    {
        var model = GetHardwareModel();
        if (model.Contains("VMware", StringComparison.OrdinalIgnoreCase)) return "Sanal (VMware)";
        if (model.Contains("VirtualBox", StringComparison.OrdinalIgnoreCase)) return "Sanal (VirtualBox)";
        if (model.Contains("Virtual", StringComparison.OrdinalIgnoreCase)) return "Sanal Makine";
        return "Fiziksel";
    }

    private static string GetCpuModel()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var wmiName = RunShellCommand("powershell",
                "-NoProfile -NonInteractive -Command \"$n = (Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1).Name; if (-not $n) { $n = (Get-ItemProperty 'HKLM:\\HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0' -Name ProcessorNameString -ErrorAction SilentlyContinue).ProcessorNameString }; $n\"").Trim();
            if (!string.IsNullOrWhiteSpace(wmiName)) return wmiName;
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var brand = RunShellCommand("sysctl", "-n machdep.cpu.brand_string").Trim();
            if (!string.IsNullOrWhiteSpace(brand)) return brand;
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux) && File.Exists("/proc/cpuinfo"))
        {
            var modelLine = File.ReadLines("/proc/cpuinfo")
                .FirstOrDefault(l => l.StartsWith("model name", StringComparison.OrdinalIgnoreCase));
            if (modelLine is not null && modelLine.Contains(':'))
                return modelLine.Split(':')[1].Trim();
        }

        return Environment.GetEnvironmentVariable("PROCESSOR_IDENTIFIER")
               ?? $"{RuntimeInformation.ProcessArchitecture} CPU ({Environment.ProcessorCount} cores)";
    }

    private static long GetTotalRamMb()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = RunShellCommand("powershell",
                    "-NoProfile -NonInteractive -Command \"(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | Measure-Object -Property Capacity -Sum).Sum\"").Trim();
                if (long.TryParse(raw, out var physBytes) && physBytes > 0)
                    return physBytes / (1024 * 1024);
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            {
                var raw = RunShellCommand("sysctl", "-n hw.memsize").Trim();
                if (long.TryParse(raw, out var bytes) && bytes > 0)
                    return bytes / (1024 * 1024);
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux) && File.Exists("/proc/meminfo"))
            {
                var line = File.ReadLines("/proc/meminfo").FirstOrDefault(l => l.StartsWith("MemTotal:"));
                if (line is not null)
                {
                    var kbText = line.Split(' ', StringSplitOptions.RemoveEmptyEntries).ElementAtOrDefault(1);
                    if (long.TryParse(kbText, out var kb)) return kb / 1024;
                }
            }

            return GC.GetGCMemoryInfo().TotalAvailableMemoryBytes / (1024 * 1024);
        }
        catch
        {
            return 0;
        }
    }

    private static string GetRamType()
    {
        if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return string.Empty;
        try
        {
            var raw = RunShellCommand("powershell",
                "-NoProfile -NonInteractive -Command \"(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | Select-Object -First 1).SMBIOSMemoryType\"").Trim();
            return raw switch
            {
                "20" => "DDR",
                "21" => "DDR2",
                "24" => "DDR3",
                "26" => "DDR4",
                "27" => "LPDDR",
                "28" => "LPDDR2",
                "29" => "LPDDR3",
                "30" => "LPDDR4",
                "34" => "DDR5",
                "35" => "LPDDR5",
                _ => string.Empty
            };
        }
        catch
        {
            return string.Empty;
        }
    }

    private static long GetUsedRamMb(long totalRamMb)
    {
        if (totalRamMb <= 0) return 0;
        try
        {
            var procMemMb = Process.GetCurrentProcess().WorkingSet64 / (1024 * 1024);
            var gcInfo = GC.GetGCMemoryInfo();
            var loadMb = gcInfo.MemoryLoadBytes / (1024 * 1024);
            return Math.Clamp(Math.Max(loadMb, procMemMb), 0, totalRamMb);
        }
        catch
        {
            return 0;
        }
    }

    private static double GetCpuUsagePercent()
    {
        try
        {
            var startTime = DateTime.UtcNow;
            var startCpu = Process.GetCurrentProcess().TotalProcessorTime;
            Thread.Sleep(100);
            var endTime = DateTime.UtcNow;
            var endCpu = Process.GetCurrentProcess().TotalProcessorTime;

            var cpuUsedMs = (endCpu - startCpu).TotalMilliseconds;
            var totalMsPassed = (endTime - startTime).TotalMilliseconds;
            var pct = cpuUsedMs / (Environment.ProcessorCount * totalMsPassed) * 100.0;
            return Math.Round(Math.Clamp(pct, 0.1, 100.0), 1);
        }
        catch
        {
            return 0;
        }
    }

    private static string DetectAntivirusStatus()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            if (Directory.Exists("/Applications/Bitdefender")) return "Bitdefender";
            if (Directory.Exists("/Applications/CrowdStrike")) return "CrowdStrike";
            if (Directory.Exists("/Library/Apple/System/Library/CoreServices/XProtect.bundle")) return "macOS XProtect";
            return "Tespit Edilemedi";
        }
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var raw = RunShellCommand("powershell",
                "-NoProfile -NonInteractive -Command \"$avs = Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | ForEach-Object { $_.displayName.Trim() } | Where-Object { $_ } | Select-Object -Unique; if ($avs) { $avs -join ' + ' }\"").Trim();
            return string.IsNullOrWhiteSpace(raw) ? "Windows Defender" : raw;
        }
        return "Tespit Edilemedi";
    }

    private static string DetectFirewallStatus()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
        {
            var raw = RunShellCommand("/usr/libexec/ApplicationFirewall/socketfilterfw", "--getglobalstate").Trim();
            if (raw.Contains("enabled", StringComparison.OrdinalIgnoreCase)) return "Aktif";
            if (raw.Contains("disabled", StringComparison.OrdinalIgnoreCase)) return "Kapalı";
        }
        else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var raw = RunShellCommand("netsh", "advfirewall show allprofiles state");
            if (raw.Contains("ON", StringComparison.OrdinalIgnoreCase)) return "Aktif";
            if (raw.Contains("OFF", StringComparison.OrdinalIgnoreCase)) return "Kapalı";
        }
        return "Bilinmiyor";
    }

    private static string RunProcessArgs(string fileName, params string[] args)
    {
        try
        {
            var psi = new ProcessStartInfo
            {
                FileName = fileName,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            foreach (var a in args) psi.ArgumentList.Add(a);
            using var process = new Process { StartInfo = psi };
            process.Start();
            var output = process.StandardOutput.ReadToEnd();
            process.WaitForExit(8000);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }

    private static string RunPowerShellScript(string script, int timeoutMs = 8000)
    {
        try
        {
            var utf8Script = "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; $OutputEncoding = [System.Text.Encoding]::UTF8;\n" + script;
            var encoded = Convert.ToBase64String(System.Text.Encoding.Unicode.GetBytes(utf8Script));
            using var process = new Process
            {
                StartInfo = new ProcessStartInfo
                {
                    FileName = "powershell",
                    Arguments = $"-NoProfile -NonInteractive -EncodedCommand {encoded}",
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    StandardOutputEncoding = System.Text.Encoding.UTF8,
                    StandardErrorEncoding = System.Text.Encoding.UTF8,
                    UseShellExecute = false,
                    CreateNoWindow = true
                }
            };
            process.Start();
            var output = process.StandardOutput.ReadToEnd();
            process.WaitForExit(timeoutMs);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }

    private static string RunShellCommand(string fileName, string arguments)
    {
        try
        {
            using var process = new Process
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
            process.Start();
            var output = process.StandardOutput.ReadToEnd();
            process.WaitForExit(8000);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }
}
