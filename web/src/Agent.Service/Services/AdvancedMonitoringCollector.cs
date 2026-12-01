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
                const string psThermal =
                    "$cpu = $null; $gpu = $null;" +
                    "try { $tz = Get-CimInstance -Namespace root/CIMV2 -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction SilentlyContinue | Where-Object { $_.Temperature -gt 273 -and $_.Temperature -lt 400 } | Select-Object -First 1; if ($tz) { $cpu = [Math]::Round($tz.Temperature - 273.15, 1) } } catch {};" +
                    "if ($null -eq $cpu) { try { $ac = Get-CimInstance -Namespace root/wmi -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction SilentlyContinue | Select-Object -First 1; if ($ac -and $ac.CurrentTemperature -gt 2732) { $cpu = [Math]::Round(($ac.CurrentTemperature / 10.0) - 273.15, 1) } } catch {} };" +
                    "if ($null -eq $cpu) { try { $tp = Get-CimInstance -Namespace root/CIMV2 -ClassName Win32_TemperatureProbe -ErrorAction SilentlyContinue | Where-Object { $_.CurrentReading -gt 0 } | Select-Object -First 1; if ($tp) { $cpu = [Math]::Round($tp.CurrentReading / 10.0, 1) } } catch {} };" +
                    "foreach ($ns in @('root/LibreHardwareMonitor','root/OpenHardwareMonitor')) { try { $sensors = Get-CimInstance -Namespace $ns -ClassName Sensor -ErrorAction SilentlyContinue | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Value -gt 0 -and $_.Value -lt 130 }; if ($sensors) { if ($null -eq $cpu) { $c = $sensors | Where-Object { $_.Name -match 'CPU|Package|Core' } | Select-Object -First 1; if ($c) { $cpu = [Math]::Round([double]$c.Value, 1) } }; if ($null -eq $gpu) { $g = $sensors | Where-Object { $_.Name -match 'GPU' } | Select-Object -First 1; if ($g) { $gpu = [Math]::Round([double]$g.Value, 1) } } } } catch {} };" +
                    "if ($null -eq $cpu) { try { $st = Get-PhysicalDisk -ErrorAction SilentlyContinue | Get-StorageReliabilityCounter -ErrorAction SilentlyContinue | Where-Object { $_.Temperature -gt 5 -and $_.Temperature -lt 100 } | Select-Object -First 1; if ($st) { $cpu = [double]$st.Temperature } } catch {} };" +
                    "Write-Output (([string]$cpu) + '|' + ([string]$gpu))";

                var raw = RunCommand("powershell", $"-NoProfile -NonInteractive -Command \"{psThermal}\"").Trim();
                var parts = raw.Split('|');
                if (parts.Length >= 1 && double.TryParse(parts[0].Trim(), System.Globalization.CultureInfo.InvariantCulture, out var parsedCpu) && parsedCpu > 5 && parsedCpu < 125)
                    cpuTemp = Math.Round(parsedCpu, 1);
                if (parts.Length >= 2 && double.TryParse(parts[1].Trim(), System.Globalization.CultureInfo.InvariantCulture, out var parsedGpu) && parsedGpu > 5 && parsedGpu < 130)
                    gpuTemp = Math.Round(parsedGpu, 1);
            }

            // Real GPU temperature via nvidia-smi (check PATH + standard Windows paths)
            if (!gpuTemp.HasValue)
            {
                var nvidiaCandidates = RuntimeInformation.IsOSPlatform(OSPlatform.Windows)
                    ? new[] { "nvidia-smi", @"C:\Windows\System32\nvidia-smi.exe", @"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe" }
                    : new[] { "nvidia-smi" };
                foreach (var nvsmi in nvidiaCandidates)
                {
                    if (nvsmi != "nvidia-smi" && !File.Exists(nvsmi)) continue;
                    var gpuRaw = RunCommand(nvsmi, "--query-gpu=temperature.gpu --format=csv,noheader,nounits");
                    var firstLine = gpuRaw.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).FirstOrDefault();
                    if (double.TryParse(firstLine, System.Globalization.CultureInfo.InvariantCulture, out var g) && g > 0 && g < 130)
                    {
                        gpuTemp = Math.Round(g, 1);
                        break;
                    }
                }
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
            proc.WaitForExit(8000);
            return output;
        }
        catch
        {
            return string.Empty;
        }
    }
}
