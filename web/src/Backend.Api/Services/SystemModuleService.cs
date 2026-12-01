using System.Collections.Concurrent;

namespace Backend.Api.Services;

public sealed class AuditLogRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public DateTime TimestampUtc { get; set; } = DateTime.UtcNow;
    public string Severity { get; set; } = "Bilgi"; // Bilgi | Uyarı
    public string Action { get; set; } = string.Empty;
    public string OrganizationName { get; set; } = "Medicom Bilişim";
    public string EntityType { get; set; } = "Sistem";
    public string Details { get; set; } = string.Empty;
    public string ActorName { get; set; } = "Sistem";
    public string ActorType { get; set; } = "Kullanıcı"; // Kullanıcı | BT Takip Destek | Üst organizasyon | Sistem | Bilinmeyen | Başka organizasyon
    public string DeviceName { get; set; } = "-";
    public string IpAddress { get; set; } = "-";
    public string Result { get; set; } = "Başarılı"; // Başarılı | Başarısız
}

public sealed class UserSessionRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..10].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string UserEmail { get; set; } = string.Empty;
    public string UserAgent { get; set; } = string.Empty;
    public string IpAddress { get; set; } = "-";
    public DateTime StartedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime LastActivityUtc { get; set; } = DateTime.UtcNow;
    public string Status { get; set; } = "Aktif"; // Aktif | Zaman aşımı | Sonlandırıldı
}

