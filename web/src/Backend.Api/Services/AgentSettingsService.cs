using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

namespace Backend.Api.Services;

public sealed class AgentSettingsRecord
{
    public string ScopeKey { get; set; } = "global";
    public bool RansomwareDetectionEnabled { get; set; } = true;
    public string WorkStartTime { get; set; } = "09:00";
    public string WorkEndTime { get; set; } = "18:00";
    public List<string> WorkDays { get; set; } = ["Pzt", "Sal", "Çar", "Per", "Cum"];
    public bool NetworkDiscoveryEnabled { get; set; } = false;
    public bool LocationTrackingEnabled { get; set; } = false;
    public bool ShowAgentUi { get; set; } = true;
    public string? UninstallPasswordHash { get; set; }
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed record AgentSettingsResponseDto(
    string ScopeKey,
    bool RansomwareDetectionEnabled,
    string WorkStartTime,
    string WorkEndTime,
    List<string> WorkDays,
    bool NetworkDiscoveryEnabled,
    bool LocationTrackingEnabled,
    bool ShowAgentUi,
    bool HasUninstallPassword,
    DateTime UpdatedAtUtc);

public sealed record AgentSettingsUpdateDto(
    bool RansomwareDetectionEnabled,
    string WorkStartTime,
    string WorkEndTime,
    List<string> WorkDays,
    bool NetworkDiscoveryEnabled,
    bool LocationTrackingEnabled,
    bool ShowAgentUi);

public sealed record UninstallPasswordRequestDto(string? Password);

public sealed class AgentSettingsService
{
    private const string FileName = "agent-settings.json";
    private readonly ConcurrentDictionary<string, AgentSettingsRecord> _store;

    public AgentSettingsService()
    {
        _store = new ConcurrentDictionary<string, AgentSettingsRecord>(StringComparer.OrdinalIgnoreCase);
        var saved = PersistentStoreHelper.Load<List<AgentSettingsRecord>>(FileName);
        if (saved is not null)
        {
            foreach (var item in saved)
            {
                if (!string.IsNullOrWhiteSpace(item.ScopeKey))
                    _store[item.ScopeKey] = item;
            }
        }
    }

    private static string NormalizeKey(string? customerToken) =>
        string.IsNullOrWhiteSpace(customerToken) ? "global" : customerToken.Trim();

    private void SaveAll() =>
        PersistentStoreHelper.Save(FileName, _store.Values.ToList());

    private static AgentSettingsResponseDto ToDto(AgentSettingsRecord r) => new(
        r.ScopeKey,
        r.RansomwareDetectionEnabled,
        r.WorkStartTime,
        r.WorkEndTime,
        r.WorkDays.Count > 0 ? r.WorkDays : ["Pzt", "Sal", "Çar", "Per", "Cum"],
        r.NetworkDiscoveryEnabled,
        r.LocationTrackingEnabled,
        r.ShowAgentUi,
        !string.IsNullOrWhiteSpace(r.UninstallPasswordHash),
        r.UpdatedAtUtc);

    public AgentSettingsResponseDto GetSettings(string? customerToken)
    {
        var key = NormalizeKey(customerToken);
        var record = _store.GetOrAdd(key, k => new AgentSettingsRecord { ScopeKey = k });
        return ToDto(record);
    }

    public AgentSettingsResponseDto UpdateSettings(string? customerToken, AgentSettingsUpdateDto update)
    {
        var key = NormalizeKey(customerToken);
        var record = _store.AddOrUpdate(
            key,
            k => new AgentSettingsRecord
            {
                ScopeKey = k,
                RansomwareDetectionEnabled = update.RansomwareDetectionEnabled,
                WorkStartTime = string.IsNullOrWhiteSpace(update.WorkStartTime) ? "09:00" : update.WorkStartTime.Trim(),
                WorkEndTime = string.IsNullOrWhiteSpace(update.WorkEndTime) ? "18:00" : update.WorkEndTime.Trim(),
                WorkDays = update.WorkDays?.Distinct().ToList() ?? ["Pzt", "Sal", "Çar", "Per", "Cum"],
                NetworkDiscoveryEnabled = update.NetworkDiscoveryEnabled,
                LocationTrackingEnabled = update.LocationTrackingEnabled,
                ShowAgentUi = update.ShowAgentUi,
                UpdatedAtUtc = DateTime.UtcNow
            },
            (_, existing) =>
            {
                existing.RansomwareDetectionEnabled = update.RansomwareDetectionEnabled;
                existing.WorkStartTime = string.IsNullOrWhiteSpace(update.WorkStartTime) ? existing.WorkStartTime : update.WorkStartTime.Trim();
                existing.WorkEndTime = string.IsNullOrWhiteSpace(update.WorkEndTime) ? existing.WorkEndTime : update.WorkEndTime.Trim();
                existing.WorkDays = update.WorkDays?.Distinct().ToList() ?? existing.WorkDays;
                existing.NetworkDiscoveryEnabled = update.NetworkDiscoveryEnabled;
                existing.LocationTrackingEnabled = update.LocationTrackingEnabled;
                existing.ShowAgentUi = update.ShowAgentUi;
                existing.UpdatedAtUtc = DateTime.UtcNow;
                return existing;
            });

        SaveAll();
        return ToDto(record);
    }

    public AgentSettingsResponseDto SetUninstallPassword(string? customerToken, string? plainPassword)
    {
        var key = NormalizeKey(customerToken);
        var record = _store.GetOrAdd(key, k => new AgentSettingsRecord { ScopeKey = k });

        if (string.IsNullOrWhiteSpace(plainPassword))
        {
            record.UninstallPasswordHash = null;
        }
        else
        {
            var salt = RandomNumberGenerator.GetBytes(16);
            var hash = Rfc2898DeriveBytes.Pbkdf2(
                Encoding.UTF8.GetBytes(plainPassword.Trim()),
                salt,
                100_000,
                HashAlgorithmName.SHA256,
                32);
            record.UninstallPasswordHash = $"{Convert.ToBase64String(salt)}.{Convert.ToBase64String(hash)}";
        }

        record.UpdatedAtUtc = DateTime.UtcNow;
        SaveAll();
        return ToDto(record);
    }
}
