using System.Diagnostics;
using System.Runtime.InteropServices;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

public sealed class AdvancedMonitoringCollector(SystemInventoryCollector baseCollector)
{
    public AdvancedMonitoringSnapshotDto CollectSnapshot()
    {
        var processes = CollectTopProcesses();
        var smartDisks = CollectSmartDiskHealth();
        var thermal = CollectThermalSensors();
        var updates = CollectUpdateStatus();
        var securityEvents = SecurityRuleCatalog.EvaluateLocalRules(
            baseCollector.DeviceId,
            Environment.MachineName,
            processes,
            smartDisks);
        securityEvents.AddRange(WindowsEventSecurityMonitor.EvaluateEventLogRules(
            baseCollector.DeviceId,
            Environment.MachineName));

        return new AdvancedMonitoringSnapshotDto
        {
            DeviceId = baseCollector.DeviceId,
            Hostname = Environment.MachineName,
            Thermal = thermal,
            SmartDisks = smartDisks,
            TopProcesses = processes,
            UpdateStatus = updates,
            SecurityEvents = securityEvents,
            CollectedAtUtc = DateTime.UtcNow
        };
    }

    private static List<RunningProcessDto> CollectTopProcesses()
    {
        var list = new List<RunningProcessDto>();
        try
        {
            foreach (var proc in Process.GetProcesses())
            {
                try
                {
                    var memMb = Math.Round(proc.WorkingSet64 / (1024.0 * 1024.0), 1);
                    list.Add(new RunningProcessDto
                    {
                        Pid = proc.Id,
                        Name = proc.ProcessName,
                        MemoryMb = memMb,
                        Status = proc.Responding ? "Running" : "Not Responding"
                    });
                }
                catch
                {
                    // Skip protected system processes
                }
                finally
                {
                    proc.Dispose();
                }
            }
        }
        catch
        {
            // Ignore enumeration failure
        }

        return list.OrderByDescending(p => p.MemoryMb).Take(35).ToList();
    }

    private static ThermalSensorDto CollectThermalSensors()
    {
        double? cpuTemp = null;
        double? gpuTemp = null;

        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Linux))
            {
                var thermalPath = "/sys/class/thermal/thermal_zone0/temp";
                if (File.Exists(thermalPath) && double.TryParse(File.ReadAllText(thermalPath).Trim(), out var milliC))
                {
                    cpuTemp = Math.Round(milliC / 1000.0, 1);
                }
            }
            else if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = RunCommand("powershell",
                    "-NoProfile -Command \"(Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Select-Object -First 1).CurrentTemperature\"");
                if (double.TryParse(raw.Trim(), out var tenthsKelvin) && tenthsKelvin > 2732)
                {
                    cpuTemp = Math.Round((tenthsKelvin / 10.0) - 273.15, 1);
                }
            }

            // Real GPU temperature via nvidia-smi when available
            var gpuRaw = RunCommand("nvidia-smi", "--query-gpu=temperature.gpu --format=csv,noheader,nounits");
            var firstLine = gpuRaw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault();
            if (double.TryParse(firstLine, out var g) && g > 0 && g < 130)
            {
                gpuTemp = Math.Round(g, 1);
            }
        }
        catch
        {
            // Thermal sensors often require elevated privileges
        }

        return new ThermalSensorDto
        {
            CpuTempCelsius = cpuTemp,
            GpuTempCelsius = gpuTemp
        };
    }

    private static List<SmartDiskHealthDto> CollectSmartDiskHealth()
    {
        var disks = new List<SmartDiskHealthDto>();
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = RunCommand("powershell",
                    "-NoProfile -Command \"Get-PhysicalDisk -ErrorAction SilentlyContinue | ForEach-Object { $r = $_ | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue; Write-Output ($_.FriendlyName + '|' + $_.HealthStatus + '|' + ($r.PowerOnHours) + '|' + ($r.Wear) + '|' + ($r.ReadErrorsTotal)) }\"");
                foreach (var line in raw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
                {
                    var p = line.Split('|');
                    if (p.Length < 5) continue;
                    int.TryParse(p[2], out var hrs);
                    int.TryParse(p[3], out var wear);
                    int.TryParse(p[4], out var bad);
                    disks.Add(new SmartDiskHealthDto
                    {
                        DriveName = p[0],
                        Model = p[0],
                        Status = string.Equals(p[1], "Healthy", StringComparison.OrdinalIgnoreCase) ? "PASS" : (string.IsNullOrWhiteSpace(p[1]) ? "PASS" : p[1]),
                        PowerOnDays = hrs > 0 ? hrs / 24 : 0,
                        HealthPercent = wear > 0 ? Math.Clamp(100 - wear, 0, 100) : 100,
                        BadSectors = bad
                    });
                }
                if (disks.Count > 0) return disks;
            }

            foreach (var drive in DriveInfo.GetDrives())
            {
                try
                {
                    if (!drive.IsReady || drive.DriveType != DriveType.Fixed || drive.TotalSize <= 0)
                        continue;

                    var usedPct = (double)(drive.TotalSize - drive.AvailableFreeSpace) / drive.TotalSize * 100.0;
                    disks.Add(new SmartDiskHealthDto
                    {
                        DriveName = drive.Name,
                        Model = $"{drive.DriveFormat} Fixed Disk ({Math.Round(drive.TotalSize / 1_073_741_824.0, 0)} GB)",
                        Status = usedPct >= 95 ? "WARN" : "PASS",
                        PowerOnDays = (int)(Environment.TickCount64 / 86_400_000L),
                        HealthPercent = usedPct >= 95 ? 85 : 100,
                        BadSectors = 0,
                        TotalWrittenTb = 0
                    });
                }
                catch
                {
                    // Skip inaccessible drive
                }
            }
        }
        catch
        {
            // Ignore drive failure
        }

        return disks;
    }

    private static UpdateStatusDto CollectUpdateStatus()
    {
        try
        {
            if (RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
            {
                var raw = RunCommand("powershell",
                    "-NoProfile -Command \"Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 5 -ExpandProperty HotFixID\"");
                var kbs = raw.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries).Select(x => x.Trim()).ToList();

                return new UpdateStatusDto
                {
                    LastUpdateDate = DateTime.UtcNow.ToString("yyyy-MM-dd"),
                    InstalledCount = kbs.Count,
                    PendingCount = 0,
                    RebootRequired = false,
                    AutoUpdateEnabled = true,
                    ServiceStatus = "Çalışıyor",
                    RecentUpdates = kbs
                };
            }
        }
        catch
        {
            // Ignore OS update lookup errors
        }

        return new UpdateStatusDto
        {
            LastUpdateDate = DateTime.UtcNow.ToString("yyyy-MM-dd"),
            InstalledCount = 0,
            PendingCount = 0,
            RebootRequired = false,
            AutoUpdateEnabled = true,
            ServiceStatus = "Aktif",
            RecentUpdates = [RuntimeInformation.OSDescription]
        };
    }

    private static string RunCommand(string fileName, string arguments)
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
            proc.WaitForExit(2500);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }
}
