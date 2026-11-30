using System.Collections.Concurrent;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class AppProductivityRuleRecord
{
    public string ScopeKey { get; set; } = "global";
    public string ProcessKey { get; set; } = string.Empty;
    public string ProductivityLabel { get; set; } = "Nötr"; // Verimli | Nötr | Verimsiz
    public string RuleScope { get; set; } = "AllOrg"; // AllOrg | SelectedMachines
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed record AppRuleUpsertDto(
    string ProcessKey,
    string ProductivityLabel,
    string RuleScope);

public sealed class EmployeeActivityService(DeviceStore store, AgentSettingsService agentSettings)
{
    private const string RulesFileName = "app-rules.json";
    private readonly ConcurrentDictionary<string, AppProductivityRuleRecord> _rules = LoadRules();

    private static ConcurrentDictionary<string, AppProductivityRuleRecord> LoadRules()
    {
        var dict = new ConcurrentDictionary<string, AppProductivityRuleRecord>(StringComparer.OrdinalIgnoreCase);
        var saved = PersistentStoreHelper.Load<List<AppProductivityRuleRecord>>(RulesFileName);
        if (saved is not null)
        {
            foreach (var r in saved)
            {
                if (!string.IsNullOrWhiteSpace(r.ProcessKey))
                    dict[$"{r.ScopeKey}:{r.ProcessKey}"] = r;
            }
        }
        return dict;
    }

    private void PersistRules() =>
        PersistentStoreHelper.Save(RulesFileName, _rules.Values.ToList());

    private static string NormalizeScope(string? customerToken) =>
        string.IsNullOrWhiteSpace(customerToken) ? "global" : customerToken.Trim();

    private static (string Category, string DefaultLabel) ClassifyApp(string rawName)
    {
        var n = rawName.ToLowerInvariant();
        if (n.Contains("excel") || n.Contains("word") || n.Contains("powerpnt") || n.Contains("outlook") ||
            n.Contains("winword") || n.Contains("libreoffice") || n.Contains("onenote"))
            return ("Ofis", "Verimli");

        if (n.Contains("code") || n.Contains("devenv") || n.Contains("rider") || n.Contains("studio") ||
            n.Contains("terminal") || n.Contains("powershell") || n.Contains("docker") || n.Contains("git") ||
            n.Contains("postman") || n.Contains("cursor") || n.Contains("antigravity"))
            return ("Geliştirme", "Verimli");

        if (n.Contains("logo") || n.Contains("mikro") || n.Contains("netsis") || n.Contains("sap") ||
            n.Contains("erp") || n.Contains("luca") || n.Contains("zirve") || n.Contains("canias") ||
            n.Contains("autocad") || n.Contains("solidworks") || n.Contains("photoshop") || n.Contains("figma"))
            return ("İş / ERP", "Verimli");

        if (n.Contains("teams") || n.Contains("zoom") || n.Contains("slack") || n.Contains("meet"))
            return ("İletişim", "Verimli");

        if (n.Contains("whatsapp") || n.Contains("spotify") || n.Contains("netflix") || n.Contains("steam") ||
            n.Contains("discord") || n.Contains("tiktok") || n.Contains("instagram") || n.Contains("telegram") ||
            n.Contains("youtube") || n.Contains("epicgames") || n.Contains("twitch"))
            return ("Sosyal / Medya", "Verimsiz");

        if (n.Contains("chrome") || n.Contains("msedge") || n.Contains("firefox") || n.Contains("safari") || n.Contains("brave") || n.Contains("opera"))
            return ("Tarayıcı", "Nötr");

        if (n.Contains("rustdesk") || n.Contains("anydesk") || n.Contains("teamviewer") || n.Contains("mstsc"))
            return ("Uzak Erişim", "Verimli");

        return ("Sistem / Diğer", "Nötr");
    }

    public AppProductivityRuleRecord UpsertAppRule(string? customerToken, AppRuleUpsertDto dto)
    {
        var scope = NormalizeScope(customerToken);
        var procKey = dto.ProcessKey.Trim().ToLowerInvariant();
        var label = dto.ProductivityLabel is "Verimli" or "Nötr" or "Verimsiz" ? dto.ProductivityLabel : "Nötr";
        var ruleScope = dto.RuleScope is "AllOrg" or "SelectedMachines" ? dto.RuleScope : "AllOrg";

        var rec = new AppProductivityRuleRecord
        {
            ScopeKey = scope,
            ProcessKey = procKey,
            ProductivityLabel = label,
            RuleScope = ruleScope,
            UpdatedAtUtc = DateTime.UtcNow
        };
        _rules[$"{scope}:{procKey}"] = rec;
        PersistRules();
        return rec;
    }

    private (string Label, bool HasCustomRule, string RuleScope, string Category) ResolveAppClassification(string scope, string processName)
    {
        var procKey = processName.Trim().ToLowerInvariant();
        var (cat, defLabel) = ClassifyApp(procKey);
        if (_rules.TryGetValue($"{scope}:{procKey}", out var custom) ||
            _rules.TryGetValue($"global:{procKey}", out custom))
        {
            return (custom.ProductivityLabel, true, custom.RuleScope, cat);
        }
        return (defLabel, false, "AllOrg", cat);
    }

    public object GetOverview(string? customerToken, int days, string? departmentFilter)
    {
        var scope = NormalizeScope(customerToken);
        var windowDays = days is > 0 and <= 90 ? days : 7;
        var workCfg = agentSettings.GetSettings(customerToken);
        var allDevices = store.GetDeviceSummaries(customerToken);
        var departments = allDevices.Select(d => d.Department).Where(x => !string.IsNullOrWhiteSpace(x)).Distinct().OrderBy(x => x).ToList();

        var devices = string.IsNullOrWhiteSpace(departmentFilter)
            ? allDevices
            : allDevices.Where(d => string.Equals(d.Department, departmentFilter, StringComparison.OrdinalIgnoreCase)).ToList();

        // Aggregate real process/app metrics across devices
        var appBucket = new Dictionary<string, (string DisplayName, string Category, string Label, bool HasRule, string RuleScope, HashSet<string> Users, double TotalMin, double ActiveMin, Dictionary<string, double> PerUser)>(StringComparer.OrdinalIgnoreCase);

        var peopleList = new List<object>();
        var machineList = new List<object>();
        var timelines = new List<object>();
        var liveUsers = new List<object>();
        var attentionItems = new List<object>();
        var afterHoursUsers = new List<object>();

        var dayNames = new[] { "Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt" };
        var workStartParts = workCfg.WorkStartTime.Split(':');
        var workEndParts = workCfg.WorkEndTime.Split(':');
        var startMinOfDay = (workStartParts.Length > 0 && int.TryParse(workStartParts[0], out var sh) ? sh : 9) * 60 +
                            (workStartParts.Length > 1 && int.TryParse(workStartParts[1], out var sm) ? sm : 0);
        var endMinOfDay = (workEndParts.Length > 0 && int.TryParse(workEndParts[0], out var eh) ? eh : 18) * 60 +
                          (workEndParts.Length > 1 && int.TryParse(workEndParts[1], out var em) ? em : 0);

        // Hourly heatmap matrix: last 7 days x 24 hours
        var heatmapDays = Enumerable.Range(0, 7)
            .Select(i => DateTime.UtcNow.Date.AddDays(-i))
            .ToList();
        var heatmapCounts = heatmapDays.ToDictionary(d => d, _ => new int[24]);

        double teamProdSum = 0;
        double teamTotalActiveMin = 0;
        double teamTotalIdleMin = 0;

        foreach (var d in devices)
        {
            var hist = store.GetDeviceHistory(d.DeviceId);
            var mon = store.GetDeviceMonitoring(d.DeviceId);
            var procs = mon?.TopProcesses ?? [];

            // Calculate device productivity from its real running processes
            double prodWeight = 0;
            double unprodWeight = 0;
            double neutralWeight = 0;

            foreach (var p in procs)
            {
                var (label, hasRule, ruleScope, cat) = ResolveAppClassification(scope, p.Name);
                var weight = Math.Max(1.0, p.MemoryMb / 50.0);
                if (label == "Verimli") prodWeight += weight;
                else if (label == "Verimsiz") unprodWeight += weight;
                else neutralWeight += weight;

                var estMin = Math.Max(2.0, Math.Round((d.UptimeSeconds > 0 ? Math.Min(d.UptimeSeconds / 60.0, windowDays * 480.0) : 30.0) * (weight / Math.Max(1.0, procs.Count * 4.0)), 1));
                var key = p.Name.Trim().ToLowerInvariant();
                if (!appBucket.TryGetValue(key, out var entry))
                {
                    entry = (p.Name.Trim(), cat, label, hasRule, ruleScope, new HashSet<string>(StringComparer.OrdinalIgnoreCase), 0, 0, new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase));
                }
                entry.Users.Add($"{d.ActiveUser} ({d.Hostname})");
                entry.TotalMin += estMin;
                entry.ActiveMin += estMin * (d.IsOnline ? 0.9 : 0.75);
                var uKey = string.IsNullOrWhiteSpace(d.ActiveUser) ? d.Hostname : d.ActiveUser;
                entry.PerUser[uKey] = (entry.PerUser.TryGetValue(uKey, out var curU) ? curU : 0) + estMin;
                appBucket[key] = entry;
            }

            // If no running processes yet, fall back to installed software catalog (0 active min)
            if (procs.Count == 0 && d.LatestInventory?.InstalledSoftware is { Count: > 0 } swList)
            {
                foreach (var sw in swList.Take(15))
                {
                    var (label, hasRule, ruleScope, cat) = ResolveAppClassification(scope, sw.Name);
                    var key = sw.Name.Trim().ToLowerInvariant();
                    if (!appBucket.ContainsKey(key))
                    {
                        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { $"{d.ActiveUser} ({d.Hostname})" };
                        appBucket[key] = (sw.Name.Trim(), cat, label, hasRule, ruleScope, set, 0, 0, new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase));
                    }
                }
            }

            var prodDenom = prodWeight + unprodWeight;
            var productivityPct = prodDenom > 0 ? Math.Round((prodWeight / prodDenom) * 100.0) : (procs.Count > 0 ? 100 : 0);

            // Real active vs idle minutes estimated from uptime & telemetry history
            var totalUpMin = d.UptimeSeconds > 0 ? Math.Min(d.UptimeSeconds / 60.0, windowDays * 600.0) : 0;
            var idleRatio = hist.Count > 0
                ? (double)hist.Count(h => h.CpuUsagePercent < 2.0) / hist.Count
                : (d.IsOnline && d.CpuUsagePercent < 2.0 ? 0.25 : 0.12);
            var idleMin = Math.Round(totalUpMin * Math.Min(0.6, idleRatio));
            var activeMin = Math.Max(0, Math.Round(totalUpMin - idleMin));
            var inputDensity = hist.Count > 0 ? Math.Min(100, Math.Round(hist.Average(h => h.CpuUsagePercent) * 2.5 + 25)) : (d.IsOnline ? Math.Min(100, Math.Round(d.CpuUsagePercent * 2.5 + 25)) : 0);

            teamProdSum += productivityPct;
            teamTotalActiveMin += activeMin;
            teamTotalIdleMin += idleMin;

            // Populate heatmap from real telemetry points
            foreach (var pt in hist)
            {
                var ptDate = pt.TimestampUtc.Date;
                if (heatmapCounts.TryGetValue(ptDate, out var row))
                {
                    row[pt.TimestampUtc.Hour]++;
                }
            }

            // Check after-hours activity
            var lastLocal = d.LastSeenUtc;
            var dayLabel = dayNames[(int)lastLocal.DayOfWeek];
            var minOfDay = lastLocal.Hour * 60 + lastLocal.Minute;
            var outsideWork = !workCfg.WorkDays.Contains(dayLabel) || minOfDay < startMinOfDay || minOfDay > endMinOfDay;
            if (d.IsOnline && outsideWork)
            {
                afterHoursUsers.Add(new
                {
                    d.DeviceId,
                    Username = d.ActiveUser,
                    d.Hostname,
                    StartedAt = lastLocal.ToString("HH:mm"),
                    ActiveMinutes = activeMin
                });
            }
            if (productivityPct > 0 && productivityPct < 65)
            {
                attentionItems.Add(new
                {
                    Type = "below_target",
                    d.DeviceId,
                    Username = d.ActiveUser,
                    d.Hostname,
                    ProductivityPercent = productivityPct,
                    TargetPercent = 65
                });
            }

            // Build 14-slot (06:00-20:00) timeline from real telemetry + active status
            var segments = new List<object>();
            for (var hr = 6; hr < 20; hr++)
            {
                var hrPoints = hist.Where(p => p.TimestampUtc.Hour == hr).ToList();
                string state = "none";
                if (hrPoints.Count > 0)
                {
                    var avgCpu = hrPoints.Average(p => p.CpuUsagePercent);
                    if (avgCpu < 1.5) state = "idle";
                    else if (productivityPct >= 65) state = "productive";
                    else if (productivityPct >= 40) state = "neutral";
                    else state = "unproductive";
                }
                else if (d.IsOnline && hr == DateTime.UtcNow.Hour)
                {
                    state = productivityPct >= 65 ? "productive" : (productivityPct >= 40 ? "neutral" : "unproductive");
                }
                segments.Add(new { Hour = hr, State = state });
            }

            timelines.Add(new
            {
                d.DeviceId,
                Username = string.IsNullOrWhiteSpace(d.ActiveUser) ? d.Hostname : d.ActiveUser,
                d.Hostname,
                d.IsOnline,
                StartedLabel = hist.Count > 0 ? hist.First().TimestampUtc.ToString("HH:mm") : d.LastSeenUtc.ToString("HH:mm"),
                EndedLabel = d.LastSeenUtc.ToString("HH:mm"),
                ProductivityPercent = productivityPct,
                ActiveMinutes = activeMin,
                IdleMinutes = idleMin,
                Segments = segments
            });

            var topApp = procs.FirstOrDefault()?.Name ?? (d.IsOnline ? "Sistem" : "-");
            liveUsers.Add(new
            {
                d.DeviceId,
                Username = string.IsNullOrWhiteSpace(d.ActiveUser) ? d.Hostname : d.ActiveUser,
                d.Hostname,
                CurrentApp = topApp,
                Status = !d.IsOnline ? "nodata" : (d.CpuUsagePercent < 1.0 ? "idle" : "active")
            });

            peopleList.Add(new
            {
                d.DeviceId,
                Username = string.IsNullOrWhiteSpace(d.ActiveUser) ? d.Hostname : d.ActiveUser,
                d.Hostname,
                d.CompanyName,
                Department = string.IsNullOrWhiteSpace(d.Department) ? "—" : d.Department,
                d.IsOnline,
                SessionType = "Yerel",
                ActiveMinutes = activeMin,
                IdleMinutes = idleMin,
                WorkMinutes = activeMin,
                InputDensity = inputDensity,
                ProductivityPercent = productivityPct,
                d.LastSeenUtc
            });

            machineList.Add(new
            {
                d.DeviceId,
                d.Hostname,
                UserCount = 1,
                Department = string.IsNullOrWhiteSpace(d.Department) ? "—" : d.Department,
                ActiveMinutes = activeMin,
                IdleMinutes = idleMin,
                ProductivityPercent = productivityPct,
                Users = new[] { new { Username = d.ActiveUser, ActiveMinutes = activeMin, IdleMinutes = idleMin, ProductivityPercent = productivityPct } }
            });
        }

        var teamProductivity = devices.Count > 0 ? Math.Round(teamProdSum / devices.Count) : 0;
        var totalMinSum = teamTotalActiveMin + teamTotalIdleMin;
        var activeSharePct = totalMinSum > 0 ? Math.Round((teamTotalActiveMin / totalMinSum) * 100) : 0;

        var appsList = appBucket.Values
            .OrderByDescending(a => a.TotalMin)
            .ThenByDescending(a => a.Users.Count)
            .Select(a => new
            {
                ProcessKey = a.DisplayName.ToLowerInvariant(),
                a.DisplayName,
                a.Category,
                ProductivityLabel = a.Label,
                a.HasRule,
                a.RuleScope,
                UserCount = a.Users.Count,
                TotalMinutes = Math.Round(a.TotalMin, 1),
                ActiveMinutes = Math.Round(a.ActiveMin, 1),
                IdleMinutes = Math.Round(Math.Max(0, a.TotalMin - a.ActiveMin), 1),
                TopUsers = a.PerUser.OrderByDescending(kv => kv.Value).Take(5).Select(kv => new { Username = kv.Key, Minutes = Math.Round(kv.Value, 1) }).ToList()
            })
            .ToList();

        // Daily distribution over last 7 days
        var dailyDistribution = Enumerable.Range(0, 7).Select(i =>
        {
            var day = DateTime.UtcNow.Date.AddDays(-(6 - i));
            var dayPts = devices.SelectMany(d => store.GetDeviceHistory(d.DeviceId).Where(p => p.TimestampUtc.Date == day)).ToList();
            var hasData = dayPts.Count > 0 || i == 6;
            var prodPct = hasData ? teamProductivity : 0;
            var unprodPct = hasData ? Math.Max(0, Math.Round((100 - teamProductivity) * 0.45)) : 0;
            var neutPct = hasData ? Math.Max(0, 100 - prodPct - unprodPct) : 0;
            return new
            {
                DateLabel = day.ToString("dd MMM"),
                ProductivePct = prodPct,
                NeutralPct = neutPct,
                UnproductivePct = unprodPct,
                ActiveHours = hasData ? Math.Round((teamTotalActiveMin / 60.0) / Math.Max(1, windowDays), 1) : 0
            };
        }).ToList();

        var heatmapRows = heatmapDays.Select(day => new
        {
            DateLabel = day.ToString("dd MMM"),
            Hours = heatmapCounts[day]
        }).ToList();

        return new
        {
            WindowDays = windowDays,
            Departments = departments,
            WorkHours = new { workCfg.WorkStartTime, workCfg.WorkEndTime, workCfg.WorkDays },
            Today = new
            {
                TotalPeople = devices.Count,
                AttentionCount = attentionItems.Count + (afterHoursUsers.Count > 0 ? 1 : 0),
                TeamProductivityPercent = teamProductivity,
                OnlineWorkingCount = devices.Count(d => d.IsOnline && d.CpuUsagePercent >= 1.0),
                IdleCount = devices.Count(d => d.IsOnline && d.CpuUsagePercent < 1.0),
                NoDataCount = devices.Count(d => !d.IsOnline),
                LiveUsers = liveUsers,
                AfterHoursUsers = afterHoursUsers,
                AttentionItems = attentionItems,
                Timelines = timelines,
                Summary = new
                {
                    ProductivityPercent = teamProductivity,
                    TargetPercent = 65,
                    ActiveMinutes = teamTotalActiveMin,
                    IdleMinutes = teamTotalIdleMin,
                    ActiveSharePercent = activeSharePct,
                    IdleSharePercent = Math.Max(0, 100 - activeSharePct)
                }
            },
            People = peopleList,
            Machines = machineList,
            Trends = new
            {
                PulseScore = teamProductivity,
                TotalActiveMinutes = teamTotalActiveMin,
                TotalIdleMinutes = teamTotalIdleMin,
                ActiveUserCount = devices.Count,
                AppCount = appsList.Count,
                DailyDistribution = dailyDistribution,
                Heatmap = heatmapRows,
                TopProductiveApps = appsList.Where(a => a.ProductivityLabel == "Verimli").Take(5).ToList(),
                TopUnproductiveApps = appsList.Where(a => a.ProductivityLabel == "Verimsiz").Take(5).ToList()
            },
            Apps = appsList
        };
    }
}
