using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Agent.Service;
using Agent.Service.Services;

var isSilent = args.Any(a => a.Equals("--silent", StringComparison.OrdinalIgnoreCase) || a.Equals("-s", StringComparison.OrdinalIgnoreCase));

if (args.Any(a => a.Equals("--install", StringComparison.OrdinalIgnoreCase)))
{
    var exitCode = RunWindowsServiceInstaller(install: true, silent: isSilent);
    Environment.ExitCode = exitCode;
    return;
}

if (args.Any(a => a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase)))
{
    var exitCode = RunWindowsServiceInstaller(install: false, silent: isSilent);
    Environment.ExitCode = exitCode;
    return;
}

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWindowsService(options =>
{
    options.ServiceName = "BTTakipAgent";
});
builder.Services.AddSingleton<SystemInventoryCollector>();
builder.Services.AddSingleton<AdvancedMonitoringCollector>();
builder.Services.AddHostedService<Worker>();

var host = builder.Build();
host.Run();

static int RunWindowsServiceInstaller(bool install, bool silent)
{
    if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
    {
        Console.WriteLine("Bu komut yalnizca Windows icin gecerlidir.");
        return 1;
    }

    var installLogLines = new List<string>();
    void LogStep(string msg)
    {
        Console.WriteLine(msg);
        installLogLines.Add($"[{DateTime.Now:yyyy-MM-dd HH:mm:ss}] {msg}");
    }
    void FlushInstallLog(string dir)
    {
        try
        {
            var tempLog = Path.Combine(Path.GetTempPath(), "bttakip-install.log");
            File.WriteAllLines(tempLog, installLogLines);
            if (Directory.Exists(dir))
                File.WriteAllLines(Path.Combine(dir, "install.log"), installLogLines);
        }
        catch { }
    }
    void PauseIfInteractive()
    {
        if (silent) return;
        Console.WriteLine("Cikmak icin Enter tusuna basin...");
        try { Console.ReadLine(); } catch { }
    }

    var srcExe = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "Agent.Service.exe");
    var srcDir = Path.GetDirectoryName(srcExe) ?? AppContext.BaseDirectory;

    // Auto-elevate via native Windows ShellExecute (handles spaces, Turkish chars, parentheses cleanly)
    var identity = WindowsIdentity.GetCurrent();
    var principal = new WindowsPrincipal(identity);
    if (!principal.IsInRole(WindowsBuiltInRole.Administrator))
    {
        try
        {
            var argList = (install ? "--install" : "--uninstall") + (silent ? " --silent" : "");
            var elevated = Process.Start(new ProcessStartInfo
            {
                FileName = srcExe,
                Arguments = argList,
                WorkingDirectory = srcDir,
                UseShellExecute = true,
                Verb = "runas"
            });
            if (silent && elevated is not null)
            {
                elevated.WaitForExit(120000);
                return elevated.ExitCode;
            }
            return 0;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[HATA] Yonetici izni alinamadi: {ex.Message}");
            PauseIfInteractive();
            return 1;
        }
    }

    const string serviceName = "BTTakipAgent";
    const string installDir = @"C:\ProgramData\Medicom\BT-Takip-Agent";

    if (!install)
    {
        Console.WriteLine("================================================================");
        Console.WriteLine("  BT Takip — Ajan Kaldirma (Yalnizca SuperAdmin Yetkisi)");
        Console.WriteLine("================================================================");
        Console.Write("SuperAdmin Kaldirma Sifresini girin: ");
        var typedKey = (Console.ReadLine() ?? string.Empty).Trim();
        if (string.IsNullOrWhiteSpace(typedKey))
        {
            Console.WriteLine("[HATA] Kaldirma sifresi bos birakilamaz. Islem iptal edildi.");
            PauseIfInteractive();
            return 1;
        }

        var (verifyUrl, orgToken) = ResolveUninstallConfig(installDir, srcDir);
        Console.WriteLine($"Sifre sunucu uzerinden dogrulaniyor ({verifyUrl})...");
        var (verified, verifyMsg) = VerifyUninstallKeyWithServer(verifyUrl, orgToken, typedKey);
        if (!verified)
        {
            Console.WriteLine($"[RED] {verifyMsg}");
            Console.WriteLine("Ajan yalnizca SuperAdmin tarafindan kaldirilabilir.");
            PauseIfInteractive();
            return 1;
        }

        Console.WriteLine("SuperAdmin dogrulamasi basarili. Ajan ve bekci gorevi kaldiriliyor...");
        RunTool("schtasks.exe", "/Delete /TN \"BTTakipAgentWatchdog\" /F");
        RunSc($"stop {serviceName}");
        Thread.Sleep(2500);
        RunSc($"delete {serviceName}");
        try
        {
            if (Directory.Exists(installDir))
            {
                RunTool("takeown.exe", $"/F \"{installDir}\" /A /R /D E");
                RunTool("takeown.exe", $"/F \"{installDir}\" /A /R /D Y");
                RunTool("icacls.exe", $"\"{installDir}\" /reset /T /C /Q");
                Directory.Delete(installDir, recursive: true);
            }
        }
        catch { }
        Console.WriteLine("BT Takip Arka Plan Servisi basariyla kaldirildi.");
        PauseIfInteractive();
        return 0;
    }

    LogStep("================================================================");
    LogStep("  BT Takip — Windows Arka Plan Servisi Kurulumu");
    LogStep("================================================================");
    LogStep($"Kaynak: {srcExe}");

    LogStep("[1/4] Eski servis ve bekci gorevi durduruluyor (varsa)...");
    RunTool("schtasks.exe", "/Delete /TN \"BTTakipAgentWatchdog\" /F");
    RunSc($"stop {serviceName}");
    Thread.Sleep(2000);

    // Ensure no lingering installed Agent.Service.exe locks the destination binary
    var dstExe = Path.Combine(installDir, "Agent.Service.exe");
    var isSameBinary = string.Equals(Path.GetFullPath(srcExe), Path.GetFullPath(dstExe), StringComparison.OrdinalIgnoreCase);
    if (!isSameBinary)
    {
        try
        {
            var myPid = Environment.ProcessId;
            foreach (var p in Process.GetProcessesByName("Agent.Service"))
            {
                if (p.Id == myPid) continue;
                try { p.Kill(entireProcessTree: true); p.WaitForExit(3000); } catch { }
            }
        }
        catch { }
    }

    var (_, delOut) = RunSc($"delete {serviceName}");
    Thread.Sleep(1500);

    LogStep($"[2/4] Dosyalar {installDir} klasorune kopyalaniyor...");
    try
    {
        if (Directory.Exists(installDir))
        {
            // 3-step NTFS self-heal: (1) own folder, (2) grant Admin list/full on folder, (3) own & reset all children
            RunTool("takeown.exe", $"/F \"{installDir}\" /A");
            RunTool("icacls.exe", $"\"{installDir}\" /grant \"*S-1-5-18:(OI)(CI)F\" \"*S-1-5-32-544:(OI)(CI)F\" /C /Q");
            RunTool("takeown.exe", $"/F \"{installDir}\" /A /R /D E");
            RunTool("takeown.exe", $"/F \"{installDir}\" /A /R /D Y");
            RunTool("icacls.exe", $"\"{installDir}\" /reset /T /C /Q");
            RunTool("icacls.exe", $"\"{installDir}\" /grant \"*S-1-5-18:(OI)(CI)F\" \"*S-1-5-32-544:(OI)(CI)F\" /T /C /Q");
            foreach (var existingFile in Directory.GetFiles(installDir))
            {
                try { File.SetAttributes(existingFile, FileAttributes.Normal); } catch { }
            }
        }

        Directory.CreateDirectory(installDir);
        if (!isSameBinary)
        {
            // Retry copy up to 3 times in case Windows Defender is still scanning the file
            Exception? lastCopyEx = null;
            for (var attempt = 1; attempt <= 3; attempt++)
            {
                try
                {
                    File.Copy(srcExe, dstExe, overwrite: true);
                    lastCopyEx = null;
                    break;
                }
                catch (Exception ex)
                {
                    lastCopyEx = ex;
                    Thread.Sleep(1500);
                }
            }
            if (lastCopyEx is not null) throw lastCopyEx;
        }

        var srcCfg = Path.Combine(srcDir, "agent-config.json");
        if (File.Exists(srcCfg))
        {
            File.Copy(srcCfg, Path.Combine(installDir, "agent-config.json"), overwrite: true);
            LogStep("    - agent-config.json kopyalandi.");
        }
        else if (File.Exists(Path.Combine(installDir, "agent-config.json")))
        {
            LogStep("    - Mevcut agent-config.json korundu.");
        }
        else
        {
            LogStep("    - UYARI: agent-config.json bulunamadi! Lutfen ZIP'i klasore cikarip tekrar deneyin.");
        }

        var srcAppSettings = Path.Combine(srcDir, "appsettings.json");
        if (File.Exists(srcAppSettings))
            File.Copy(srcAppSettings, Path.Combine(installDir, "appsettings.json"), overwrite: true);
    }
    catch (Exception ex)
    {
        LogStep($"[HATA] Dosya kopyalama basarisiz: {ex.Message}");
        FlushInstallLog(installDir);
        PauseIfInteractive();
        return 1;
    }

    LogStep($"[3/4] Windows Servisi kaydediliyor ({serviceName})...");
    var (createOk, createOut) = RunSc($"create {serviceName} binPath= \"{dstExe}\" start= auto DisplayName= \"BT Takip Envanter Ajani\"");
    if (!createOk)
    {
        // Service may still exist or be marked for deletion; wait briefly and try config fallback
        LogStep($"    - sc create uyarisi ({createOut.Replace('\n', ' ')}), sc config ile guncelleniyor...");
        Thread.Sleep(2000);
        var (cfgOk, cfgOut) = RunSc($"config {serviceName} binPath= \"{dstExe}\" start= auto DisplayName= \"BT Takip Envanter Ajani\"");
        if (!cfgOk)
        {
            var (retryOk, retryOut) = RunSc($"create {serviceName} binPath= \"{dstExe}\" start= auto DisplayName= \"BT Takip Envanter Ajani\"");
            if (!retryOk)
            {
                LogStep($"[HATA] Servis olusturulamadi: {retryOut} / {cfgOut}");
                FlushInstallLog(installDir);
                PauseIfInteractive();
                return 1;
            }
        }
    }

    RunSc($"description {serviceName} \"Medicom BT Takip arka plan envanter ve telemetri ajani.\"");
    // 3-second instant auto-restart if killed from Task Manager or crashed
    RunSc($"failure {serviceName} reset= 60 actions= restart/3000/restart/3000/restart/3000");
    RunSc($"failureflag {serviceName} 1");

    // Lock folder ACLs using universal language-independent SIDs (works on Turkish, English, and all Windows locales!)
    // S-1-5-18 = SYSTEM, S-1-5-32-544 = Administrators/Yoneticiler, S-1-5-32-545 = Users/Kullanicilar
    var (aclOk, aclOut) = RunTool("icacls.exe", $"\"{installDir}\" /inheritance:r /grant:r \"*S-1-5-18:(OI)(CI)F\" \"*S-1-5-32-544:(OI)(CI)F\" \"*S-1-5-32-545:(OI)(CI)RX\"");
    if (!aclOk)
        LogStep($"    - ACL uyarisi (kritik degil): {aclOut.Replace('\n', ' ')}");

    // 5-minute SYSTEM Scheduled Task Watchdog: re-enables and restarts service if stopped or disabled (skips during active self-update)
    RunTool("schtasks.exe",
        $"/Create /TN \"BTTakipAgentWatchdog\" /SC MINUTE /MO 5 /RU SYSTEM /RL HIGHEST /F /TR \"cmd.exe /c if not exist \\\"{installDir}\\updating.lock\\\" (sc config {serviceName} start= auto & sc start {serviceName})\"");

    LogStep("[4/4] Servis baslatiliyor...");
    var (startOk, startOut) = RunSc($"start {serviceName}");
    if (!startOk && !startOut.Contains("1056", StringComparison.OrdinalIgnoreCase))
    {
        LogStep($"[HATA] Servis baslatilamadi: {startOut}");
        FlushInstallLog(installDir);
        PauseIfInteractive();
        return 1;
    }

    Thread.Sleep(4000);
    var (_, queryOut) = RunSc($"query {serviceName}");
    foreach (var line in queryOut.Split('\n'))
    {
        if (line.Contains("STATE", StringComparison.OrdinalIgnoreCase))
            LogStep($"    Durum: {line.Trim()}");
    }

    var logPath = Path.Combine(installDir, "agent.log");
    if (File.Exists(logPath))
    {
        Console.WriteLine();
        Console.WriteLine($"--- Ajan Baglanti Gunlugu ({logPath}) ---");
        foreach (var line in File.ReadLines(logPath).TakeLast(8))
            Console.WriteLine(line);
        Console.WriteLine("-----------------------------------------");
    }

    LogStep("================================================================");
    LogStep("  KURULUM TAMAMLANDI! Ajan arka planda 7/24 calisiyor.");
    LogStep("================================================================");
    FlushInstallLog(installDir);
    PauseIfInteractive();
    return 0;
}

