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

    public SystemInventoryCollector()
    {
        var seed = $"{Environment.MachineName}-{GetPrimaryMacAddress()}";
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(seed));
        _deviceId = Convert.ToHexString(hash)[..16].ToLowerInvariant();

        var numeric = BitConverter.ToUInt32(hash, 0) % 900_000_000 + 100_000_000;
        var raw = numeric.ToString("D9");
        _remoteId = $"{raw[..3]} {raw[3..6]} {raw[6..9]}";
    }

    public string DeviceId => _deviceId;
    public string RemoteId => _remoteId;

    public HardwareInventoryDto CollectInventory(string customerToken)
    {
        var disks = CollectDisks();
        var networks = CollectNetworkInterfaces();
        var software = CollectInstalledSoftware();

        return new HardwareInventoryDto
        {
            DeviceId = _deviceId,
            RemoteId = _remoteId,
            Hostname = Environment.MachineName,
            OsName = GetOsFriendlyName(),
            OsVersion = RuntimeInformation.OSDescription,
            OsProductKey = GetOsProductKey(),
            Architecture = RuntimeInformation.OSArchitecture.ToString(),
            CpuModel = GetCpuModel(),
            CpuCores = Environment.ProcessorCount,
            TotalRamMb = GetTotalRamMb(),
            ActiveUser = Environment.UserName,
            AgentVersion = "1.0.0",
            CustomerToken = customerToken,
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
            AntivirusStatus = DetectAntivirusStatus(),
            FirewallStatus = DetectFirewallStatus(),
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

                result.Add(new DiskInfoDto
                {
                    Name = drive.Name,
                    FileSystem = drive.DriveFormat,
                    TotalGb = Math.Round(drive.TotalSize / 1_073_741_824.0, 1),
                    FreeGb = Math.Round(drive.AvailableFreeSpace / 1_073_741_824.0, 1)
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

                var ip = nic.GetIPProperties().UnicastAddresses
                    .FirstOrDefault(a => a.Address.AddressFamily == AddressFamily.InterNetwork)?
                    .Address.ToString() ?? string.Empty;

                if (string.IsNullOrWhiteSpace(ip))
                    continue;

                list.Add(new NetworkInterfaceDto
                {
                    Name = nic.Name,
                    IpAddress = ip,
                    MacAddress = BitConverter.ToString(nic.GetPhysicalAddress().GetAddressBytes()),
                    Status = nic.OperationalStatus.ToString()
                });
            }
        }
        catch
        {
            // Ignore NIC enumeration errors
        }
        return list;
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
                var programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
                if (Directory.Exists(programFiles))
                {
                    foreach (var dir in Directory.GetDirectories(programFiles).OrderBy(x => x).Take(60))
                    {
                        software.Add(new InstalledSoftwareDto
                        {
                            Name = Path.GetFileName(dir),
                            Version = "Installed",
                            Publisher = "Program Files"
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

    private static string GetOsProductKey()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
        {
            var key = RunShellCommand("powershell",
                "-NoProfile -Command \"(Get-CimInstance -ClassName SoftwareLicensingService -ErrorAction SilentlyContinue).OA3xOriginalProductKey\"").Trim();
            return string.IsNullOrWhiteSpace(key) ? "Tespit Edilemedi" : key;
        }

        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
            return "Ürün anahtarı yok (macOS)";

        if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            return "Ürün anahtarı yok (Linux)";

        return "-";
    }

    private static string GetOsFriendlyName()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows)) return "Windows";
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX)) return "macOS";
        if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux)) return "Linux";
        return "Unknown OS";
    }

    private static string GetCpuModel()
    {
        if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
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
            if (RuntimeInformation.IsOSPlatform(OSPlatform.OSX))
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
            var raw = RunShellCommand("powershell", "-NoProfile -Command \"(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction SilentlyContinue | Select-Object -First 1).displayName\"").Trim();
            return string.IsNullOrWhiteSpace(raw) ? "Tespit Edilemedi" : raw;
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
            process.WaitForExit(2000);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }
}
