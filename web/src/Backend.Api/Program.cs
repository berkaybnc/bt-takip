using Backend.Api.Hubs;
using Backend.Api.Services;
using Microsoft.AspNetCore.SignalR;
using Shared.Contracts.Hubs;
using Shared.Contracts.Models;

var builder = WebApplication.CreateBuilder(args);

builder.WebHost.ConfigureKestrel(options =>
{
    options.Limits.MaxRequestBodySize = 250 * 1024 * 1024; // 250 MB for installer uploads
});

builder.Services.AddSingleton<AuthService>();
builder.Services.AddSingleton<AlertEngine>();
builder.Services.AddSingleton<TenantLicenseService>();
builder.Services.AddSingleton<DeviceStore>();
builder.Services.AddSingleton<RemoteSessionManager>();
builder.Services.AddSingleton<CredentialVaultService>();
builder.Services.AddSingleton<AssetManagementService>();
builder.Services.AddSingleton<EnterpriseSecurityService>();
builder.Services.AddSingleton<AgentSettingsService>();
builder.Services.AddSingleton<GeoLocationService>();
builder.Services.AddSingleton<EmployeeActivityService>();
builder.Services.AddSingleton<OperationsStoreService>();

builder.Services.AddSignalR(options =>
{
    options.MaximumReceiveMessageSize = 10 * 1024 * 1024;
    options.EnableDetailedErrors = true;
});

var corsOriginsRaw = Environment.GetEnvironmentVariable("CORS_ORIGINS");
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
    {
        policy.AllowAnyHeader().AllowAnyMethod().AllowCredentials();
        if (string.IsNullOrWhiteSpace(corsOriginsRaw) || corsOriginsRaw == "*")
            policy.SetIsOriginAllowed(_ => true);
        else
            policy.WithOrigins(corsOriginsRaw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries));
    });
});

var app = builder.Build();
app.UseCors();

static (AuthUserDto? User, string? EffectiveToken) ResolveScope(HttpContext ctx, AuthService auth, string? requestedToken = null)
{
    var header = ctx.Request.Headers.Authorization.FirstOrDefault()
                 ?? ctx.Request.Query["authToken"].FirstOrDefault();
    var user = auth.ValidateToken(header);
    if (user is null) return (null, null);

    // CompanyAdmin is ALWAYS strictly locked to their own company's CustomerToken
    var effectiveToken = string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
        ? (string.IsNullOrWhiteSpace(requestedToken) ? null : requestedToken.Trim())
        : user.CustomerToken;

    return (user, effectiveToken);
}

// --- Health & Auth ---
app.MapGet("/api/health", () => Results.Ok(new
{
    status = "ok",
    service = "BT-Takip.Backend",
    timestampUtc = DateTime.UtcNow
}));

app.MapPost("/api/auth/login", (LoginRequestDto req, AuthService auth) =>
{
    var result = auth.Authenticate(req.Email, req.Password);
    return result is null
        ? Results.Unauthorized()
        : Results.Ok(new { token = result.Value.Token, user = result.Value.User });
});

app.MapGet("/api/auth/me", (HttpContext ctx, AuthService auth) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(user);
});

// --- Users & Invitations Management (Tenant-Scoped) ---
app.MapGet("/api/users", (HttpContext ctx, string? customerToken, AuthService auth) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(auth.ListUsers(scope));
});

app.MapPost("/api/users", (HttpContext ctx, CreateUserRequestDto req, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, scope) = ResolveScope(ctx, auth, req.CustomerToken);
    if (user is null) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(req.Email) || string.IsNullOrWhiteSpace(req.Password))
        return Results.BadRequest(new { error = "E-posta ve şifre zorunludur." });

    var targetToken = string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
        ? req.CustomerToken?.Trim()
        : scope;
    var org = !string.IsNullOrWhiteSpace(targetToken) ? tenants.FindByToken(targetToken) : null;
    var fullName = $"{req.FirstName} {req.LastName}".Trim();

    var created = auth.RegisterUser(new AuthUserDto
    {
        Email = req.Email.Trim(),
        FullName = string.IsNullOrWhiteSpace(fullName) ? req.Email.Trim() : fullName,
        Role = string.IsNullOrWhiteSpace(targetToken) && string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
            ? "SuperAdmin"
            : "CompanyAdmin",
        SystemRole = string.IsNullOrWhiteSpace(req.SystemRole) ? "Rol Yok" : req.SystemRole.Trim(),
        OrgId = org?.Id ?? user.OrgId,
        OrgName = org?.Name ?? (string.IsNullOrWhiteSpace(targetToken) ? "Medicom Bilişim" : targetToken),
        OrgType = org?.RoleType == "Provider" ? "Sağlayıcı" : "Müşteri",
        CustomerToken = org?.CustomerToken ?? targetToken,
        Status = req.IsActive ? "Aktif" : "Pasif",
        Country = req.Country?.Trim() ?? string.Empty,
        City = req.City?.Trim() ?? string.Empty,
        District = req.District?.Trim() ?? string.Empty,
        CreatedAtUtc = DateTime.UtcNow
    }, req.Password.Trim());

    return Results.Created($"/api/users/{created.Id}", created);
});