static (bool Ok, string Output) RunSc(string arguments) => RunTool("sc.exe", arguments);

static (bool Ok, string Output) RunTool(string fileName, string arguments)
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
        var stdout = proc.StandardOutput.ReadToEnd();
        var stderr = proc.StandardError.ReadToEnd();
        proc.WaitForExit(10000);
        return (proc.ExitCode == 0, $"{stdout}\n{stderr}".Trim());
    }
    catch (Exception ex)
    {
        return (false, ex.Message);
    }
}

static (string ServerUrl, string CustomerToken) ResolveUninstallConfig(string installDir, string srcDir)
{
    var url = "https://envanter.medicom.net.tr";
    var token = string.Empty;
    foreach (var cfgPath in new[] { Path.Combine(installDir, "agent-config.json"), Path.Combine(srcDir, "agent-config.json") })
    {
        try
        {
            if (!File.Exists(cfgPath)) continue;
            using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(cfgPath));
            if (doc.RootElement.TryGetProperty("ServerUrl", out var u) && !string.IsNullOrWhiteSpace(u.GetString()))
                url = u.GetString()!.TrimEnd('/');
            if (doc.RootElement.TryGetProperty("CustomerToken", out var t) && !string.IsNullOrWhiteSpace(t.GetString()))
                token = t.GetString()!.Trim();
            if (!string.IsNullOrWhiteSpace(token)) break;
        }
        catch { }
    }
    return (url, token);
}

static (bool Valid, string Message) VerifyUninstallKeyWithServer(string serverUrl, string customerToken, string key)
{
    try
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(15) };
        var payload = System.Text.Json.JsonSerializer.Serialize(new { customerToken, key });
        using var content = new StringContent(payload, System.Text.Encoding.UTF8, "application/json");
        var resp = http.PostAsync($"{serverUrl}/api/devices/verify-uninstall-key", content).GetAwaiter().GetResult();
        if (!resp.IsSuccessStatusCode)
            return (false, $"Sunucu dogrulama hatasi (HTTP {(int)resp.StatusCode}).");
        var body = resp.Content.ReadAsStringAsync().GetAwaiter().GetResult();
        using var doc = System.Text.Json.JsonDocument.Parse(body);
        var ok = doc.RootElement.TryGetProperty("valid", out var v) && v.GetBoolean();
        return ok
            ? (true, "Dogrulandi.")
            : (false, "Gecersiz isletme SuperAdmin kaldirma sifresi!");
    }
    catch (Exception ex)
    {
        return (false, $"Sunucuya ulasilamadi ({ex.Message}). Internet baglantisi olmadan kaldirma yapilamaz.");
    }
}
