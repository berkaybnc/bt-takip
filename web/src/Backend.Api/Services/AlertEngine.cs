using System.Collections.Concurrent;
using System.Net.Http.Json;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class AlertEngine
{
    private readonly ConcurrentDictionary<string, AlertRuleConfigDto> _rules = new();
    private readonly ConcurrentQueue<AlertEventDto> _alerts = new();
    private readonly ConcurrentQueue<SecurityEventDto> _securityEvents = new();
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };

    private const string RulesFileName = "alert-rules.json";

    public AlertEngine()
    {
        foreach (var r in PersistentStoreHelper.Load<List<AlertRuleConfigDto>>(RulesFileName) ?? [])
            _rules[r.Id] = r;
    }

    public IReadOnlyList<AlertRuleConfigDto> GetRules() =>
        _rules.Values.OrderBy(r => r.Name).ToList();

    public AlertRuleConfigDto UpsertRule(AlertRuleConfigDto rule)
    {
        _rules[rule.Id] = rule;
        PersistentStoreHelper.Save(RulesFileName, _rules.Values.ToList());
        return rule;
    }

    public bool DeleteRule(string id)
    {
        var removed = _rules.TryRemove(id, out _);
        if (removed) PersistentStoreHelper.Save(RulesFileName, _rules.Values.ToList());
        return removed;
    }

    public IReadOnlyList<AlertEventDto> GetAlerts() =>
        _alerts.Reverse().Take(150).ToList();

    public IReadOnlyList<SecurityEventDto> GetSecurityEvents() =>
        _securityEvents.Reverse().Take(150).ToList();

    public void EvaluateTelemetry(TelemetrySnapshotDto t)
    {
        foreach (var rule in _rules.Values.Where(r => r.Enabled))
        {
            switch (rule.RuleType)
            {
                case "CpuUsage" when t.CpuUsagePercent >= rule.Threshold:
                    EmitAlert(t.DeviceId, t.Hostname, rule, $"CPU kullanımı %{t.CpuUsagePercent:F1} (eşik: %{rule.Threshold}).");
                    break;
                case "RamUsage" when t.RamUsagePercent >= rule.Threshold:
                    EmitAlert(t.DeviceId, t.Hostname, rule, $"RAM kullanımı %{t.RamUsagePercent:F1} (eşik: %{rule.Threshold}).");
                    break;
                case "DiskUsage" when t.DiskUsagePercent >= rule.Threshold:
                    EmitAlert(t.DeviceId, t.Hostname, rule, $"Disk doluluğu %{t.DiskUsagePercent:F1} (eşik: %{rule.Threshold}).");
                    break;
                case "AntivirusOff" when t.AntivirusStatus.Contains("Disabled", StringComparison.OrdinalIgnoreCase) ||
                                         t.AntivirusStatus.Contains("Off", StringComparison.OrdinalIgnoreCase):
                    EmitAlert(t.DeviceId, t.Hostname, rule, $"Antivirus devre dışı: {t.AntivirusStatus}");
                    break;
                case "FirewallOff" when t.FirewallStatus.Contains("Disabled", StringComparison.OrdinalIgnoreCase) ||
                                        t.FirewallStatus.Contains("Off", StringComparison.OrdinalIgnoreCase):
                    EmitAlert(t.DeviceId, t.Hostname, rule, $"Firewall devre dışı: {t.FirewallStatus}");
                    break;
            }
        }
    }

    public void EvaluateInventoryDiff(HardwareInventoryDto? previous, HardwareInventoryDto current)
    {
        if (previous is null) return;

        var prevIps = previous.NetworkInterfaces.Select(n => n.IpAddress).OrderBy(x => x).ToList();
        var currIps = current.NetworkInterfaces.Select(n => n.IpAddress).OrderBy(x => x).ToList();
        if (!prevIps.SequenceEqual(currIps))
        {
            var ipRule = _rules.Values.FirstOrDefault(r => r.Enabled && r.RuleType == "IpChanged");
            if (ipRule is not null)
            {
                EmitAlert(current.DeviceId, current.Hostname, ipRule,
                    $"IP değişimi: [{string.Join(", ", prevIps)}] -> [{string.Join(", ", currIps)}]");
            }
        }

        var prevSw = previous.InstalledSoftware.Select(s => s.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var currSw = current.InstalledSoftware.Select(s => s.Name).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var added = currSw.Except(prevSw).ToList();
        var removed = prevSw.Except(currSw).ToList();

        if (added.Count > 0 || removed.Count > 0)
        {
            var swRule = _rules.Values.FirstOrDefault(r => r.Enabled && r.RuleType == "SoftwareChanged");
            if (swRule is not null)
            {
                EmitAlert(current.DeviceId, current.Hostname, swRule,
                    $"Yazılım değişikliği: +{added.Count} yeni, -{removed.Count} kaldırıldı.");
            }
        }
    }

    private readonly ConcurrentDictionary<string, DateTime> _lastSecEventUtc = new(StringComparer.OrdinalIgnoreCase);

    public void RecordSecurityEvents(IReadOnlyList<SecurityEventDto> events)
    {
        var secRule = _rules.Values.FirstOrDefault(r => r.Enabled && r.RuleType == "SecurityRule");
        var now = DateTime.UtcNow;
        foreach (var evt in events)
        {
            // Drop legacy false-positive 'ScriptBlock' indicator from older agent versions
            if (!string.IsNullOrWhiteSpace(evt.Details) &&
                evt.Details.Contains("'ScriptBlock'", StringComparison.OrdinalIgnoreCase))
                continue;

            // 15-minute cooldown per (deviceId + ruleCode) to prevent notification spam
            var dedupKey = $"{evt.DeviceId}|{evt.RuleCode}";
            if (_lastSecEventUtc.TryGetValue(dedupKey, out var last) && (now - last).TotalMinutes < 15)
                continue;
            _lastSecEventUtc[dedupKey] = now;

            _securityEvents.Enqueue(evt);
            while (_securityEvents.Count > 300) _securityEvents.TryDequeue(out _);

            if (secRule is not null)
            {
                EmitAlert(evt.DeviceId, evt.Hostname, secRule, $"[{evt.RuleCode}] {evt.RuleName}: {evt.Details}");
            }
        }
    }

    private void EmitAlert(string deviceId, string hostname, AlertRuleConfigDto rule, string message)
    {
        var alert = new AlertEventDto
        {
            DeviceId = deviceId,
            Hostname = hostname,
            Severity = rule.Severity,
            RuleName = rule.Name,
            Message = message,
            CreatedAtUtc = DateTime.UtcNow
        };

        _alerts.Enqueue(alert);
        while (_alerts.Count > 300) _alerts.TryDequeue(out _);

        if (!string.IsNullOrWhiteSpace(rule.WebhookUrl))
        {
            _ = DispatchWebhookAsync(rule.WebhookUrl, alert);
        }
    }

    private async Task DispatchWebhookAsync(string webhookUrl, AlertEventDto alert)
    {
        try
        {
            await _http.PostAsJsonAsync(webhookUrl, alert);
        }
        catch
        {
            // Keep alert pipeline non-blocking if webhook endpoint is unreachable
        }
    }
}
