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

    public AlertEngine()
    {
        SeedDefaultRules();
    }

    private void SeedDefaultRules()
    {
        var defaults = new[]
        {
            new AlertRuleConfigDto { Id = "rule-cpu", Name = "CPU Kullanımı", RuleType = "CpuUsage", Threshold = 90, Severity = "Critical" },
            new AlertRuleConfigDto { Id = "rule-ram", Name = "Bellek Kullanımı", RuleType = "RamUsage", Threshold = 85, Severity = "Warning" },
            new AlertRuleConfigDto { Id = "rule-disk", Name = "Disk Doluluğu", RuleType = "DiskUsage", Threshold = 90, Severity = "Critical" },
            new AlertRuleConfigDto { Id = "rule-av", Name = "Antivirus Durumu", RuleType = "AntivirusOff", Threshold = 0, Severity = "Critical" },
            new AlertRuleConfigDto { Id = "rule-fw", Name = "Firewall Durumu", RuleType = "FirewallOff", Threshold = 0, Severity = "Critical" },
            new AlertRuleConfigDto { Id = "rule-ip", Name = "IP Adresi Değişimi", RuleType = "IpChanged", Threshold = 0, Severity = "Info" },
            new AlertRuleConfigDto { Id = "rule-sw", Name = "Yazılım Değişikliği", RuleType = "SoftwareChanged", Threshold = 0, Severity = "Info" },
            new AlertRuleConfigDto { Id = "rule-sec", Name = "Güvenlik Kuralı İhlali", RuleType = "SecurityRule", Threshold = 0, Severity = "Critical" }
        };

        foreach (var r in defaults)
            _rules[r.Id] = r;
    }

    public IReadOnlyList<AlertRuleConfigDto> GetRules() =>
        _rules.Values.OrderBy(r => r.Name).ToList();

    public AlertRuleConfigDto UpsertRule(AlertRuleConfigDto rule)
    {
        _rules[rule.Id] = rule;
        return rule;
    }

    public bool DeleteRule(string id) => _rules.TryRemove(id, out _);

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

    public void RecordSecurityEvents(IReadOnlyList<SecurityEventDto> events)
    {
        var secRule = _rules.Values.FirstOrDefault(r => r.Enabled && r.RuleType == "SecurityRule");
        foreach (var evt in events)
        {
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