app.MapPut("/api/users/{id}", (string id, HttpContext ctx, UpdateUserRequestDto req, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var target = auth.FindById(id);
    if (target is null) return Results.NotFound();
    if (!string.IsNullOrWhiteSpace(scope) && target.CustomerToken != scope) return Results.Forbid();

    var targetToken = string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
        ? (string.IsNullOrWhiteSpace(req.CustomerToken) ? target.CustomerToken : req.CustomerToken.Trim())
        : scope;
    var org = !string.IsNullOrWhiteSpace(targetToken) ? tenants.FindByToken(targetToken) : null;

    var updated = auth.UpdateUser(id, req, org?.Id, org?.Name, org?.CustomerToken ?? targetToken);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

app.MapDelete("/api/users/{id}", (string id, HttpContext ctx, AuthService auth) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var target = auth.FindById(id);
    if (target is null) return Results.NotFound();
    if (!string.IsNullOrWhiteSpace(scope) && target.CustomerToken != scope) return Results.Forbid();
    if (target.Id == user.Id || target.Id == "USR-ROOT")
        return Results.BadRequest(new { error = "Kendi hesabınız veya ana Süper Admin hesabı silinemez." });

    var deleted = auth.SetUserStatus(id, "Silindi");
    return deleted is null ? Results.NotFound() : Results.Ok(deleted);
});

app.MapPost("/api/users/{id}/restore", (string id, HttpContext ctx, AuthService auth) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var target = auth.FindById(id);
    if (target is null) return Results.NotFound();
    if (!string.IsNullOrWhiteSpace(scope) && target.CustomerToken != scope) return Results.Forbid();

    var restored = auth.SetUserStatus(id, "Aktif");
    return restored is null ? Results.NotFound() : Results.Ok(restored);
});

app.MapGet("/api/invitations", (HttpContext ctx, string? customerToken, AuthService auth) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(auth.ListInvitations(scope));
});

app.MapPost("/api/invitations", (HttpContext ctx, CreateInvitationRequestDto req, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, scope) = ResolveScope(ctx, auth, req.CustomerToken);
    if (user is null) return Results.Unauthorized();
    var targetToken = string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
        ? (req.CustomerToken?.Trim() ?? scope)
        : scope;
    var org = !string.IsNullOrWhiteSpace(targetToken) ? tenants.FindByToken(targetToken) : null;

    var inv = auth.CreateInvitation(new UserInvitationDto
    {
        Kind = req.Kind == "public" ? "public" : "single",
        Email = string.IsNullOrWhiteSpace(req.Email) ? null : req.Email.Trim(),
        SystemRole = string.IsNullOrWhiteSpace(req.SystemRole) ? "Rol Yok" : req.SystemRole.Trim(),
        CustomerToken = org?.CustomerToken ?? targetToken,
        OrgName = org?.Name ?? user.OrgName ?? "Medicom Bilişim",
        MaxUses = req.Kind == "public" ? (req.Unlimited ? null : Math.Max(1, req.MaxUses ?? 10)) : 1,
        CreatedBy = user.Email,
        CreatedAtUtc = DateTime.UtcNow
    });

    return Results.Created($"/api/invitations/{inv.Id}", inv);
});

app.MapDelete("/api/invitations/{id}", (string id, HttpContext ctx, AuthService auth) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return auth.DeleteInvitation(id) ? Results.NoContent() : Results.NotFound();
});

