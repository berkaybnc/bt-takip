using System.Collections.Concurrent;
using System.Net;
using System.Net.Mail;
using System.Text;

namespace Backend.Api.Services;

public sealed class SmtpConfigRecord
{
    public string Host { get; set; } = string.Empty;
    public int Port { get; set; } = 587;
    public bool EnableSsl { get; set; } = true;
    public string Username { get; set; } = string.Empty;
    public string Password { get; set; } = string.Empty;
    public string FromAddress { get; set; } = string.Empty;
    public string FromName { get; set; } = "BT Takip";
}

public sealed class UserNotificationPrefsRecord
{
    public string Email { get; set; } = string.Empty;
    public bool Performance { get; set; } = true;
    public bool Security { get; set; } = true;
    public bool System { get; set; } = true;
    public bool Software { get; set; } = true;
    public bool Management { get; set; } = true;
    public bool Tickets { get; set; } = true;
    public string DigestFrequency { get; set; } = "Günlük"; // Yok | Günlük | Haftalık
    public int CpuThreshold { get; set; } = 90;
    public int RamThreshold { get; set; } = 85;
    public int DiskThreshold { get; set; } = 90;
}

public sealed class ScheduledReportRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string ReportType { get; set; } = "Genel Envanter"; // Genel Envanter | Sistem Performansı | Güvenlik Olayları | Garanti & Lisans
    public string Frequency { get; set; } = "Haftalık"; // Günlük | Haftalık | Aylık
    public int SendHourUtc { get; set; } = 6;
    public List<string> Recipients { get; set; } = [];
    public bool Enabled { get; set; } = true;
    public DateTime? LastRunUtc { get; set; }
    public string? LastStatus { get; set; }
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class EmailAndSchedulerService
{
    private const string SmtpFile = "smtp-config.json";
    private const string PrefsFile = "notification-prefs.json";
    private const string SchedulesFile = "scheduled-reports.json";

    private SmtpConfigRecord _smtp;
    private readonly ConcurrentDictionary<string, UserNotificationPrefsRecord> _prefs = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, ScheduledReportRecord> _schedules = new();

    public EmailAndSchedulerService()
    {
        _smtp = PersistentStoreHelper.Load<SmtpConfigRecord>(SmtpFile) ?? new SmtpConfigRecord
        {
            Host = Environment.GetEnvironmentVariable("SMTP_HOST") ?? string.Empty,
            Port = int.TryParse(Environment.GetEnvironmentVariable("SMTP_PORT"), out var p) ? p : 587,
            EnableSsl = !string.Equals(Environment.GetEnvironmentVariable("SMTP_SSL"), "false", StringComparison.OrdinalIgnoreCase),
            Username = Environment.GetEnvironmentVariable("SMTP_USER") ?? string.Empty,
            Password = Environment.GetEnvironmentVariable("SMTP_PASS") ?? string.Empty,
            FromAddress = Environment.GetEnvironmentVariable("SMTP_FROM") ?? string.Empty
        };

        foreach (var pr in PersistentStoreHelper.Load<List<UserNotificationPrefsRecord>>(PrefsFile) ?? [])
            _prefs[pr.Email] = pr;

        foreach (var sc in PersistentStoreHelper.Load<List<ScheduledReportRecord>>(SchedulesFile) ?? [])
            _schedules[sc.Id] = sc;
    }

    // --- SMTP Config ---
    public object GetPublicSmtpConfig() => new
    {
        host = _smtp.Host,
        port = _smtp.Port,
        enableSsl = _smtp.EnableSsl,
        username = _smtp.Username,
        hasPassword = !string.IsNullOrWhiteSpace(_smtp.Password),
        fromAddress = _smtp.FromAddress,
        fromName = _smtp.FromName,
        configured = !string.IsNullOrWhiteSpace(_smtp.Host) && !string.IsNullOrWhiteSpace(_smtp.FromAddress)
    };

    public void SaveSmtpConfig(SmtpConfigRecord input)
    {
        _smtp = new SmtpConfigRecord
        {
            Host = (input.Host ?? string.Empty).Trim(),
            Port = input.Port > 0 ? input.Port : 587,
            EnableSsl = input.EnableSsl,
            Username = (input.Username ?? string.Empty).Trim(),
            Password = string.IsNullOrWhiteSpace(input.Password) ? _smtp.Password : input.Password,
            FromAddress = (input.FromAddress ?? string.Empty).Trim(),
            FromName = string.IsNullOrWhiteSpace(input.FromName) ? "BT Takip" : input.FromName.Trim()
        };
        PersistentStoreHelper.Save(SmtpFile, _smtp);
    }

    public async Task<(bool Ok, string Message)> SendEmailAsync(
        IEnumerable<string> recipients,
        string subject,
        string body,
        byte[]? attachmentBytes = null,
        string? attachmentFileName = null)
    {
        var toList = recipients.Where(r => !string.IsNullOrWhiteSpace(r)).Select(r => r.Trim()).Distinct().ToList();
        if (toList.Count == 0) return (false, "Alıcı e-posta adresi belirtilmedi.");
        if (string.IsNullOrWhiteSpace(_smtp.Host) || string.IsNullOrWhiteSpace(_smtp.FromAddress))
            return (false, "SMTP ayarları henüz yapılandırılmamış.");

        try
        {
            using var msg = new MailMessage
            {
                From = new MailAddress(_smtp.FromAddress, _smtp.FromName),
                Subject = subject,
                Body = body,
                IsBodyHtml = false
            };
            foreach (var r in toList) msg.To.Add(r);

            MemoryStream? ms = null;
            if (attachmentBytes is { Length: > 0 } && !string.IsNullOrWhiteSpace(attachmentFileName))
            {
                ms = new MemoryStream(attachmentBytes);
                msg.Attachments.Add(new Attachment(ms, attachmentFileName, "text/csv"));
            }

            using var client = new SmtpClient(_smtp.Host, _smtp.Port)
            {
                EnableSsl = _smtp.EnableSsl,
                Timeout = 15_000
            };
            if (!string.IsNullOrWhiteSpace(_smtp.Username))
                client.Credentials = new NetworkCredential(_smtp.Username, _smtp.Password);

            await client.SendMailAsync(msg);
            ms?.Dispose();
            return (true, $"E-posta gönderildi ({toList.Count} alıcı).");
        }
        catch (Exception ex)
        {
            return (false, $"SMTP hatası: {ex.Message}");
        }
    }

    // --- User Notification Preferences ---
    public UserNotificationPrefsRecord GetPrefs(string email) =>
        _prefs.TryGetValue(email, out var p) ? p : new UserNotificationPrefsRecord { Email = email };

    public UserNotificationPrefsRecord SavePrefs(string email, UserNotificationPrefsRecord input)
    {
        input.Email = email;
        _prefs[email] = input;
        PersistentStoreHelper.Save(PrefsFile, _prefs.Values.ToList());
        return input;
    }

    // --- Scheduled Reports ---
    public IReadOnlyList<ScheduledReportRecord> ListSchedules(string? scope)
    {
        var list = _schedules.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = scope.Trim();
            list = list.Where(x => string.Equals(x.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || x.ScopeKey == "global");
        }
        return list.OrderByDescending(x => x.CreatedAtUtc).ToList();
    }

    public ScheduledReportRecord CreateSchedule(string? scope, ScheduledReportRecord input)
    {
        var rec = new ScheduledReportRecord
        {
            Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant(),
            ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope.Trim(),
            Name = string.IsNullOrWhiteSpace(input.Name) ? input.ReportType : input.Name.Trim(),
            ReportType = string.IsNullOrWhiteSpace(input.ReportType) ? "Genel Envanter" : input.ReportType.Trim(),
            Frequency = input.Frequency is "Günlük" or "Haftalık" or "Aylık" ? input.Frequency : "Haftalık",
            SendHourUtc = Math.Clamp(input.SendHourUtc, 0, 23),
            Recipients = input.Recipients?.Where(r => !string.IsNullOrWhiteSpace(r)).Select(r => r.Trim()).ToList() ?? [],
            Enabled = input.Enabled,
            CreatedAtUtc = DateTime.UtcNow
        };
        _schedules[rec.Id] = rec;
        PersistentStoreHelper.Save(SchedulesFile, _schedules.Values.ToList());
        return rec;
    }

    public bool DeleteSchedule(string id)
    {
        if (!_schedules.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(SchedulesFile, _schedules.Values.ToList());
        return true;
    }

    public bool ToggleSchedule(string id, bool enabled)
    {
        if (!_schedules.TryGetValue(id, out var existing)) return false;
        existing.Enabled = enabled;
        PersistentStoreHelper.Save(SchedulesFile, _schedules.Values.ToList());
        return true;
    }

    public async Task<(bool Ok, string Message)> RunScheduleNowAsync(
        string id,
        DeviceStore devices,
        AssetManagementService assets)
    {
        if (!_schedules.TryGetValue(id, out var job)) return (false, "Zamanlama bulunamadı.");
        var scope = job.ScopeKey == "global" ? null : job.ScopeKey;
        var csvBytes = job.ReportType == "Garanti & Lisans"
            ? assets.ExportWarrantiesCsv()
            : assets.ExportDevicesCsv(devices.GetDeviceSummaries(scope));

        var fileName = $"{job.ReportType.ToLowerInvariant().Replace(" ", "-")}-{DateTime.UtcNow:yyyyMMdd}.csv";
        var (ok, message) = await SendEmailAsync(
            job.Recipients,
            $"[BT Takip] Zamanlanmış Rapor: {job.Name}",
            $"Merhaba,\n\n\"{job.Name}\" ({job.ReportType}) zamanlanmış raporunuz ekte yer almaktadır.\nOluşturulma Zamanı (UTC): {DateTime.UtcNow:yyyy-MM-dd HH:mm}\n\nBT Takip Platformu",
            csvBytes,
            fileName);

        job.LastRunUtc = DateTime.UtcNow;
        job.LastStatus = ok ? "Gönderildi" : message;
        PersistentStoreHelper.Save(SchedulesFile, _schedules.Values.ToList());
        return (ok, message);
    }

    public IReadOnlyList<ScheduledReportRecord> GetDueSchedules()
    {
        var now = DateTime.UtcNow;
        return _schedules.Values.Where(job =>
        {
            if (!job.Enabled || job.Recipients.Count == 0) return false;
            if (now.Hour != job.SendHourUtc) return false;
            if (job.LastRunUtc is null) return true;
            var elapsedDays = (now - job.LastRunUtc.Value).TotalDays;
            return job.Frequency switch
            {
                "Günlük" => elapsedDays >= 0.9,
                "Haftalık" => elapsedDays >= 6.9,
                "Aylık" => elapsedDays >= 29.0,
                _ => false
            };
        }).ToList();
    }
}

public sealed class ScheduledReportBackgroundService(
    EmailAndSchedulerService scheduler,
    DeviceStore devices,
    AssetManagementService assets,
    ILogger<ScheduledReportBackgroundService> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                foreach (var job in scheduler.GetDueSchedules())
                {
                    var (ok, msg) = await scheduler.RunScheduleNowAsync(job.Id, devices, assets);
                    logger.LogInformation("Scheduled report {Name}: Ok={Ok} Msg={Msg}", job.Name, ok, msg);
                }
            }
            catch (Exception ex)
            {
                logger.LogWarning("ScheduledReportBackgroundService tick error: {Msg}", ex.Message);
            }

            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
        }
    }
}
