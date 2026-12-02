using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using Agent.Service;
using Agent.Service.Services;

if (args.Any(a => a.Equals("--install", StringComparison.OrdinalIgnoreCase)))
{
    RunWindowsServiceInstaller(install: true);
    return;
}

if (args.Any(a => a.Equals("--uninstall", StringComparison.OrdinalIgnoreCase)))
{
    RunWindowsServiceInstaller(install: false);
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

static void RunWindowsServiceInstaller(bool install)
{
    if (!RuntimeInformation.IsOSPlatform(OSPlatform.Windows))
    {
        Console.WriteLine("Bu komut yalnizca Windows icin gecerlidir.");
        return;
    }

    // Auto-elevate via native Windows ShellExecute (handles spaces, Turkish chars, parentheses cleanly)
    var identity = WindowsIdentity.GetCurrent();
    var principal = new WindowsPrincipal(identity);
    if (!principal.IsInRole(WindowsBuiltInRole.Administrator))
    {
        try
        {
            var exePath = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "Agent.Service.exe");
            Process.Start(new ProcessStartInfo
            {
                FileName = exePath,
                Arguments = install ? "--install" : "--uninstall",
                UseShellExecute = true,
                Verb = "runas"
            });
        }
        catch (Exception ex)
        {
            Console.WriteLine($"[HATA] Yonetici izni alinamadi: {ex.Message}");
            Console.WriteLine("Devam etmek icin bir tusa basin...");
            try { Console.ReadKey(); } catch { }
        }
        return;
    }

    const string serviceName = "BTTakipAgent";
    const string installDir = @"C:\ProgramData\Medicom\BT-Takip-Agent";
    var srcExe = Environment.ProcessPath ?? Path.Combine(AppContext.BaseDirectory, "Agent.Service.exe");
    var srcDir = Path.GetDirectoryName(srcExe) ?? AppContext.BaseDirectory;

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
            Console.WriteLine("Cikmak icin Enter tusuna basin...");
            Console.ReadLine();
            return;
        }

        var (verifyUrl, orgToken) = ResolveUninstallConfig(installDir, srcDir);
        Console.WriteLine($"Sifre sunucu uzerinden dogrulaniyor ({verifyUrl})...");
        var (verified, verifyMsg) = VerifyUninstallKeyWithServer(verifyUrl, orgToken, typedKey);
        if (!verified)
        {
            Console.WriteLine($"[RED] {verifyMsg}");
            Console.WriteLine("Ajan yalnizca SuperAdmin tarafindan kaldirilabilir.");
            Console.WriteLine("Cikmak icin Enter tusuna basin...");
            Console.ReadLine();
            return;
        }

        Console.WriteLine("SuperAdmin dogrulamasi basarili. Ajan ve bekci gorevi kaldiriliyor...");
        RunTool("schtasks.exe", "/Delete /TN \"BTTakipAgentWatchdog\" /F");
        RunSc($"stop {serviceName}");
        Thread.Sleep(2500);
        RunSc($"delete {serviceName}");
        try
        {
            if (Directory.Exists(installDir))
                Directory.Delete(installDir, recursive: true);
        }
        catch { }
        Console.WriteLine("BT Takip Arka Plan Servisi basariyla kaldirildi.");
        Console.WriteLine("Cikmak icin Enter tusuna basin...");
        Console.ReadLine();
        return;
    }

    Console.WriteLine("================================================================");
    Console.WriteLine("  BT Takip — Windows Arka Plan Servisi Kurulumu");
    Console.WriteLine("================================================================");

    Console.WriteLine("[1/4] Eski servis durduruluyor (varsa)...");
    RunSc($"stop {serviceName}");
    Thread.Sleep(2500);
    RunSc($"delete {serviceName}");
    Thread.Sleep(1000);

    Console.WriteLine($"[2/4] Dosyalar {installDir} klasorune kopyalaniyor...");
    try
    {
        Directory.CreateDirectory(installDir);
        var dstExe = Path.Combine(installDir, "Agent.Service.exe");
        if (!string.Equals(Path.GetFullPath(srcExe), Path.GetFullPath(dstExe), StringComparison.OrdinalIgnoreCase))
            File.Copy(srcExe, dstExe, overwrite: true);

        var srcCfg = Path.Combine(srcDir, "agent-config.json");
        if (File.Exists(srcCfg))
        {
            File.Copy(srcCfg, Path.Combine(installDir, "agent-config.json"), overwrite: true);
            Console.WriteLine("    - agent-config.json kopyalandi.");
        }
        else
        {
            Console.WriteLine("    - UYARI: agent-config.json bulunamadi! Lutfen ZIP'i klasore cikarip tekrar deneyin.");
        }

        var srcAppSettings = Path.Combine(srcDir, "appsettings.json");
        if (File.Exists(srcAppSettings))
            File.Copy(srcAppSettings, Path.Combine(installDir, "appsettings.json"), overwrite: true);
    }
    catch (Exception ex)
    {
        Console.WriteLine($"[HATA] Dosya kopyalama basarisiz: {ex.Message}");
        Console.WriteLine("Cikmak icin Enter tusuna basin...");
        Console.ReadLine();
        return;
    }

    Console.WriteLine($"[3/4] Windows Servisi kaydediliyor ({serviceName})...");
    var dstExePath = Path.Combine(installDir, "Agent.Service.exe");
    var (createOk, createOut) = RunSc($"create {serviceName} binPath= \"\\\"{dstExePath}\\\"\" start= auto DisplayName= \"BT Takip Envanter Ajani\"");
    if (!createOk)
    {
        Console.WriteLine($"[HATA] Servis olusturulamadi: {createOut}");
        Console.WriteLine("Cikmak icin Enter tusuna basin...");
        Console.ReadLine();
        return;
    }
    RunSc($"description {serviceName} \"Medicom BT Takip arka plan envanter ve telemetri ajani.\"");
    // 3-second instant auto-restart if killed from Task Manager or crashed
    RunSc($"failure {serviceName} reset= 60 actions= restart/3000/restart/3000/restart/3000");
    RunSc($"failureflag {serviceName} 1");

    // Lock folder ACLs so standard users cannot delete/modify agent binaries
    RunTool("icacls.exe", $"\"{installDir}\" /inheritance:r /grant:r \"SYSTEM:(OI)(CI)F\" \"Administrators:(OI)(CI)F\" \"Users:(OI)(CI)RX\"");

    // 5-minute SYSTEM Scheduled Task Watchdog: re-enables and restarts service if stopped or disabled (skips during active self-update)
    RunTool("schtasks.exe", "/Delete /TN \"BTTakipAgentWatchdog\" /F");
    RunTool("schtasks.exe",
        $"/Create /TN \"BTTakipAgentWatchdog\" /SC MINUTE /MO 5 /RU SYSTEM /RL HIGHEST /F /TR \"cmd.exe /c if not exist \\\"{installDir}\\updating.lock\\\" (sc config {serviceName} start= auto & sc start {serviceName})\"");

    Console.WriteLine("[4/4] Servis baslatiliyor...");
    var (startOk, startOut) = RunSc($"start {serviceName}");
    if (!startOk)
    {
        Console.WriteLine($"[HATA] Servis baslatilamadi: {startOut}");
        Console.WriteLine("Cikmak icin Enter tusuna basin...");
        Console.ReadLine();
        return;
    }

    Thread.Sleep(4000);
    var (_, queryOut) = RunSc($"query {serviceName}");
    foreach (var line in queryOut.Split('\n'))
    {
        if (line.Contains("STATE", StringComparison.OrdinalIgnoreCase))
            Console.WriteLine($"    Durum: {line.Trim()}");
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

    Console.WriteLine();
    Console.WriteLine("================================================================");
    Console.WriteLine("  KURULUM TAMAMLANDI! Ajan arka planda 7/24 calisiyor.");
    Console.WriteLine("================================================================");
    Console.WriteLine("Cikmak icin Enter tusuna basin...");
    Console.ReadLine();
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