// --- Multi-Tenant Companies (SuperAdmin creates companies + company admin logins) ---
app.MapGet("/api/organizations", (HttpContext ctx, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, effectiveToken) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();

    var all = tenants.GetOrganizations();
    var visible = string.IsNullOrWhiteSpace(effectiveToken)
        ? all
        : all.Where(o => o.CustomerToken == effectiveToken).ToList();
    return Results.Ok(visible);
});

app.MapPost("/api/organizations/with-admin", (
    HttpContext ctx,
    CreateCompanyWithAdminDto req,
    AuthService auth,
    TenantLicenseService tenants) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase))
        return Results.Forbid();

    var org = tenants.CreateOrganization(new OrganizationDto
    {
        Name = req.CompanyName.Trim(),
        RoleType = "Customer",
        PlanTier = req.PlanTier,
        MaxDevices = req.MaxDevices > 0 ? req.MaxDevices : 25
    });

    var companyAdmin = auth.RegisterUser(new AuthUserDto
    {
        Email = req.AdminEmail.Trim(),
        FullName = string.IsNullOrWhiteSpace(req.AdminFullName) ? $"{org.Name} Yöneticisi" : req.AdminFullName.Trim(),
        Role = "CompanyAdmin",
        OrgId = org.Id,
        OrgName = org.Name,
        CustomerToken = org.CustomerToken
    }, req.AdminPassword);

    return Results.Created($"/api/organizations/{org.Id}", new { organization = org, adminUser = companyAdmin });
});

// --- Devices (Strictly Tenant-Scoped) ---
app.MapGet("/api/devices", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(store.GetDeviceSummaries(scope));
});

app.MapGet("/api/activity", (HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(store.GetActivityHistory());
});

app.MapGet("/api/devices/{deviceId}", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var device = store.GetDevice(deviceId, scope);
    return device is null ? Results.NotFound() : Results.Ok(device);
});

app.MapGet("/api/devices/{deviceId}/history", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    return Results.Ok(store.GetDeviceHistory(deviceId));
});

app.MapGet("/api/performance/overview", (HttpContext ctx, string? customerToken, int? hours, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var windowHours = hours is > 0 and <= 168 ? hours.Value : 24;
    var cutoff = DateTime.UtcNow.AddHours(-windowHours);
    var devices = store.GetDeviceSummaries(scope);

    var series = devices.Select(d =>
    {
        var rawHist = store.GetDeviceHistory(d.DeviceId);
        var filtered = rawHist.Where(p => p.TimestampUtc >= cutoff).ToList();
        if (filtered.Count == 0 && rawHist.Count > 0) filtered = rawHist.TakeLast(20).ToList();

        var activeNic = d.LatestInventory?.NetworkInterfaces
            .FirstOrDefault(n => string.Equals(n.Status, "Up", StringComparison.OrdinalIgnoreCase) && !n.IpAddress.StartsWith("169.254."))
            ?? d.LatestInventory?.NetworkInterfaces.FirstOrDefault();
        var totalTrafficMb = activeNic is not null ? activeNic.BytesSentMb + activeNic.BytesReceivedMb : 0;
        var approxMbps = d.UptimeSeconds > 0 && totalTrafficMb > 0
            ? Math.Round((totalTrafficMb * 8.0) / Math.Max(60, d.UptimeSeconds), 2)
            : 0;

        var points = filtered.Count > 0
            ? filtered.Select(p => new
            {
                p.TimestampUtc,
                p.CpuUsagePercent,
                p.RamUsagePercent,
                p.DiskUsagePercent,
                NetworkMbps = approxMbps
            }).ToList()
            : new[]
            {
                new
                {
                    TimestampUtc = d.LastSeenUtc,
                    d.CpuUsagePercent,
                    d.RamUsagePercent,
                    d.DiskUsagePercent,
                    NetworkMbps = approxMbps
                }
            }.ToList();

        return new
        {
            d.DeviceId,
            d.Hostname,
            d.IsOnline,
            NetworkMbps = approxMbps,
            Points = points
        };
    }).ToList();

    var topProcesses = devices
        .SelectMany(d => (store.GetDeviceMonitoring(d.DeviceId)?.TopProcesses ?? [])
            .Select(p => new
            {
                d.DeviceId,
                d.Hostname,
                p.Pid,
                p.Name,
                CpuPercent = 0.0,
                p.MemoryMb,
                p.Status
            }))
        .OrderByDescending(p => p.MemoryMb)
        .Take(30)
        .ToList();

    var avgCpu = devices.Count > 0 ? Math.Round(devices.Average(d => d.CpuUsagePercent), 1) : 0;
    var avgRam = devices.Count > 0 ? Math.Round(devices.Average(d => d.RamUsagePercent), 1) : 0;
    var avgDisk = devices.Count > 0 ? Math.Round(devices.Average(d => d.DiskUsagePercent), 1) : 0;
    var avgNetworkMbps = series.Count > 0 ? Math.Round(series.Average(s => s.NetworkMbps), 2) : 0;

    return Results.Ok(new
    {
        windowHours,
        deviceCount = devices.Count,
        avgCpu,
        avgRam,
        avgDisk,
        avgNetworkMbps,
        series,
        topProcesses
    });
});

