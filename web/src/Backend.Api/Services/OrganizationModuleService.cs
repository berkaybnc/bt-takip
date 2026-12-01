using System.Collections.Concurrent;

namespace Backend.Api.Services;

public sealed class DepartmentRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
    public DateTime UpdatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class RoleRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public List<string> Permissions { get; set; } = [];
    public bool IsDefault { get; set; }
    public bool IsSystem { get; set; }
    public string DepartmentScope { get; set; } = "all"; // all | selected
    public List<string> DepartmentIds { get; set; } = [];
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class LicenseOrderRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string PlanTier { get; set; } = "Enterprise";
    public string BillingCycle { get; set; } = "Yıllık";
    public int Seats { get; set; }
    public double UnitPriceUsd { get; set; }
    public double TotalUsd { get; set; }
    public string OrderType { get; set; } = "Koltuk Ekle"; // Plan | Koltuk Ekle | Ek Paket
    public string? AddonName { get; set; }
    public string Status { get; set; } = "Tamamlandı";
    public string CreatedBy { get; set; } = string.Empty;
    public DateTime CreatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class OrganizationAddonRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string AddonKey { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public DateTime ActivatedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class TrashArchiveItem
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string ScopeKey { get; set; } = "global";
    public string EntityType { get; set; } = "inventory"; // users | licenses | warranties | inventory | recordings
    public string OriginalId { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Details { get; set; } = string.Empty;
    public string DeletedBy { get; set; } = string.Empty;
    public string DeleteReason { get; set; } = "Kullanıcı silmesi"; // Kullanıcı silmesi | Üst kayıtla birlikte silindi | Bilinmiyor
    public string? PayloadJson { get; set; }
    public DateTime DeletedAtUtc { get; set; } = DateTime.UtcNow;
}

public sealed class OrganizationModuleService
{
    private const string DepartmentsFile = "departments.json";
    private const string RolesFile = "roles.json";
    private const string OrdersFile = "license-orders.json";
    private const string AddonsFile = "org-addons.json";
    private const string TrashFile = "trash-archive.json";

    private readonly ConcurrentDictionary<string, DepartmentRecord> _departments = new();
    private readonly ConcurrentDictionary<string, RoleRecord> _customRoles = new();
    private readonly ConcurrentDictionary<string, LicenseOrderRecord> _orders = new();
    private readonly ConcurrentDictionary<string, OrganizationAddonRecord> _addons = new();
    private readonly ConcurrentDictionary<string, TrashArchiveItem> _trash = new();

    private static readonly IReadOnlyList<RoleRecord> BuiltInSystemRoles =
    [
        new()
        {
            Id = "SYS-AUDITOR",
            ScopeKey = "system",
            Name = "Denetçi",
            Description = "Denetim ve raporlama odaklı salt okunur erişim",
            Permissions = ["reports", "audit_logs", "audit_logs_export"],
            IsSystem = true
        },
        new()
        {
            Id = "SYS-FINANCE",
            ScopeKey = "system",
            Name = "Finans",
            Description = "Lisans, garanti ve raporlama yönetimi",
            Permissions = ["inventory", "software_licenses", "warranty_tracking", "reports", "dashboard"],
            IsSystem = true
        },
        new()
        {
            Id = "SYS-HELPDESK",
            ScopeKey = "system",
            Name = "Helpdesk",
            Description = "Destek talepleri ve cihaz görüntüleme",
            Permissions =
            [
                "dashboard", "alarms", "tickets", "devices", "inventory",
                "employee_activity", "help_center", "release_notes", "tools",
                "notif_alarms", "notif_security", "notif_updates"
            ],
            IsSystem = true
        },
        new()
        {
            Id = "SYS-ORGADMIN",
            ScopeKey = "system",
            Name = "Organizasyon Admin",
            Description = "Tüm sayfalara erişim ve rol/kullanıcı yönetimi yetkisi",
            Permissions =
            [
                "role_management", "user_management",
                "dashboard", "alarms", "tickets", "security_panel", "network_blocking",
                "employee_activity", "package_management", "compliance_page", "compliance_trigger",
                "compliance_delete", "compliance_settings", "compliance_exemption", "windows_update", "windows_update_manage",
                "devices", "inventory", "software_licenses", "warranty_tracking", "device_credentials",
                "unattended_access", "remote_uninstall", "geofence_manage",
                "work_hours", "users", "departments", "reports", "audit_logs", "audit_logs_export", "sessions",
                "release_notes", "tools", "help_center",
                "notif_alarms", "notif_security"
            ],
            IsSystem = true
        },
        new()
        {
            Id = "SYS-READONLY",
            ScopeKey = "system",
            Name = "Salt Okunur",
            Description = "Sadece dashboard ve raporlar",
            Permissions = ["dashboard", "reports"],
            IsSystem = true
        },
        new()
        {
            Id = "SYS-FULLACCESS",
            ScopeKey = "system",
            Name = "Tam Erişim",
            Description = "Tüm sayfalara erişim (sistem yönetimi hariç)",
            Permissions =
            [
                "dashboard", "alarms", "tickets", "security_panel", "network_blocking",
                "employee_activity", "package_management", "compliance_page", "compliance_trigger",
                "compliance_delete", "compliance_settings", "compliance_exemption", "windows_update", "windows_update_manage",
                "devices", "inventory", "software_licenses", "warranty_tracking", "device_credentials",
                "unattended_access", "remote_uninstall", "geofence_manage",
                "work_hours", "users", "departments", "reports", "audit_logs", "audit_logs_export", "sessions",
                "release_notes", "tools", "help_center",
                "notif_alarms", "notif_security", "notif_updates"
            ],
            IsSystem = true
        },
        new()
        {
            Id = "SYS-TECH",
            ScopeKey = "system",
            Name = "Teknisyen",
            Description = "Cihaz yönetimi, alarm takibi ve envanter görüntüleme",
            Permissions =
            [
                "dashboard", "alarms", "tickets", "security_panel", "package_management",
                "windows_update", "devices", "inventory", "software_licenses", "warranty_tracking",
                "device_credentials", "unattended_access", "help_center", "tools", "notif_alarms"
            ],
            IsSystem = true
        }
    ];

    public OrganizationModuleService()
    {
        foreach (var d in PersistentStoreHelper.Load<List<DepartmentRecord>>(DepartmentsFile) ?? []) _departments[d.Id] = d;
        foreach (var r in PersistentStoreHelper.Load<List<RoleRecord>>(RolesFile) ?? []) _customRoles[r.Id] = r;
        foreach (var o in PersistentStoreHelper.Load<List<LicenseOrderRecord>>(OrdersFile) ?? []) _orders[o.Id] = o;
        foreach (var a in PersistentStoreHelper.Load<List<OrganizationAddonRecord>>(AddonsFile) ?? []) _addons[a.Id] = a;
        foreach (var t in PersistentStoreHelper.Load<List<TrashArchiveItem>>(TrashFile) ?? []) _trash[t.Id] = t;
    }

    private static string NormalizeScope(string? scope) =>
        string.IsNullOrWhiteSpace(scope) ? "global" : scope.Trim();

    // --- Departments ---
    public IReadOnlyList<DepartmentRecord> ListDepartments(string? scope)
    {
        var list = _departments.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(d => string.Equals(d.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || d.ScopeKey == "global");
        }
        return list.OrderBy(d => d.Name).ToList();
    }

    public DepartmentRecord CreateDepartment(string? scope, DepartmentRecord input)
    {
        var rec = new DepartmentRecord
        {
            Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant(),
            ScopeKey = NormalizeScope(scope),
            Name = input.Name.Trim(),
            Description = (input.Description ?? string.Empty).Trim(),
            IsActive = input.IsActive,
            CreatedAtUtc = DateTime.UtcNow,
            UpdatedAtUtc = DateTime.UtcNow
        };
        _departments[rec.Id] = rec;
        PersistentStoreHelper.Save(DepartmentsFile, _departments.Values.ToList());
        return rec;
    }

    public DepartmentRecord? UpdateDepartment(string id, DepartmentRecord input)
    {
        if (!_departments.TryGetValue(id, out var existing)) return null;
        existing.Name = string.IsNullOrWhiteSpace(input.Name) ? existing.Name : input.Name.Trim();
        existing.Description = (input.Description ?? string.Empty).Trim();
        existing.IsActive = input.IsActive;
        existing.UpdatedAtUtc = DateTime.UtcNow;
        PersistentStoreHelper.Save(DepartmentsFile, _departments.Values.ToList());
        return existing;
    }

    public bool DeleteDepartment(string id)
    {
        if (!_departments.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(DepartmentsFile, _departments.Values.ToList());
        return true;
    }

    // --- Roles ---
    public IReadOnlyList<RoleRecord> ListRoles(string? scope)
    {
        var custom = _customRoles.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            custom = custom.Where(r => string.Equals(r.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || r.ScopeKey == "global");
        }

        return BuiltInSystemRoles
            .Concat(custom.OrderBy(r => r.Name))
            .OrderBy(r => r.Name)
            .ToList();
    }

    public RoleRecord CreateRole(string? scope, RoleRecord input)
    {
        var s = NormalizeScope(scope);
        if (input.IsDefault)
        {
            foreach (var r in _customRoles.Values.Where(x => string.Equals(x.ScopeKey, s, StringComparison.OrdinalIgnoreCase)))
                r.IsDefault = false;
        }

        var rec = new RoleRecord
        {
            Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant(),
            ScopeKey = s,
            Name = input.Name.Trim(),
            Description = (input.Description ?? string.Empty).Trim(),
            Permissions = input.Permissions?.Distinct(StringComparer.OrdinalIgnoreCase).ToList() ?? [],
            IsDefault = input.IsDefault,
            IsSystem = false,
            DepartmentScope = string.Equals(input.DepartmentScope, "selected", StringComparison.OrdinalIgnoreCase) ? "selected" : "all",
            DepartmentIds = input.DepartmentIds?.Distinct().ToList() ?? [],
            CreatedAtUtc = DateTime.UtcNow
        };
        _customRoles[rec.Id] = rec;
        PersistentStoreHelper.Save(RolesFile, _customRoles.Values.ToList());
        return rec;
    }

    public RoleRecord? UpdateRole(string id, RoleRecord input)
    {
        if (!_customRoles.TryGetValue(id, out var existing) || existing.IsSystem) return null;
        if (input.IsDefault)
        {
            foreach (var r in _customRoles.Values.Where(x => string.Equals(x.ScopeKey, existing.ScopeKey, StringComparison.OrdinalIgnoreCase)))
                r.IsDefault = false;
        }

        existing.Name = string.IsNullOrWhiteSpace(input.Name) ? existing.Name : input.Name.Trim();
        existing.Description = (input.Description ?? string.Empty).Trim();
        existing.Permissions = input.Permissions?.Distinct(StringComparer.OrdinalIgnoreCase).ToList() ?? [];
        existing.IsDefault = input.IsDefault;
        existing.DepartmentScope = string.Equals(input.DepartmentScope, "selected", StringComparison.OrdinalIgnoreCase) ? "selected" : "all";
        existing.DepartmentIds = input.DepartmentIds?.Distinct().ToList() ?? [];
        PersistentStoreHelper.Save(RolesFile, _customRoles.Values.ToList());
        return existing;
    }

    public bool DeleteRole(string id)
    {
        if (!_customRoles.TryGetValue(id, out var existing) || existing.IsSystem) return false;
        if (!_customRoles.TryRemove(id, out _)) return false;
        PersistentStoreHelper.Save(RolesFile, _customRoles.Values.ToList());
        return true;
    }

    // --- Orders & Add-ons ---
    public IReadOnlyList<LicenseOrderRecord> ListOrders(string? scope)
    {
        var list = _orders.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(o => string.Equals(o.ScopeKey, s, StringComparison.OrdinalIgnoreCase));
        }
        return list.OrderByDescending(o => o.CreatedAtUtc).ToList();
    }

    public LicenseOrderRecord AddOrder(string? scope, LicenseOrderRecord input, string createdBy)
    {
        var rec = new LicenseOrderRecord
        {
            Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant(),
            ScopeKey = NormalizeScope(scope),
            PlanTier = string.IsNullOrWhiteSpace(input.PlanTier) ? "Enterprise" : input.PlanTier.Trim(),
            BillingCycle = string.IsNullOrWhiteSpace(input.BillingCycle) ? "Yıllık" : input.BillingCycle.Trim(),
            Seats = input.Seats,
            UnitPriceUsd = input.UnitPriceUsd,
            TotalUsd = input.TotalUsd,
            OrderType = string.IsNullOrWhiteSpace(input.OrderType) ? "Koltuk Ekle" : input.OrderType.Trim(),
            AddonName = input.AddonName,
            Status = "Tamamlandı",
            CreatedBy = createdBy,
            CreatedAtUtc = DateTime.UtcNow
        };
        _orders[rec.Id] = rec;
        PersistentStoreHelper.Save(OrdersFile, _orders.Values.ToList());
        return rec;
    }

    public IReadOnlyList<OrganizationAddonRecord> ListAddons(string? scope)
    {
        var list = _addons.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(a => string.Equals(a.ScopeKey, s, StringComparison.OrdinalIgnoreCase));
        }
        return list.OrderByDescending(a => a.ActivatedAtUtc).ToList();
    }

    public OrganizationAddonRecord ActivateAddon(string? scope, string addonKey, string name, string description)
    {
        var s = NormalizeScope(scope);
        var existing = _addons.Values.FirstOrDefault(a =>
            string.Equals(a.ScopeKey, s, StringComparison.OrdinalIgnoreCase) &&
            string.Equals(a.AddonKey, addonKey, StringComparison.OrdinalIgnoreCase));
        if (existing is not null) return existing;

        var rec = new OrganizationAddonRecord
        {
            Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant(),
            ScopeKey = s,
            AddonKey = addonKey,
            Name = name,
            Description = description,
            ActivatedAtUtc = DateTime.UtcNow
        };
        _addons[rec.Id] = rec;
        PersistentStoreHelper.Save(AddonsFile, _addons.Values.ToList());
        return rec;
    }

    // --- Unified 30-Day Trash Archive ---
    public TrashArchiveItem ArchiveToTrash(TrashArchiveItem item)
    {
        item.Id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        item.DeletedAtUtc = DateTime.UtcNow;
        _trash[item.Id] = item;
        PersistentStoreHelper.Save(TrashFile, _trash.Values.ToList());
        return item;
    }

    public IReadOnlyList<TrashArchiveItem> ListTrash(string? scope, string? entityType = null)
    {
        var cutoff = DateTime.UtcNow.AddDays(-30);
        var expiredIds = _trash.Values.Where(t => t.DeletedAtUtc < cutoff).Select(t => t.Id).ToList();
        if (expiredIds.Count > 0)
        {
            foreach (var eid in expiredIds) _trash.TryRemove(eid, out _);
            PersistentStoreHelper.Save(TrashFile, _trash.Values.ToList());
        }

        var list = _trash.Values.AsEnumerable();
        if (!string.IsNullOrWhiteSpace(scope))
        {
            var s = NormalizeScope(scope);
            list = list.Where(t => string.Equals(t.ScopeKey, s, StringComparison.OrdinalIgnoreCase) || t.ScopeKey == "global");
        }
        if (!string.IsNullOrWhiteSpace(entityType))
        {
            list = list.Where(t => string.Equals(t.EntityType, entityType, StringComparison.OrdinalIgnoreCase));
        }
        return list.OrderByDescending(t => t.DeletedAtUtc).ToList();
    }

    public TrashArchiveItem? TakeTrashItem(string id)
    {
        if (!_trash.TryRemove(id, out var item)) return null;
        PersistentStoreHelper.Save(TrashFile, _trash.Values.ToList());
        return item;
    }
}