public sealed class UpdateOperationRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string OperationType { get; set; } = "Kurulum"; // Kontrol | Kurulum | Yeniden Başlatma | Yeniden Başlatma İptal
    public string TargetSummary { get; set; } = string.Empty;
    public List<string> DeviceIds { get; set; } = [];
    public int OnlineCount { get; set; }
    public int QueuedOfflineCount { get; set; }
    public int Concurrency { get; set; } = 5;
    public string Status { get; set; } = "Başlatıldı"; // Başlatıldı | Devam Ediyor | Tamamlandı | Başarısız | Zaman Aşımı | Kısmi Başarılı
    public string TriggeredBy { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class FeedbackRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string UserEmail { get; set; } = string.Empty;
    public string UserName { get; set; } = string.Empty;
    public string Priority { get; set; } = "Orta"; // Düşük | Orta | Yüksek | Kritik
    public string Message { get; set; } = string.Empty;
    public List<UploadedFileMeta> Attachments { get; set; } = [];
    public string Status { get; set; } = "Yeni"; // Yeni | İncelendi | Yanıtlandı
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class SpeedTestRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string DeviceId { get; set; } = string.Empty;
    public double DownloadMbps { get; set; }
    public double UploadMbps { get; set; }
    public double PingMs { get; set; }
    public string Source { get; set; } = "Agent"; // Agent | Browser
    public DateTime TestedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class UploadedFileMeta
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..12].ToLowerInvariant();
    public string FileName { get; set; } = string.Empty;
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public string UploadedBy { get; set; } = string.Empty;
    public DateTime UploadedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class SystemModuleService
{
    private const string AuditLogsFile = "audit-logs.json";
    private const string UserSessionsFile = "user-sessions.json";
    private const string UpdateOpsFile = "update-operations.json";
    private const string ToolDownloadsFile = "tool-downloads.json";
    private const string FeedbackFile = "feedback.json";
    private const string UploadsMetaFile = "uploads-meta.json";
    private const string SpeedTestsFile = "speedtests.json";

    private readonly ConcurrentQueue<AuditLogRecord> _auditLogs = new();
    private readonly ConcurrentDictionary<string, UserSessionRecord> _userSessions = new();
    private readonly ConcurrentDictionary<string, UpdateOperationRecord> _updateOps = new();
    private readonly ConcurrentDictionary<string, int> _toolDownloads = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, FeedbackRecord> _feedbacks = new();
    private readonly ConcurrentDictionary<string, UploadedFileMeta> _uploads = new();
    private readonly ConcurrentQueue<SpeedTestRecord> _speedTests = new();
    private readonly object _auditLock = new();

    public SystemModuleService()
    {
        foreach (var a in PersistentStoreHelper.Load<List<AuditLogRecord>>(AuditLogsFile) ?? [])
            _auditLogs.Enqueue(a);
        foreach (var s in PersistentStoreHelper.Load<List<UserSessionRecord>>(UserSessionsFile) ?? [])
            _userSessions[s.Id] = s;
        foreach (var op in PersistentStoreHelper.Load<List<UpdateOperationRecord>>(UpdateOpsFile) ?? [])
            _updateOps[op.Id] = op;
        foreach (var kv in PersistentStoreHelper.Load<Dictionary<string, int>>(ToolDownloadsFile) ?? [])
            _toolDownloads[kv.Key] = kv.Value;
        foreach (var fb in PersistentStoreHelper.Load<List<FeedbackRecord>>(FeedbackFile) ?? [])
            _feedbacks[fb.Id] = fb;
        foreach (var up in PersistentStoreHelper.Load<List<UploadedFileMeta>>(UploadsMetaFile) ?? [])
            _uploads[up.Id] = up;
        foreach (var st in PersistentStoreHelper.Load<List<SpeedTestRecord>>(SpeedTestsFile) ?? [])
            _speedTests.Enqueue(st);
    }

    private static string NormalizeScope(string? scope) =>
        string.IsNullOrWhiteSpace(scope) ? "global" : scope.Trim();

    // --- Audit Logs ---
    public AuditLogRecord LogAudit(AuditLogRecord entry)
    {
        entry.Id = Guid.NewGuid().ToString("N")[..10].ToUpperInvariant();
        entry.TimestampUtc = DateTime.UtcNow;
        lock (_auditLock)
        {
            _auditLogs.Enqueue(entry);
            while (_auditLogs.Count > 2000) _auditLogs.TryDequeue(out _);
            PersistentStoreHelper.Save(AuditLogsFile, _auditLogs.ToList());
        }
        return entry;
    }

    public IReadOnlyList<AuditLogRecord> ListAuditLogs(string? scope)
    {
        var list = _auditLogs.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(a => string.Equals(a.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || a.ScopeKey == "global");
        }
        return list.OrderByDescending(a => a.TimestampUtc).ToList();
    }

    // --- User Sessions ---
    public UserSessionRecord RecordUserSession(string? scope, string email, string userAgent, string ipAddress)
    {
        var rec = new UserSessionRecord
        {
            Id = Guid.NewGuid().ToString("N")[..10].ToUpperInvariant(),
            ScopeKey = NormalizeScope(scope),
            UserEmail = email,
            UserAgent = string.IsNullOrWhiteSpace(userAgent) ? "Bilinmeyen Tarayıcı" : userAgent,
            IpAddress = string.IsNullOrWhiteSpace(ipAddress) ? "-" : ipAddress,
            StartedAtUtc = DateTime.UtcNow,
            LastActivityUtc = DateTime.UtcNow,
            Status = "Aktif"
        };
        _userSessions[rec.Id] = rec;
        PersistentStoreHelper.Save(UserSessionsFile, _userSessions.Values.ToList());
        return rec;
    }

    public IReadOnlyList<UserSessionRecord> ListUserSessions(string? scope)
    {
        var list = _userSessions.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(x => string.Equals(x.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || x.ScopeKey == "global");
        }
        return list.OrderByDescending(x => x.LastActivityUtc).ToList();
    }

    public bool TerminateUserSession(string id)
    {
        if (!_userSessions.TryGetValue(id, out var existing)) return false;
        existing.Status = "Sonlandırıldı";
        existing.LastActivityUtc = DateTime.UtcNow;
        PersistentStoreHelper.Save(UserSessionsFile, _userSessions.Values.ToList());
        return true;
    }

    // --- Windows Update Operations ---
    public UpdateOperationRecord CreateUpdateOperation(string? scope, UpdateOperationRecord op)
    {
        op.Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        op.ScopeKey = NormalizeScope(scope);
        op.CreatedAtUtc = DateTime.UtcNow;
        _updateOps[op.Id] = op;
        PersistentStoreHelper.Save(UpdateOpsFile, _updateOps.Values.ToList());
        return op;
    }

    public IReadOnlyList<UpdateOperationRecord> ListUpdateOperations(string? scope)
    {
        var list = _updateOps.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(o => string.Equals(o.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || o.ScopeKey == "global");
        }
        return list.OrderByDescending(o => o.CreatedAtUtc).ToList();
    }

    public void RecordUpdateOperationResult(string operationId, bool success, string details)
    {
        if (!_updateOps.TryGetValue(operationId, out var op)) return;
        op.Status = success ? "Tamamlandı" : "Başarısız";
        if (!string.IsNullOrWhiteSpace(details))
            op.TargetSummary = $"{op.TargetSummary} — {details}";
        PersistentStoreHelper.Save(UpdateOpsFile, _updateOps.Values.ToList());
    }

    // --- Tool Downloads ---
    public int GetToolDownloads(string toolId) => _toolDownloads.TryGetValue(toolId, out var c) ? c : 0;

    public int IncrementToolDownload(string toolId)
    {
        var updated = _toolDownloads.AddOrUpdate(toolId, 1, (_, prev) => prev + 1);
        PersistentStoreHelper.Save(ToolDownloadsFile, _toolDownloads.ToDictionary(k => k.Key, v => v.Value));
        return updated;
    }

    // --- Uploads & Feedback ---
    public UploadedFileMeta SaveUploadMeta(UploadedFileMeta meta)
    {
        _uploads[meta.Id] = meta;
        PersistentStoreHelper.Save(UploadsMetaFile, _uploads.Values.ToList());
        return meta;
    }

    public UploadedFileMeta? GetUploadMeta(string id) =>
        _uploads.TryGetValue(id, out var meta) ? meta : null;

    public FeedbackRecord AddFeedback(string? scope, FeedbackRecord rec)
    {
        rec.Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        rec.ScopeKey = NormalizeScope(scope);
        rec.CreatedAtUtc = DateTime.UtcNow;
        _feedbacks[rec.Id] = rec;
        PersistentStoreHelper.Save(FeedbackFile, _feedbacks.Values.ToList());
        return rec;
    }

    public IReadOnlyList<FeedbackRecord> ListFeedbacks(string? scope)
    {
        var list = _feedbacks.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(f => string.Equals(f.ScopeKey, s, StringComparison.OrdinalIgnoreCase));
        }
        return list.OrderByDescending(f => f.CreatedAtUtc).ToList();
    }

    // --- SpeedTests ---
    public SpeedTestRecord RecordSpeedTest(SpeedTestRecord rec)
    {
        rec.Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        rec.TestedAtUtc = DateTime.UtcNow;
        lock (_auditLock)
        {
            _speedTests.Enqueue(rec);
            while (_speedTests.Count > 500) _speedTests.TryDequeue(out _);
            PersistentStoreHelper.Save(SpeedTestsFile, _speedTests.ToList());
        }
        return rec;
    }

    public IReadOnlyList<SpeedTestRecord> ListSpeedTests(string deviceId) =>
        _speedTests
            .Where(s => string.Equals(s.DeviceId, deviceId, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(s => s.TestedAtUtc)
            .Take(20)
            .ToList();
}