app.MapGet("/api/devices/{deviceId}/monitoring", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    var mon = store.GetDeviceMonitoring(deviceId);
    return mon is null ? Results.NotFound() : Results.Ok(mon);
});

app.MapPatch("/api/devices/{deviceId}/meta", (string deviceId, DeviceMetaUpdateDto meta, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    var updated = store.UpdateDeviceMeta(deviceId, meta);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

app.MapPatch("/api/devices/{deviceId}/company", (string deviceId, DeviceCompanyAssignDto body, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)) return Results.Forbid();
    var updated = store.AssignCompany(deviceId, body.CustomerToken ?? string.Empty);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

// --- Agent Security & Behavior Settings (Per-Tenant Persisted) ---
app.MapGet("/api/agent-settings", (HttpContext ctx, string? customerToken, AuthService auth, AgentSettingsService settings) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(settings.GetSettings(scope));
});

app.MapPut("/api/agent-settings", (HttpContext ctx, string? customerToken, AgentSettingsUpdateDto body, AuthService auth, AgentSettingsService settings) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(settings.UpdateSettings(scope, body));
});

app.MapPost("/api/agent-settings/uninstall-password", (HttpContext ctx, string? customerToken, UninstallPasswordRequestDto body, AuthService auth, AgentSettingsService settings) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(settings.SetUninstallPassword(scope, body.Password));
});

// --- Employee Activity (Bugün, Kişiler, Trendler, Uygulamalar) ---
app.MapGet("/api/employee-activity/overview", (HttpContext ctx, string? customerToken, int? days, string? department, AuthService auth, EmployeeActivityService activity) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(activity.GetOverview(scope, days ?? 7, department));
});

app.MapPut("/api/employee-activity/app-rule", (HttpContext ctx, string? customerToken, AppRuleUpsertDto body, AuthService auth, EmployeeActivityService activity) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(activity.UpsertAppRule(scope, body));
});

// --- CVSS Preferences, Network Ops, Software Deployment, Desk Unattended ---
app.MapGet("/api/cvss/preferences", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetCvssPrefs(scope));
});

app.MapPut("/api/cvss/preferences", (HttpContext ctx, string? customerToken, CvssPreferencesRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.SaveCvssPrefs(scope, body));
});

app.MapPost("/api/cvss/overrides", (HttpContext ctx, string? customerToken, CvssOverrideRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddCvssOverride(scope, body));
});

app.MapDelete("/api/cvss/overrides/{id}", (string id, HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.RemoveCvssOverride(scope, id));
});

app.MapPost("/api/cvss/accepted-risks", (HttpContext ctx, string? customerToken, CvssAcceptedRiskRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddAcceptedRisk(scope, body));
});

app.MapDelete("/api/cvss/accepted-risks/{id}", (string id, HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.RemoveAcceptedRisk(scope, id));
});

app.MapGet("/api/network/snmp-credentials", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetSnmpCreds(scope));
});
app.MapPost("/api/network/snmp-credentials", (HttpContext ctx, string? customerToken, SnmpCredentialRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddSnmpCred(scope, body));
});
app.MapDelete("/api/network/snmp-credentials/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeleteSnmpCred(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/network/block-rules", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetBlockRules(scope));
});
app.MapPost("/api/network/block-rules", (HttpContext ctx, string? customerToken, NetworkBlockRuleRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddBlockRule(scope, body));
});
app.MapDelete("/api/network/block-rules/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeleteBlockRule(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/software/packages", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetPackages(scope));
});
app.MapPost("/api/software/packages", (HttpContext ctx, string? customerToken, SoftwarePackageRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddPackage(scope, body));
});
app.MapDelete("/api/software/packages/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeletePackage(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/software/deployments", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetDeployments(scope));
});
app.MapPost("/api/software/deployments", (HttpContext ctx, string? customerToken, PackageDeploymentRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    body.CreatedBy = user.Email;
    return Results.Ok(ops.AddDeployment(scope, body));
});

app.MapGet("/api/software/maintenance-windows", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetMaintWindows(scope));
});
app.MapPost("/api/software/maintenance-windows", (HttpContext ctx, string? customerToken, MaintenanceWindowRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddMaintWindow(scope, body));
});
app.MapDelete("/api/software/maintenance-windows/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeleteMaintWindow(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/software/smart-groups", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetSmartGroups(scope));
});
app.MapPost("/api/software/smart-groups", (HttpContext ctx, string? customerToken, SmartGroupRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.AddSmartGroup(scope, body));
});
app.MapDelete("/api/software/smart-groups/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeleteSmartGroup(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/software/bundles", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetBundles(scope));
});
app.MapPost("/api/software/bundles", (HttpContext ctx, string? customerToken, PackageBundleRecord body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    body.CreatedBy = user.Email;
    return Results.Ok(ops.AddBundle(scope, body));
});
app.MapDelete("/api/software/bundles/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeleteBundle(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/desk/unattended", (HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetDeskUnattendedFlags());
});
app.MapPut("/api/desk/unattended/{key}", (string key, HttpContext ctx, DeskUnattendedToggleDto body, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(new { key, enabled = ops.SetDeskUnattended(key, body.Enabled) });
});

app.MapPost("/api/devices/{deviceId}/refresh", async (
    string deviceId,
    HttpContext ctx,
    AuthService auth,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var device = store.GetDevice(deviceId, scope);
    if (device is null || !device.IsOnline)
        return Results.NotFound(new { error = "Cihaz çevrimdışı veya yetkiniz yok." });

    var connId = store.FindConnectionByRemoteId(device.RemoteId, scope);
    if (connId is not null)
        await hub.Clients.Client(connId).RequestInventoryRefresh();

    return Results.Accepted();
});

// --- Remote Desk (Strictly Tenant-Scoped) ---
app.MapGet("/api/remote/sessions", (HttpContext ctx, AuthService auth, RemoteSessionManager sessions) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(sessions.GetActiveSessions());
});

app.MapPost("/api/remote/connect", async (
    RemoteSessionRequestDto request,
    HttpContext ctx,
    AuthService auth,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();

    var targetConn = store.FindConnectionByRemoteId(request.TargetRemoteId, scope);
    if (targetConn is null)
        return Results.NotFound(new { error = "Hedef cihaz çevrimdışı veya firmanıza ait değil." });

    await hub.Clients.Client(targetConn).StartRemoteSession(request);
    return Results.Ok(new
    {
        sessionId = request.SessionId,
        targetRemoteId = request.TargetRemoteId,
        status = "signaling_dispatched"
    });
});

// --- Alerts & Security (Tenant-Scoped by visible devices) ---
app.MapGet("/api/alerts", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store, AlertEngine alerts) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    var visibleIds = store.GetDeviceSummaries(scope).Select(d => d.DeviceId).ToHashSet();
    var list = string.IsNullOrWhiteSpace(scope)
        ? alerts.GetAlerts()
        : alerts.GetAlerts().Where(a => visibleIds.Contains(a.DeviceId)).ToList();
    return Results.Ok(list);
});

app.MapGet("/api/alert-rules", (HttpContext ctx, AuthService auth, AlertEngine alerts) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(alerts.GetRules());
});

app.MapPost("/api/alert-rules", (AlertRuleConfigDto rule, HttpContext ctx, AuthService auth, AlertEngine alerts) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(alerts.UpsertRule(rule));
});

app.MapDelete("/api/alert-rules/{id}", (string id, HttpContext ctx, AuthService auth, AlertEngine alerts) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return alerts.DeleteRule(id) ? Results.NoContent() : Results.NotFound();
});

app.MapGet("/api/security/events", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store, AlertEngine alerts) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    var visibleIds = store.GetDeviceSummaries(scope).Select(d => d.DeviceId).ToHashSet();
    var list = string.IsNullOrWhiteSpace(scope)
        ? alerts.GetSecurityEvents()
        : alerts.GetSecurityEvents().Where(e => visibleIds.Contains(e.DeviceId)).ToList();
    return Results.Ok(list);
});

app.MapGet("/api/compliance/cve/{deviceId}", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, EnterpriseSecurityService sec) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var device = store.GetDevice(deviceId, scope);
    return device is null ? Results.NotFound() : Results.Ok(sec.EvaluateCompliance(device));
});

// --- Tickets, Assets, Warranties, Licenses, Vault ---
app.MapGet("/api/tickets", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(scope)) return Results.Ok(store.GetTickets());
    var visibleIds = store.GetDeviceSummaries(scope).Select(d => d.DeviceId).ToHashSet();
    return Results.Ok(store.GetTickets().Where(t => string.IsNullOrWhiteSpace(t.DeviceId) || visibleIds.Contains(t.DeviceId)).ToList());
});

app.MapPost("/api/tickets", (TicketDto ticket, DeviceStore store) =>
{
    var created = store.AddTicket(ticket);
    return Results.Created($"/api/tickets/{created.Id}", created);
});

app.MapPatch("/api/tickets/{id}/status", (string id, TicketStatusUpdateDto body, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var updated = store.UpdateTicketStatus(id, body.Status);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

app.MapGet("/api/assets", (bool? deleted, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(assets.GetAssets(deleted == true));
});

app.MapPost("/api/assets", (ManualAssetDto asset, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var created = assets.AddAsset(asset);
    return Results.Created($"/api/assets/{created.Id}", created);
});

app.MapDelete("/api/assets/{id}", (string id, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return assets.SoftDeleteAsset(id) ? Results.NoContent() : Results.NotFound();
});

app.MapPost("/api/assets/{id}/restore", (string id, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return assets.RestoreAsset(id) ? Results.Ok(new { restored = true }) : Results.NotFound();
});

app.MapGet("/api/assets/{id}/label.svg", (string id, AssetManagementService assets) =>
{
    var svg = assets.GenerateAssetLabelSvg(id);
    return svg is null ? Results.NotFound() : Results.Content(svg, "image/svg+xml");
});

app.MapGet("/api/warranties", (HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(assets.GetWarranties());
});

app.MapPost("/api/warranties", (WarrantyRecordDto w, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(assets.AddWarranty(w));
});

app.MapDelete("/api/warranties/{id}", (string id, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (assets.DeleteWarranty(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/licenses", (HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(assets.GetLicenses());
});

app.MapPost("/api/licenses", (SoftwareLicenseDto lic, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(assets.AddLicense(lic));
});

app.MapDelete("/api/licenses/{id}", (string id, HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (assets.DeleteLicense(id) ? Results.NoContent() : Results.NotFound());
});

app.MapGet("/api/vault", (HttpContext ctx, AuthService auth, CredentialVaultService vault) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(vault.ListCredentials());
});

app.MapPost("/api/vault", (CreateCredentialRequestDto req, HttpContext ctx, AuthService auth, CredentialVaultService vault) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(vault.AddCredential(req));
});

app.MapDelete("/api/vault/{id}", (string id, HttpContext ctx, AuthService auth, CredentialVaultService vault) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (vault.DeleteCredential(id) ? Results.NoContent() : Results.NotFound());
});

app.MapPost("/api/vault/{id}/reveal", (string id, HttpContext ctx, AuthService auth, CredentialVaultService vault) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var revealed = vault.RevealSecret(id, user.Email);
    return revealed is null ? Results.NotFound() : Results.Ok(new { revealed.Value.Summary, secret = revealed.Value.PlainSecret });
});

// --- CSV Reports (Tenant-Scoped) ---
app.MapGet("/api/reports/devices.csv", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store, AssetManagementService assets) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.File(assets.ExportDevicesCsv(store.GetDeviceSummaries(scope)), "text/csv", "cihaz-envanteri.csv");
});

app.MapGet("/api/reports/warranties.csv", (HttpContext ctx, AuthService auth, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return Results.File(assets.ExportWarrantiesCsv(), "text/csv", "garanti-raporu.csv");
});

// --- Plans & Downloads ---
app.MapGet("/api/plans", (TenantLicenseService tenants) => Results.Ok(tenants.PlanMatrix));

var releasesDir = Environment.GetEnvironmentVariable("RELEASES_DIR")
                  ?? Path.Combine(AppContext.BaseDirectory, "releases");
Directory.CreateDirectory(releasesDir);

app.MapGet("/api/downloads/manifest", () =>
{
    var platforms = new[]
    {
        new { id = "win-x64", label = "Windows (64-bit) — Masaüstü & Desk", fileName = "ITPlatform-Desktop-win-x64.zip" },
        new { id = "win-x64-agent", label = "Windows (64-bit) — Sadece Ajan (Servis)", fileName = "ITPlatform-Agent-win-x64.zip" },
        new { id = "osx-arm64", label = "macOS (Apple Silicon M-Serisi) — Ajan Servisi", fileName = "ITPlatform-Agent-osx-arm64.zip" },
        new { id = "osx-x64", label = "macOS (Intel) — Ajan Servisi", fileName = "ITPlatform-Agent-osx-x64.zip" },
        new { id = "linux-x64", label = "Linux (64-bit / Ubuntu, Debian, Pardus) — Ajan Servisi", fileName = "ITPlatform-Agent-linux-x64.zip" }
    };

    var items = platforms.Select(p =>
    {
        var fullPath = Path.Combine(releasesDir, p.fileName);
        var localExists = File.Exists(fullPath);
        return new
        {
            p.id,
            p.label,
            p.fileName,
            available = localExists,
            sizeBytes = localExists ? new FileInfo(fullPath).Length : 0L,
            downloadUrl = $"/api/downloads/{p.id}"
        };
    });

    return Results.Ok(new { version = "1.1.0", items });
});

static string? ResolveReleaseFileName(string platform) => platform switch
{
    "win-x64" => "ITPlatform-Desktop-win-x64.zip",
    "win-x64-agent" => "ITPlatform-Agent-win-x64.zip",
    "osx-arm64" => "ITPlatform-Agent-osx-arm64.zip",
    "osx-x64" => "ITPlatform-Agent-osx-x64.zip",
    "linux-x64" => "ITPlatform-Agent-linux-x64.zip",
    _ => null
};

static string ResolvePublicServerUrl(HttpContext ctx)
{
    var publicUrl = Environment.GetEnvironmentVariable("PUBLIC_API_URL");
    if (!string.IsNullOrWhiteSpace(publicUrl)) return publicUrl.Trim();
    var forwardedHost = ctx.Request.Headers["X-Forwarded-Host"].FirstOrDefault();
    var forwardedProto = ctx.Request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? "https";
    var rawHost = !string.IsNullOrWhiteSpace(forwardedHost) ? forwardedHost : ctx.Request.Host.ToString();
    return rawHost.Contains("localhost", StringComparison.OrdinalIgnoreCase) ||
           rawHost.StartsWith("backend", StringComparison.OrdinalIgnoreCase)
        ? "https://envanter.medicom.net.tr"
        : $"{forwardedProto}://{rawHost}";
}

app.MapGet("/api/downloads/{platform}", async (string platform, string? token, HttpContext ctx) =>
{
    var fileName = ResolveReleaseFileName(platform);
    if (fileName is null) return Results.BadRequest();
    var fullPath = Path.Combine(releasesDir, fileName);
    if (!File.Exists(fullPath))
        return Results.NotFound(new { error = $"'{fileName}' henüz sunucuya yüklenmedi. Süper Admin olarak 'Paket Yükle' ile yükleyebilirsiniz." });

    // If a customer token is provided and this is a .zip package, inject agent-config.json directly inside the ZIP!
    if (!string.IsNullOrWhiteSpace(token) && fileName.EndsWith(".zip", StringComparison.OrdinalIgnoreCase))
    {
        var tempZip = Path.Combine(Path.GetTempPath(), $"bttakip-{Guid.NewGuid():N}.zip");
        File.Copy(fullPath, tempZip, overwrite: true);
        try
        {
            var configJson = System.Text.Json.JsonSerializer.Serialize(new
            {
                ServerUrl = ResolvePublicServerUrl(ctx),
                CustomerToken = token.Trim(),
                AutoConnect = true
            }, new System.Text.Json.JsonSerializerOptions { WriteIndented = true });

            using (var archive = System.IO.Compression.ZipFile.Open(tempZip, System.IO.Compression.ZipArchiveMode.Update))
            {
                archive.GetEntry("agent-config.json")?.Delete();
                var entry = archive.CreateEntry("agent-config.json");
                await using var writer = new StreamWriter(entry.Open(), System.Text.Encoding.UTF8);
                await writer.WriteAsync(configJson);
            }

            var bytes = await File.ReadAllBytesAsync(tempZip);
            return Results.File(bytes, "application/zip", fileName);
        }
        finally
        {
            try { File.Delete(tempZip); } catch { }
        }
    }

    return Results.File(fullPath, "application/octet-stream", fileName);
});

app.MapPost("/api/downloads/upload/{platform}", async (string platform, HttpContext ctx, AuthService auth) =>
{
    var deployKeyEnv = Environment.GetEnvironmentVariable("DEPLOY_UPLOAD_KEY");
    var deployKeyHeader = ctx.Request.Headers["X-Deploy-Key"].FirstOrDefault();
    var authorizedByDeployKey = !string.IsNullOrWhiteSpace(deployKeyEnv) &&
                                !string.IsNullOrWhiteSpace(deployKeyHeader) &&
                                System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
                                    System.Text.Encoding.UTF8.GetBytes(deployKeyEnv.Trim()),
                                    System.Text.Encoding.UTF8.GetBytes(deployKeyHeader.Trim()));

    if (!authorizedByDeployKey)
    {
        var (user, _) = ResolveScope(ctx, auth);
        if (user is null) return Results.Unauthorized();
        if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase))
            return Results.Forbid();
    }

    var fileName = ResolveReleaseFileName(platform);
    if (fileName is null) return Results.BadRequest(new { error = "Geçersiz platform." });

    var fullPath = Path.Combine(releasesDir, fileName);
    var chunkIndexStr = ctx.Request.Query["chunkIndex"].FirstOrDefault();
    var totalChunksStr = ctx.Request.Query["totalChunks"].FirstOrDefault();

    if (int.TryParse(chunkIndexStr, out var chunkIndex) && int.TryParse(totalChunksStr, out var totalChunks) && totalChunks > 0)
    {
        var partPath = $"{fullPath}.part";
        var mode = chunkIndex == 0 ? FileMode.Create : FileMode.Append;
        await using (var fs = new FileStream(partPath, mode, FileAccess.Write, FileShare.None))
        {
            await ctx.Request.Body.CopyToAsync(fs);
            await fs.FlushAsync();
        }

        if (chunkIndex + 1 >= totalChunks)
        {
            File.Move(partPath, fullPath, overwrite: true);
            return Results.Ok(new { uploaded = true, completed = true, fileName, sizeBytes = new FileInfo(fullPath).Length });
        }

        return Results.Ok(new { uploaded = true, completed = false, chunkIndex, totalChunks });
    }

    await using (var fs = File.Create(fullPath))
    {
        await ctx.Request.Body.CopyToAsync(fs);
        await fs.FlushAsync();
    }

    return Results.Ok(new { uploaded = true, completed = true, fileName, sizeBytes = new FileInfo(fullPath).Length });
});

app.MapGet("/api/downloads/config", (string? token, HttpContext ctx) =>
{
    var forwardedHost = ctx.Request.Headers["X-Forwarded-Host"].FirstOrDefault();
    var forwardedProto = ctx.Request.Headers["X-Forwarded-Proto"].FirstOrDefault() ?? "https";
    var rawHost = !string.IsNullOrWhiteSpace(forwardedHost) ? forwardedHost : ctx.Request.Host.ToString();
    var publicUrl = Environment.GetEnvironmentVariable("PUBLIC_API_URL");
    if (string.IsNullOrWhiteSpace(publicUrl))
    {
        publicUrl = rawHost.Contains("localhost", StringComparison.OrdinalIgnoreCase) ||
                    rawHost.StartsWith("backend", StringComparison.OrdinalIgnoreCase)
            ? "https://envanter.medicom.net.tr"
            : $"{forwardedProto}://{rawHost}";
    }

    var configJson = System.Text.Json.JsonSerializer.Serialize(new
    {
        ServerUrl = publicUrl,
        CustomerToken = string.IsNullOrWhiteSpace(token) ? "" : token.Trim(),
        AutoConnect = true
    }, new System.Text.Json.JsonSerializerOptions { WriteIndented = true });

    return Results.File(System.Text.Encoding.UTF8.GetBytes(configJson), "application/json", "agent-config.json");
});

app.MapHub<AgentHub>("/hubs/agent");

app.Run("http://0.0.0.0:5100");

public sealed record DeviceCompanyAssignDto(string? CustomerToken);
public sealed record DeskUnattendedToggleDto(bool Enabled);
