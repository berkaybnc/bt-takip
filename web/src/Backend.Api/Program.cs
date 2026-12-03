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
builder.Services.AddSingleton<CveCatalogService>();
builder.Services.AddSingleton<EnterpriseSecurityService>();
builder.Services.AddHostedService<CveCatalogRefreshBackgroundService>();
builder.Services.AddSingleton<AgentSettingsService>();
builder.Services.AddSingleton<GeoLocationService>();
builder.Services.AddSingleton<EmployeeActivityService>();
builder.Services.AddSingleton<OperationsStoreService>();
builder.Services.AddSingleton<OrganizationModuleService>();
builder.Services.AddSingleton<SystemModuleService>();
builder.Services.AddSingleton<EmailAndSchedulerService>();
builder.Services.AddHostedService<ScheduledReportBackgroundService>();
builder.Services.AddHostedService<SnmpPollingBackgroundService>();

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

// One-time full factory reset: remove all devices, organizations, and non-SuperAdmin users, keeping only USR-ROOT SuperAdmin
{
    var dataDir = Environment.GetEnvironmentVariable("DATA_DIR") ?? "/app/data";
    Directory.CreateDirectory(dataDir);
    var resetMarker = Path.Combine(dataDir, ".reset-full-factory-v2.done");
    if (!File.Exists(resetMarker))
    {
        var authSvc = app.Services.GetRequiredService<AuthService>();
        var tenantSvc = app.Services.GetRequiredService<TenantLicenseService>();
        var devStore = app.Services.GetRequiredService<DeviceStore>();

        devStore.ClearAllDevices();
        tenantSvc.ClearAllOrganizations();
        authSvc.ResetToSuperAdminOnly();

        foreach (var staleFile in new[] { "speedtests.json", "alert-rules.json", "audit-logs.json" })
        {
            try
            {
                var p = Path.Combine(dataDir, staleFile);
                if (File.Exists(p)) File.Delete(p);
            }
            catch { }
        }

        File.WriteAllText(resetMarker, DateTime.UtcNow.ToString("O"));
        app.Logger.LogWarning("One-time full factory reset applied: all devices, organizations, and non-root users cleared; only SuperAdmin remains.");
    }

    // Prune any orphaned devices whose CustomerToken no longer belongs to an active organization
    var tenantSvcPrune = app.Services.GetRequiredService<TenantLicenseService>();
    var devStorePrune = app.Services.GetRequiredService<DeviceStore>();
    foreach (var dev in devStorePrune.GetDeviceSummaries())
    {
        if (string.IsNullOrWhiteSpace(dev.CustomerToken) || tenantSvcPrune.FindByToken(dev.CustomerToken) is null)
            devStorePrune.DeleteDevice(dev.DeviceId);
    }
}

// Ensure every non-root user has their own Customer Organization & CustomerToken so
// logging in with their account automatically binds downloaded agents to their company!
{
    var authSvc = app.Services.GetRequiredService<AuthService>();
    var tenantSvc = app.Services.GetRequiredService<TenantLicenseService>();
    foreach (var u in authSvc.ListUsers())
    {
        if (u.Id == "USR-ROOT") continue;
        if (!string.IsNullOrWhiteSpace(u.CustomerToken)) continue;

        var companyName = !string.IsNullOrWhiteSpace(u.FullName) && !u.FullName.Contains('@')
            ? u.FullName
            : u.Email.Split('@').FirstOrDefault() ?? "Müşteri";
        var existingOrg = tenantSvc.GetOrganizations()
            .FirstOrDefault(o => string.Equals(o.Name, companyName, StringComparison.OrdinalIgnoreCase));
        var org = existingOrg ?? tenantSvc.CreateOrganization(new OrganizationDto
        {
            Name = companyName,
            RoleType = "Customer",
            PlanTier = "Standard",
            MaxDevices = 5,
            TrialEndsAtUtc = DateTime.UtcNow.AddDays(30)
        });
        authSvc.AssignUserOrganization(u.Id, org.Id, org.Name, org.CustomerToken);
    }
}

static (AuthUserDto? User, string? EffectiveToken) ResolveScope(HttpContext ctx, AuthService auth, string? requestedToken = null)
{
    var header = ctx.Request.Headers.Authorization.FirstOrDefault()
                 ?? ctx.Request.Query["authToken"].FirstOrDefault();
    var user = auth.ValidateToken(header);
    if (user is null) return (null, null);

    // CompanyAdmin is ALWAYS strictly locked to their own company's CustomerToken (never null/global!)
    var effectiveToken = string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
        ? (string.IsNullOrWhiteSpace(requestedToken) ? null : requestedToken.Trim())
        : (string.IsNullOrWhiteSpace(user.CustomerToken) ? "__UNASSIGNED_TENANT__" : user.CustomerToken.Trim());

    return (user, effectiveToken);
}

// --- Health & Auth ---
app.MapGet("/api/health", () => Results.Ok(new
{
    status = "ok",
    service = "BT-Takip.Backend",
    timestampUtc = DateTime.UtcNow
}));

app.MapPost("/api/auth/login", (LoginRequestDto req, HttpContext ctx, AuthService auth, EnterpriseSecurityService security, SystemModuleService sysMod) =>
{
    var ip = ctx.Request.Headers["X-Forwarded-For"].FirstOrDefault()?.Split(',').FirstOrDefault()?.Trim()
             ?? ctx.Connection.RemoteIpAddress?.ToString()
             ?? "-";
    var ua = ctx.Request.Headers.UserAgent.ToString();

    if (auth.RequiresTwoFactor(req.Email, req.Password, out var totpSecret))
    {
        if (string.IsNullOrWhiteSpace(req.TotpCode))
        {
            return Results.Ok(new { requiresTwoFactor = true });
        }
        if (!security.VerifyCodeWithSecret(totpSecret!, req.TotpCode))
        {
            return Results.BadRequest(new { error = "2FA doğrulama kodu geçersiz.", requiresTwoFactor = true });
        }
    }

    var result = auth.Authenticate(req.Email, req.Password);

    if (result is null)
    {
        sysMod.LogAudit(new AuditLogRecord
        {
            ScopeKey = "global",
            Severity = "Uyarı",
            Action = "Oturum açıldı",
            OrganizationName = "Medicom Bilişim",
            EntityType = "Kullanıcı",
            Details = $"Başarısız oturum açma denemesi: {req.Email}",
            ActorName = req.Email,
            ActorType = "Kullanıcı",
            IpAddress = ip,
            Result = "Başarısız"
        });
        return Results.Unauthorized();
    }

    var scope = string.IsNullOrWhiteSpace(result.Value.User.CustomerToken) ? "global" : result.Value.User.CustomerToken;
    sysMod.RecordUserSession(scope, result.Value.User.Email, ua, ip);
    sysMod.LogAudit(new AuditLogRecord
    {
        ScopeKey = scope,
        Severity = "Bilgi",
        Action = "Oturum açıldı",
        OrganizationName = result.Value.User.OrgName ?? "Medicom Bilişim",
        EntityType = "Kullanıcı",
        Details = $"Kullanıcı oturumu açıldı: {result.Value.User.Email}",
        ActorName = result.Value.User.Email,
        ActorType = "Kullanıcı",
        IpAddress = ip,
        Result = "Başarılı"
    });

    return Results.Ok(new { token = result.Value.Token, user = result.Value.User });
});

app.MapPost("/api/auth/2fa/setup", (HttpContext ctx, AuthService auth, EnterpriseSecurityService security) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(security.SetupTwoFactor(user.Email));
});

app.MapPost("/api/auth/2fa/verify", (TwoFactorCodeDto req, HttpContext ctx, AuthService auth, EnterpriseSecurityService security, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var secret = security.GetPendingSecret(user.Email);
    if (string.IsNullOrWhiteSpace(secret) || !security.VerifyCodeWithSecret(secret, req.Code))
        return Results.BadRequest(new { error = "Doğrulama kodu geçersiz. Lütfen authenticator uygulamanızdaki 6 haneli kodu tekrar girin." });

    auth.EnableTwoFactor(user.Email, secret);
    sysMod.LogAudit(new AuditLogRecord
    {
        ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope,
        Severity = "Bilgi",
        Action = "Kullanıcı güncellendi",
        OrganizationName = user.OrgName ?? "Medicom Bilişim",
        EntityType = "Kullanıcı",
        Details = $"İki faktörlü doğrulama (2FA) etkinleştirildi: {user.Email}",
        ActorName = user.Email,
        ActorType = "Kullanıcı",
        Result = "Başarılı"
    });
    return Results.Ok(new { twoFactorEnabled = true });
});

app.MapPost("/api/auth/2fa/disable", (HttpContext ctx, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    auth.DisableTwoFactor(user.Email);
    sysMod.LogAudit(new AuditLogRecord
    {
        ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope,
        Severity = "Uyarı",
        Action = "Kullanıcı güncellendi",
        OrganizationName = user.OrgName ?? "Medicom Bilişim",
        EntityType = "Kullanıcı",
        Details = $"İki faktörlü doğrulama (2FA) devre dışı bırakıldı: {user.Email}",
        ActorName = user.Email,
        ActorType = "Kullanıcı",
        Result = "Başarılı"
    });
    return Results.Ok(new { twoFactorEnabled = false });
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
    if (auth.IsProtectedSuperAdminEmail(req.Email))
        return Results.BadRequest(new { error = "Süper Admin e-posta adresi yeni kullanıcı olarak kullanılamaz." });
    if (auth.EmailExists(req.Email))
        return Results.Conflict(new { error = "Bu e-posta adresi sistemde zaten kayıtlı. Lütfen farklı bir e-posta girin." });

    var targetToken = string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)
        ? req.CustomerToken?.Trim()
        : scope;
    var fullName = $"{req.FirstName} {req.LastName}".Trim();
    OrganizationDto? org = null;

    if (!string.IsNullOrWhiteSpace(targetToken) && targetToken != "__NEW_COMPANY__")
    {
        org = tenants.FindByToken(targetToken);
    }
    else if (string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase))
    {
        // Automatically create a dedicated Customer Organization + unique CustomerToken for this customer!
        var newOrgName = !string.IsNullOrWhiteSpace(req.NewCompanyName)
            ? req.NewCompanyName.Trim()
            : (!string.IsNullOrWhiteSpace(fullName) ? fullName : req.Email.Split('@')[0]);
        org = tenants.CreateOrganization(new OrganizationDto
        {
            Name = newOrgName,
            RoleType = "Customer",
            PlanTier = "Standard",
            MaxDevices = 5,
            TrialEndsAtUtc = DateTime.UtcNow.AddDays(30)
        });
        targetToken = org.CustomerToken;
    }

    var created = auth.RegisterUser(new AuthUserDto
    {
        Email = req.Email.Trim(),
        FullName = string.IsNullOrWhiteSpace(fullName) ? req.Email.Trim() : fullName,
        Role = "CompanyAdmin",
        SystemRole = string.IsNullOrWhiteSpace(req.SystemRole) ? "Organizasyon Admin" : req.SystemRole.Trim(),
        OrgId = org?.Id ?? user.OrgId,
        OrgName = org?.Name ?? user.OrgName ?? "Müşteri",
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
app.MapDelete("/api/organizations/{id}", (string id, HttpContext ctx, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)) return Results.Forbid();
    return tenants.DeleteOrganization(id) ? Results.Ok(new { deleted = true, id }) : Results.NotFound();
});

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

    if (string.IsNullOrWhiteSpace(req.CompanyName))
        return Results.BadRequest(new { error = "Firma / organizasyon adı zorunludur." });

    var cleanAdminEmail = req.AdminEmail?.Trim() ?? string.Empty;
    if (!string.IsNullOrWhiteSpace(cleanAdminEmail))
    {
        if (auth.IsProtectedSuperAdminEmail(cleanAdminEmail))
            return Results.BadRequest(new { error = "Süper Admin e-posta adresi bir organizasyon yöneticisi olarak kullanılamaz. Lütfen firma için farklı bir e-posta adresi girin." });
        if (auth.EmailExists(cleanAdminEmail))
            return Results.Conflict(new { error = "Bu e-posta adresi sistemde zaten kayıtlı. Lütfen firma yöneticisi için farklı bir e-posta girin." });
    }

    var org = tenants.CreateOrganization(new OrganizationDto
    {
        Name = req.CompanyName.Trim(),
        RoleType = "Customer",
        PlanTier = req.PlanTier,
        MaxDevices = req.MaxDevices > 0 ? req.MaxDevices : 25
    });

    AuthUserDto? companyAdmin = null;
    if (!string.IsNullOrWhiteSpace(cleanAdminEmail) && !string.IsNullOrWhiteSpace(req.AdminPassword))
    {
        companyAdmin = auth.RegisterUser(new AuthUserDto
        {
            Email = cleanAdminEmail,
            FullName = string.IsNullOrWhiteSpace(req.AdminFullName) ? $"{org.Name} Yöneticisi" : req.AdminFullName.Trim(),
            Role = "CompanyAdmin",
            OrgId = org.Id,
            OrgName = org.Name,
            CustomerToken = org.CustomerToken
        }, req.AdminPassword);
    }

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

app.MapDelete("/api/devices/{deviceId}", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    return store.DeleteDevice(deviceId) ? Results.NoContent() : Results.NotFound();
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

app.MapGet("/api/network/monitored-devices", (HttpContext ctx, string? customerToken, AuthService auth, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(ops.GetMonitoredNetworkDevices(scope));
});
app.MapPost("/api/network/monitored-devices", async (
    HttpContext ctx,
    string? customerToken,
    MonitoredNetworkDeviceRecord body,
    AuthService auth,
    OperationsStoreService ops,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(body.Name) || string.IsNullOrWhiteSpace(body.IpAddress))
        return Results.BadRequest(new { error = "Cihaz adı ve IP adresi zorunludur." });

    var saved = ops.AddMonitoredNetworkDevice(scope, body);
    await SnmpPollingBackgroundService.DispatchPollAsync([saved], store, hub);
    return Results.Ok(saved);
});
app.MapDelete("/api/network/monitored-devices/{id}", (string id, HttpContext ctx, AuthService auth, OperationsStoreService ops) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : (ops.DeleteMonitoredNetworkDevice(id) ? Results.NoContent() : Results.NotFound());
});
app.MapPost("/api/network/monitored-devices/poll", async (
    HttpContext ctx,
    string? customerToken,
    string? id,
    AuthService auth,
    OperationsStoreService ops,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    var targets = ops.GetMonitoredNetworkDevices(scope)
        .Where(d => string.IsNullOrWhiteSpace(id) || string.Equals(d.Id, id, StringComparison.OrdinalIgnoreCase))
        .ToList();
    var dispatched = await SnmpPollingBackgroundService.DispatchPollAsync(targets, store, hub);
    return Results.Ok(new { total = targets.Count, dispatched });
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
app.MapPost("/api/software/deployments", async (
    HttpContext ctx,
    string? customerToken,
    PackageDeploymentRecord body,
    AuthService auth,
    OperationsStoreService ops,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (body.TargetDeviceIds is null || body.TargetDeviceIds.Count == 0)
        return Results.BadRequest(new { error = "En az bir hedef cihaz seçmelisiniz." });

    body.CreatedBy = user.Email;
    var pkgLower = (body.PackageName ?? string.Empty).Trim().ToLowerInvariant();
    var installCmd = pkgLower switch
    {
        var s when s.Contains("chrome") => "catalog:google-chrome",
        var s when s.Contains("7-zip") || s.Contains("7zip") => "catalog:7-zip",
        var s when s.Contains("winrar") => "catalog:winrar",
        var s when s.Contains("rustdesk") => "catalog:rustdesk",
        _ => string.Empty
    };

    if (string.IsNullOrWhiteSpace(installCmd))
    {
        var customPkg = ops.GetPackages(scope).FirstOrDefault(p =>
            string.Equals(p.Name, body.PackageName, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(p.Slug, body.PackageName, StringComparison.OrdinalIgnoreCase));
        if (customPkg is not null && !string.IsNullOrWhiteSpace(customPkg.FileName))
            installCmd = customPkg.FileName;
    }

    var saved = ops.AddDeployment(scope, body);
    var dispatched = 0;

    if (!string.IsNullOrWhiteSpace(installCmd))
    {
        var cmd = new SoftwareDeploymentCommandDto
        {
            DeploymentId = saved.Id,
            PackageId = saved.Id,
            PackageName = saved.PackageName,
            InstallCommand = installCmd,
            DispatchedAtUtc = DateTime.UtcNow
        };

        foreach (var deviceId in saved.TargetDeviceIds.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            var dev = store.GetDeviceRecord(deviceId);
            if (dev is null || !dev.IsOnline || string.IsNullOrWhiteSpace(dev.ConnectionId))
                continue;
            if (!string.IsNullOrWhiteSpace(scope) && !string.Equals(dev.CustomerToken, scope, StringComparison.OrdinalIgnoreCase))
                continue;

            try
            {
                await hub.Clients.Client(dev.ConnectionId).DeploySoftwarePackage(cmd);
                dispatched++;
            }
            catch { }
        }
    }

    var initialStatus = string.IsNullOrWhiteSpace(installCmd)
        ? "Desteklenmeyen paket"
        : dispatched > 0
            ? $"Kuruluyor ({dispatched} çevrimiçi cihaza gönderildi)"
            : "Çevrimdışı (Seçili cihazlar şu an bağlı değil)";
    ops.UpdateDeploymentStatus(saved.Id, initialStatus);
    saved.Status = initialStatus;

    return Results.Ok(saved);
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
app.MapPut("/api/desk/unattended/{key}", async (string key, HttpContext ctx, DeskUnattendedToggleDto body, AuthService auth, OperationsStoreService ops, DeviceStore store, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var enabled = ops.SetDeskUnattended(key, body.Enabled);

    static string GenerateUnattendedPwd()
    {
        const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
        var bytes = System.Security.Cryptography.RandomNumberGenerator.GetBytes(10);
        return new string(bytes.Select(b => chars[b % chars.Length]).ToArray());
    }

    var targets = key == "org_all"
        ? store.GetDeviceSummaries(scope).Where(d => d.IsOnline).ToList()
        : store.GetDeviceSummaries(scope).Where(d => d.DeviceId == key && d.IsOnline).ToList();

    foreach (var dev in targets)
    {
        var connId = store.GetOnlineConnectionId(dev.DeviceId);
        if (string.IsNullOrWhiteSpace(connId)) continue;

        if (enabled)
        {
            var pwd = !string.IsNullOrWhiteSpace(dev.RustDeskPassword) ? dev.RustDeskPassword : GenerateUnattendedPwd();
            store.UpdateRustDeskInfo(dev.DeviceId, dev.RustDeskInstalled, string.Empty, pwd, "Gözetimsiz erişim (şifre ile onaysız bağlantı) etkinleştiriliyor...");
            await hub.Clients.Client(connId).EnsureRustDeskInstalled(pwd);
        }
        else
        {
            store.UpdateRustDeskInfo(dev.DeviceId, dev.RustDeskInstalled, string.Empty, null, "Gözetimsiz erişim kapatılıyor...");
            await hub.Clients.Client(connId).EnsureRustDeskInstalled("__DISABLE_UNATTENDED__");
        }
    }

    return Results.Ok(new { key, enabled });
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

app.MapGet("/api/compliance/cve/{deviceId}", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, EnterpriseSecurityService sec, OperationsStoreService ops) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var device = store.GetDevice(deviceId, scope);
    if (device is null) return Results.NotFound();
    var prefs = ops.GetCvssPrefs(device.CustomerToken);
    return Results.Ok(sec.EvaluateCompliance(device, prefs));
});

app.MapGet("/api/compliance/catalog-stats", (HttpContext ctx, AuthService auth, CveCatalogService catalog) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(catalog.GetStats());
});

app.MapPost("/api/compliance/refresh-cve-db", async (HttpContext ctx, AuthService auth, CveCatalogService catalog) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(new { ok = true, stats = (await catalog.RefreshCisaKevAsync()).Ok ? catalog.GetStats() : catalog.GetStats() });
});

// --- SuperAdmin-Only Per-Company Agent Uninstall Key ---
app.MapGet("/api/admin/uninstall-key", (HttpContext ctx, string? customerToken, AuthService auth, EnterpriseSecurityService sec) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase))
        return Results.Forbid();
    return Results.Ok(sec.GetUninstallKey(customerToken));
});

app.MapPost("/api/admin/uninstall-key/rotate", (HttpContext ctx, string? customerToken, AuthService auth, EnterpriseSecurityService sec) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase))
        return Results.Forbid();
    return Results.Ok(sec.RotateUninstallKey(customerToken));
});

app.MapPost("/api/devices/verify-uninstall-key", (VerifyUninstallKeyRequest body, EnterpriseSecurityService sec) =>
{
    return Results.Ok(new { valid = sec.VerifyUninstallKey(body.CustomerToken, body.Key) });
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

app.MapDelete("/api/warranties/{id}", (string id, HttpContext ctx, AuthService auth, AssetManagementService assets, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var removed = assets.DeleteWarranty(id);
    if (removed is null) return Results.NotFound();
    orgMod.ArchiveToTrash(new TrashArchiveItem
    {
        ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope,
        EntityType = "warranties",
        OriginalId = removed.Id,
        Name = removed.AssetName,
        Details = $"{removed.Vendor} · SN: {removed.SerialNumber}",
        DeletedBy = user.FullName,
        DeleteReason = "Kullanıcı silmesi",
        PayloadJson = System.Text.Json.JsonSerializer.Serialize(removed)
    });
    return Results.NoContent();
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

app.MapDelete("/api/licenses/{id}", (string id, HttpContext ctx, AuthService auth, AssetManagementService assets, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var removed = assets.DeleteLicense(id);
    if (removed is null) return Results.NotFound();
    orgMod.ArchiveToTrash(new TrashArchiveItem
    {
        ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope,
        EntityType = "licenses",
        OriginalId = removed.Id,
        Name = removed.SoftwareName,
        Details = $"{removed.Tier} · {removed.TotalSeats} koltuk",
        DeletedBy = user.FullName,
        DeleteReason = "Kullanıcı silmesi",
        PayloadJson = System.Text.Json.JsonSerializer.Serialize(removed)
    });
    return Results.NoContent();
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

// --- Organization Module: Departments, Roles, My License, Purchase, Unified Trash ---
app.MapGet("/api/departments", (HttpContext ctx, string? customerToken, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(orgMod.ListDepartments(scope));
});

app.MapPost("/api/departments", (HttpContext ctx, string? customerToken, DepartmentRecord req, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(req.Name)) return Results.BadRequest(new { error = "Departman adı zorunludur." });
    return Results.Ok(orgMod.CreateDepartment(scope, req));
});

app.MapPut("/api/departments/{id}", (string id, HttpContext ctx, DepartmentRecord req, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var updated = orgMod.UpdateDepartment(id, req);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

app.MapDelete("/api/departments/{id}", (string id, HttpContext ctx, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return orgMod.DeleteDepartment(id) ? Results.NoContent() : Results.NotFound();
});

app.MapGet("/api/roles", (HttpContext ctx, string? customerToken, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(orgMod.ListRoles(scope));
});

app.MapPost("/api/roles", (HttpContext ctx, string? customerToken, RoleRecord req, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(req.Name)) return Results.BadRequest(new { error = "Rol adı zorunludur." });
    return Results.Ok(orgMod.CreateRole(scope, req));
});

app.MapPut("/api/roles/{id}", (string id, HttpContext ctx, RoleRecord req, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var updated = orgMod.UpdateRole(id, req);
    return updated is null ? Results.BadRequest(new { error = "Sistem rolleri düzenlenemez veya rol bulunamadı." }) : Results.Ok(updated);
});

app.MapDelete("/api/roles/{id}", (string id, HttpContext ctx, AuthService auth, OrganizationModuleService orgMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return orgMod.DeleteRole(id) ? Results.NoContent() : Results.BadRequest(new { error = "Sistem rolleri silinemez." });
});

app.MapGet("/api/my-license", (HttpContext ctx, string? customerToken, AuthService auth, TenantLicenseService tenants, DeviceStore store, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var allOrgs = tenants.GetOrganizations();
    var currentOrg = !string.IsNullOrWhiteSpace(scope)
        ? tenants.FindByToken(scope)
        : allOrgs.FirstOrDefault();

    var devices = store.GetDeviceSummaries(scope);
    var totalSeats = currentOrg is not null ? currentOrg.MaxDevices : allOrgs.Sum(o => o.MaxDevices);
    var orgCount = !string.IsNullOrWhiteSpace(scope) ? (currentOrg is not null ? 1 : 0) : allOrgs.Count;
    var planTier = currentOrg?.PlanTier ?? "—";
    DateTime? expiryDate = currentOrg?.TrialEndsAtUtc;
    var orgName = currentOrg?.Name ?? user.OrgName ?? "—";

    return Results.Ok(new
    {
        planTier,
        billingCycle = currentOrg is not null ? "Yıllık" : "—",
        status = currentOrg is not null ? "Aktif" : "Tanımlı Değil",
        expiryDateUtc = expiryDate,
        usedSeats = devices.Count,
        totalSeats,
        orgName,
        orgCount,
        addons = orgMod.ListAddons(scope),
        orders = orgMod.ListOrders(scope)
    });
});

app.MapPost("/api/purchase/order", (HttpContext ctx, string? customerToken, LicenseOrderRecord req, AuthService auth, TenantLicenseService tenants, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var savedOrder = orgMod.AddOrder(scope, req, user.FullName);

    if (string.Equals(req.OrderType, "Ek Paket", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(req.AddonName))
    {
        orgMod.ActivateAddon(scope, "session-recording", req.AddonName, "BT Takip Desk web viewer oturumlarını buluta kaydeder.");
    }
    else if (req.Seats > 0)
    {
        tenants.UpdatePlanAndSeats(scope, req.PlanTier, req.Seats);
    }

    return Results.Ok(savedOrder);
});

app.MapGet("/api/trash", (HttpContext ctx, string? customerToken, string? entity, AuthService auth, AssetManagementService assets, OrganizationModuleService orgMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var items = new List<object>();
    var target = (entity ?? "users").Trim().ToLowerInvariant();

    if (target == "users")
    {
        var deletedUsers = auth.ListUsers(scope)
            .Where(u => string.Equals(u.Status, "Silindi", StringComparison.OrdinalIgnoreCase));
        foreach (var u in deletedUsers)
        {
            items.Add(new
            {
                id = u.Id,
                entityType = "users",
                name = $"{u.FullName} ({u.Email})",
                details = $"{u.SystemRole} · {u.OrgName ?? "Genel"}",
                deletedBy = "Yönetici",
                deleteReason = "Kullanıcı silmesi",
                deletedAtUtc = u.CreatedAtUtc
            });
        }
    }
    else if (target == "inventory")
    {
        foreach (var a in assets.GetAssets(includeDeleted: true))
        {
            items.Add(new
            {
                id = a.Id,
                entityType = "inventory",
                name = a.Name,
                details = $"{a.AssetTag} · {a.DeviceType} · SN: {a.SerialNumber}",
                deletedBy = "Yönetici",
                deleteReason = "Kullanıcı silmesi",
                deletedAtUtc = a.DeletedAtUtc ?? a.CreatedAtUtc
            });
        }
    }
    else
    {
        foreach (var t in orgMod.ListTrash(scope, target))
        {
            items.Add(new
            {
                id = t.Id,
                entityType = t.EntityType,
                name = t.Name,
                details = t.Details,
                deletedBy = t.DeletedBy,
                deleteReason = t.DeleteReason,
                deletedAtUtc = t.DeletedAtUtc
            });
        }
    }

    return Results.Ok(items);
});

app.MapPost("/api/trash/{entityType}/{id}/restore", (string entityType, string id, HttpContext ctx, AuthService auth, AssetManagementService assets, OrganizationModuleService orgMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();

    var target = entityType.Trim().ToLowerInvariant();
    if (target == "users")
        return auth.RestoreUser(id) ? Results.Ok(new { restored = true }) : Results.NotFound();

    if (target == "inventory")
        return assets.RestoreAsset(id) ? Results.Ok(new { restored = true }) : Results.NotFound();

    var archived = orgMod.TakeTrashItem(id);
    if (archived is null) return Results.NotFound();

    if (target == "warranties" && !string.IsNullOrWhiteSpace(archived.PayloadJson))
    {
        var w = System.Text.Json.JsonSerializer.Deserialize<WarrantyRecordDto>(archived.PayloadJson);
        if (w is not null) assets.AddWarranty(w);
    }
    else if (target == "licenses" && !string.IsNullOrWhiteSpace(archived.PayloadJson))
    {
        var l = System.Text.Json.JsonSerializer.Deserialize<SoftwareLicenseDto>(archived.PayloadJson);
        if (l is not null) assets.AddLicense(l);
    }

    return Results.Ok(new { restored = true });
});

app.MapDelete("/api/trash/{entityType}/{id}", (string entityType, string id, HttpContext ctx, AuthService auth, AssetManagementService assets, OrganizationModuleService orgMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();

    var target = entityType.Trim().ToLowerInvariant();
    if (target == "users")
        return auth.PermanentDeleteUser(id) ? Results.NoContent() : Results.NotFound();

    if (target == "inventory")
        return assets.PermanentDeleteAsset(id) ? Results.NoContent() : Results.NotFound();

    return orgMod.TakeTrashItem(id) is not null ? Results.NoContent() : Results.NotFound();
});

// --- System & Support Modules: Audit Logs, Sessions, Windows Update, Tools ---
app.MapGet("/api/audit-logs", (HttpContext ctx, string? customerToken, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(sysMod.ListAuditLogs(scope));
});

app.MapGet("/api/sessions/overview", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var agentSessions = store.GetDeviceSummaries(scope).Select(d => new
    {
        id = d.DeviceId,
        hostname = d.Hostname,
        connection = "SignalR",
        ipAddress = d.Location?.PublicIp
                    ?? d.LatestInventory?.NetworkInterfaces.FirstOrDefault(n => !n.IpAddress.StartsWith("169.254."))?.IpAddress
                    ?? "-",
        uptimeSeconds = d.UptimeSeconds,
        lastActivityUtc = d.LastSeenUtc,
        status = d.IsOnline ? "Aktif" : "Sonlandırıldı"
    }).ToList();

    var userSessions = sysMod.ListUserSessions(scope);
    return Results.Ok(new { agentSessions, userSessions });
});

app.MapPost("/api/sessions/users/{id}/terminate", (string id, HttpContext ctx, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var ok = sysMod.TerminateUserSession(id);
    if (!ok) return Results.NotFound();
    sysMod.LogAudit(new AuditLogRecord
    {
        ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope,
        Severity = "Uyarı",
        Action = "Oturum sonlandırıldı",
        OrganizationName = user.OrgName ?? "Medicom Bilişim",
        EntityType = "Kullanıcı",
        Details = $"Kullanıcı oturumu sonlandırıldı (ID: {id})",
        ActorName = user.Email,
        ActorType = "Kullanıcı",
        Result = "Başarılı"
    });
    return Results.Ok(new { terminated = true });
});

app.MapGet("/api/windows-update/compliance", (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var devices = store.GetDeviceSummaries(scope);
    var rows = devices.Select(d =>
    {
        var snap = store.GetDeviceMonitoring(d.DeviceId);
        var u = snap?.UpdateStatus;
        var isWindows = (d.OsName ?? "").Contains("Windows", StringComparison.OrdinalIgnoreCase);

        string status;
        int pending = u?.PendingCount ?? 0;
        int critical = 0;
        int important = pending;
        bool rebootRequired = u?.RebootRequired ?? false;

        if (!isWindows)
        {
            status = "Veri Yok";
        }
        else if (u is null)
        {
            status = "Veri Yok";
        }
        else if (rebootRequired)
        {
            status = "Yeniden Başlatma Bekliyor";
        }
        else if (pending == 0)
        {
            status = "Uyumlu";
        }
        else if (pending >= 5)
        {
            status = "Kritik Risk";
        }
        else
        {
            status = "Uyumsuz";
        }

        return new
        {
            deviceId = d.DeviceId,
            hostname = d.Hostname,
            osName = d.OsName,
            isWindows,
            isOnline = d.IsOnline,
            status,
            pendingCount = pending,
            criticalCount = critical,
            importantCount = important,
            rebootRequired,
            lastUpdateDate = u?.LastUpdateDate ?? "-",
            lastCheckedUtc = snap?.CollectedAtUtc ?? d.LastSeenUtc
        };
    }).ToList();

    return Results.Ok(rows);
});

app.MapGet("/api/windows-update/operations", (HttpContext ctx, string? customerToken, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(sysMod.ListUpdateOperations(scope));
});

app.MapPost("/api/windows-update/operations", (HttpContext ctx, string? customerToken, UpdateOperationRecord req, AuthService auth, DeviceStore store, SystemModuleService sysMod, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var devices = store.GetDeviceSummaries(scope);
    var targets = req.DeviceIds?.Count > 0
        ? devices.Where(d => req.DeviceIds.Contains(d.DeviceId)).ToList()
        : devices.Where(d => (d.OsName ?? "").Contains("Windows", StringComparison.OrdinalIgnoreCase)).ToList();

    var onlineTargets = targets.Where(d => d.IsOnline).ToList();
    var onlineCount = onlineTargets.Count;
    var offlineCount = targets.Count - onlineCount;
    var op = sysMod.CreateUpdateOperation(scope, new UpdateOperationRecord
    {
        OperationType = string.IsNullOrWhiteSpace(req.OperationType) ? "Kurulum" : req.OperationType,
        TargetSummary = req.DeviceIds?.Count == 1
            ? targets.FirstOrDefault()?.Hostname ?? req.DeviceIds[0]
            : $"{targets.Count} Windows makinesi ({onlineCount} çevrimiçi, {offlineCount} kuyrukta)",
        DeviceIds = targets.Select(d => d.DeviceId).ToList(),
        OnlineCount = onlineCount,
        QueuedOfflineCount = offlineCount,
        Concurrency = Math.Clamp(req.Concurrency <= 0 ? 5 : req.Concurrency, 1, 10),
        Status = onlineCount > 0 ? "Başlatıldı" : "Devam Ediyor",
        TriggeredBy = user.Email
    });

    // Dispatch live SignalR command to online agents honoring concurrency
    if (onlineTargets.Count > 0)
    {
        var sem = new SemaphoreSlim(op.Concurrency);
        _ = Task.WhenAll(onlineTargets.Select(async d =>
        {
            await sem.WaitAsync();
            try
            {
                var connId = store.GetOnlineConnectionId(d.DeviceId);
                if (!string.IsNullOrWhiteSpace(connId))
                    await hub.Clients.Client(connId).RunWindowsUpdateOperation(op.Id, op.OperationType);
            }
            finally
            {
                sem.Release();
            }
        }));
    }

    sysMod.LogAudit(new AuditLogRecord
    {
        ScopeKey = string.IsNullOrWhiteSpace(scope) ? "global" : scope,
        Severity = "Bilgi",
        Action = "Ajan güncellendi",
        OrganizationName = user.OrgName ?? "Medicom Bilişim",
        EntityType = "Ajan",
        Details = $"Windows Update işlemi ({op.OperationType}): {op.TargetSummary}",
        ActorName = user.Email,
        ActorType = "Kullanıcı",
        DeviceName = req.DeviceIds?.Count == 1 ? (targets.FirstOrDefault()?.Hostname ?? "-") : "Toplu",
        Result = "Başarılı"
    });

    return Results.Ok(op);
});

app.MapGet("/api/tools", (HttpContext ctx, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(new[]
    {
        new
        {
            id = "bt-takip-diagnostic-collector",
            name = "BT Takip Tanı Toplayıcı",
            description = "BT Takip ajanı ve Desk sorunlarını teşhis etmek için gereken tüm bilgiyi tek çalıştırmada toplar. Yönetici olarak çalıştırılır, yaklaşık 10-15 dakika sürer, masaüstünde bir klasör ve zip bırakır. Bilgisayarda hiçbir değişiklik YAPMAZ, yalnızca okur. Parolalar ve kimlik bilgileri pakete yazılmaz. Zip dosyasını ve ekranda çıkan destek kodunu destek ekibine iletin.",
            category = "Utility",
            platform = "Windows",
            version = "v1.0.6",
            fileSize = "12 KB (PowerShell)",
            downloads = sysMod.GetToolDownloads("bt-takip-diagnostic-collector")
        }
    });
});

app.MapGet("/api/tools/{id}/download", (string id, HttpContext ctx, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    sysMod.IncrementToolDownload(id);
    const string script = """
# BT Takip Tani Toplayici v1.0.6 (Salt Okunur)
# Bilgisayarda hicbir degisiklik YAPMAZ, yalnizca sistem ve ajan gunluklerini toplar.
$ErrorActionPreference = "SilentlyContinue"
$code = [guid]::NewGuid().ToString("N").Substring(0,8).ToUpper()
$outDir = Join-Path ([Environment]::GetFolderPath("Desktop")) "BTTakip-Tani-$code"
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
Write-Host "BT Takip Tani Toplayici baslatildi. Destek Kodu: $code" -ForegroundColor Cyan
Get-ComputerInfo | Out-File "$outDir\system-info.txt"
Get-Service -Name "*BTTakip*","*RustDesk*" | Format-Table -AutoSize | Out-File "$outDir\services.txt"
Get-NetIPConfiguration | Out-File "$outDir\network.txt"
Test-NetConnection -ComputerName envanter.medicom.net.tr -Port 443 | Out-File "$outDir\connectivity.txt"
$zipPath = "$outDir.zip"
Compress-Archive -Path "$outDir\*" -DestinationPath $zipPath -Force
Write-Host "Tamamlandi! Zip dosyasi: $zipPath | Destek Kodu: $code" -ForegroundColor Green
""";
    return Results.File(System.Text.Encoding.UTF8.GetBytes(script), "application/octet-stream", "BT-Takip-Tani-Toplayici.ps1");
});

// --- Uploads & Feedback (Persistent under /app/data/uploads) ---
var uploadsDir = Path.Combine(
    Environment.GetEnvironmentVariable("DATA_DIR") ?? Path.Combine(AppContext.BaseDirectory, "data"),
    "uploads");
Directory.CreateDirectory(uploadsDir);

app.MapPost("/api/uploads", async (HttpContext ctx, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!ctx.Request.HasFormContentType) return Results.BadRequest(new { error = "Multipart form bekleniyor." });

    var form = await ctx.Request.ReadFormAsync();
    var file = form.Files.FirstOrDefault();
    if (file is null || file.Length == 0) return Results.BadRequest(new { error = "Dosya seçilmedi." });
    if (file.Length > 15 * 1024 * 1024) return Results.BadRequest(new { error = "Dosya boyutu en fazla 15 MB olabilir." });

    var safeName = Path.GetFileName(file.FileName);
    var id = Guid.NewGuid().ToString("N")[..12].ToLowerInvariant();
    var diskPath = Path.Combine(uploadsDir, id);

    await using (var fs = File.Create(diskPath))
    {
        await file.CopyToAsync(fs);
    }

    var meta = sysMod.SaveUploadMeta(new UploadedFileMeta
    {
        Id = id,
        FileName = safeName,
        ContentType = string.IsNullOrWhiteSpace(file.ContentType) ? "application/octet-stream" : file.ContentType,
        SizeBytes = file.Length,
        UploadedBy = user.Email
    });
    return Results.Ok(meta);
});

app.MapGet("/api/uploads/{id}", (string id, HttpContext ctx, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var meta = sysMod.GetUploadMeta(id);
    var diskPath = Path.Combine(uploadsDir, Path.GetFileName(id));
    if (meta is null || !File.Exists(diskPath)) return Results.NotFound();
    return Results.File(diskPath, meta.ContentType, meta.FileName);
});

app.MapGet("/api/feedback", (HttpContext ctx, string? customerToken, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(sysMod.ListFeedbacks(scope));
});

app.MapPost("/api/feedback", (FeedbackRecord req, HttpContext ctx, string? customerToken, AuthService auth, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(req.Message)) return Results.BadRequest(new { error = "Mesaj boş olamaz." });
    req.UserEmail = user.Email;
    req.UserName = user.FullName;
    var saved = sysMod.AddFeedback(scope, req);
    return Results.Ok(saved);
});

app.MapGet("/api/plan/status", (HttpContext ctx, string? customerToken, AuthService auth, TenantLicenseService tenants, DeviceStore store) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();

    var allOrgs = tenants.GetOrganizations();
    var currentOrg = !string.IsNullOrWhiteSpace(scope) ? tenants.FindByToken(scope) : allOrgs.FirstOrDefault();
    var devices = store.GetDeviceSummaries(scope);
    var tier = currentOrg?.PlanTier ?? "Standard";
    var maxDevices = currentOrg?.MaxDevices ?? allOrgs.Sum(o => o.MaxDevices);
    var trialDaysRemaining = currentOrg?.TrialEndsAtUtc is DateTime te
        ? Math.Max(0, (int)Math.Ceiling((te - DateTime.UtcNow).TotalDays))
        : 0;

    return Results.Ok(new
    {
        orgName = currentOrg?.Name ?? user.OrgName ?? "—",
        planTier = tier,
        usedSeats = devices.Count,
        maxSeats = maxDevices,
        overLimit = maxDevices > 0 && devices.Count > maxDevices,
        trialEndsAtUtc = currentOrg?.TrialEndsAtUtc,
        trialDaysRemaining,
        features = tenants.GetFeaturesForTier(tier)
    });
});

// --- SMTP, Notification Preferences, Scheduled Reports & Reseller Hierarchy (Phase 2) ---
app.MapGet("/api/smtp", (HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(mailer.GetPublicSmtpConfig());
});

app.MapPut("/api/smtp", (SmtpConfigRecord req, HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)) return Results.Forbid();
    mailer.SaveSmtpConfig(req);
    return Results.Ok(mailer.GetPublicSmtpConfig());
});

app.MapPost("/api/smtp/test", async (TestEmailDto req, HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var target = string.IsNullOrWhiteSpace(req.ToEmail) ? user.Email : req.ToEmail.Trim();
    var (ok, message) = await mailer.SendEmailAsync(
        [target],
        "[BT Takip] SMTP Test E-postası",
        $"Merhaba {user.FullName},\n\nBT Takip SMTP e-posta bağlantınız başarıyla doğrulandı.\nTarih (UTC): {DateTime.UtcNow:yyyy-MM-dd HH:mm}");
    return ok ? Results.Ok(new { ok, message }) : Results.BadRequest(new { ok, error = message });
});

app.MapGet("/api/notifications/preferences", (HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(mailer.GetPrefs(user.Email));
});

app.MapPut("/api/notifications/preferences", (UserNotificationPrefsRecord req, HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    return user is null ? Results.Unauthorized() : Results.Ok(mailer.SavePrefs(user.Email, req));
});

app.MapGet("/api/scheduled-reports", (HttpContext ctx, string? customerToken, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    return user is null ? Results.Unauthorized() : Results.Ok(mailer.ListSchedules(scope));
});

app.MapPost("/api/scheduled-reports", (ScheduledReportRecord req, HttpContext ctx, string? customerToken, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    return Results.Ok(mailer.CreateSchedule(scope, req));
});

app.MapDelete("/api/scheduled-reports/{id}", (string id, HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    return mailer.DeleteSchedule(id) ? Results.NoContent() : Results.NotFound();
});

app.MapPost("/api/scheduled-reports/{id}/run", async (string id, HttpContext ctx, AuthService auth, EmailAndSchedulerService mailer, DeviceStore store, AssetManagementService assets) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var (ok, message) = await mailer.RunScheduleNowAsync(id, store, assets);
    return ok ? Results.Ok(new { ok, message }) : Results.BadRequest(new { ok, error = message });
});

app.MapGet("/api/resellers", (HttpContext ctx, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    var all = tenants.GetOrganizations();
    var resellers = all.Where(o => string.Equals(o.RoleType, "Reseller", StringComparison.OrdinalIgnoreCase)).Select(r => new
    {
        reseller = r,
        customers = tenants.GetOrganizationsForReseller(r.Id).Where(c => c.Id != r.Id).ToList()
    }).ToList();
    return Results.Ok(resellers);
});

app.MapPost("/api/resellers", (CreateCompanyWithAdminDto req, HttpContext ctx, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)) return Results.Forbid();

    if (auth.IsProtectedSuperAdminEmail(req.AdminEmail))
        return Results.BadRequest(new { error = "Süper Admin e-posta adresi bayi yöneticisi olarak kullanılamaz." });
    if (auth.EmailExists(req.AdminEmail))
        return Results.Conflict(new { error = "Bu e-posta adresi sistemde zaten kayıtlı. Lütfen farklı bir e-posta girin." });

    var resellerOrg = tenants.CreateOrganization(new OrganizationDto
    {
        Name = req.CompanyName.Trim(),
        RoleType = "Reseller",
        PlanTier = req.PlanTier,
        MaxDevices = req.MaxDevices > 0 ? req.MaxDevices : 50
    });
    var resellerAdmin = auth.RegisterUser(new AuthUserDto
    {
        Email = req.AdminEmail.Trim(),
        FullName = string.IsNullOrWhiteSpace(req.AdminFullName) ? $"{resellerOrg.Name} Bayi Yöneticisi" : req.AdminFullName.Trim(),
        Role = "Reseller",
        SystemRole = "Organizasyon Admin",
        OrgId = resellerOrg.Id,
        OrgName = resellerOrg.Name,
        OrgType = "Bayi",
        CustomerToken = resellerOrg.CustomerToken
    }, req.AdminPassword);

    return Results.Created($"/api/resellers/{resellerOrg.Id}", new { organization = resellerOrg, adminUser = resellerAdmin });
});

app.MapPost("/api/resellers/{resellerOrgId}/allocate-seats", (string resellerOrgId, SeatTransferDto req, HttpContext ctx, AuthService auth, TenantLicenseService tenants) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase) &&
        !(string.Equals(user.Role, "Reseller", StringComparison.OrdinalIgnoreCase) && user.OrgId == resellerOrgId))
        return Results.Forbid();

    return tenants.TransferSeats(resellerOrgId, req.TargetCustomerOrgId, req.Seats)
        ? Results.Ok(new { transferred = true })
        : Results.BadRequest(new { error = "Yetersiz bayi koltuk bakiyesi veya geçersiz müşteri." });
});

// --- SpeedTest Endpoints (Phase 3.3) ---
var precomputedSpeedPayload = new byte[16 * 1024 * 1024];
Random.Shared.NextBytes(precomputedSpeedPayload);

app.MapGet("/api/speedtest/ping", () => Results.Ok(new { pong = true, utc = DateTime.UtcNow }));

app.MapGet("/api/speedtest/download", (HttpContext ctx, int? mb) =>
{
    ctx.Response.Headers.CacheControl = "no-store, no-cache, no-transform";
    var sizeBytes = Math.Clamp(mb ?? 4, 1, 16) * 1024 * 1024;
    return Results.File(precomputedSpeedPayload.AsMemory(0, sizeBytes).ToArray(), "application/octet-stream", "speedtest.bin");
});

app.MapPost("/api/speedtest/upload", async (HttpContext ctx) =>
{
    long total = 0;
    var buffer = new byte[64 * 1024];
    int read;
    while ((read = await ctx.Request.Body.ReadAsync(buffer)) > 0)
        total += read;
    return Results.Ok(new { receivedBytes = total, utc = DateTime.UtcNow });
});

app.MapGet("/api/devices/{deviceId}/speedtest", (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    return Results.Ok(sysMod.ListSpeedTests(deviceId));
});

app.MapPost("/api/devices/{deviceId}/speedtest", async (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    var connId = store.GetOnlineConnectionId(deviceId);
    if (string.IsNullOrWhiteSpace(connId))
        return Results.BadRequest(new { error = "Cihaz çevrimdışı olduğu için ajan üzerinden hız testi başlatılamıyor." });

    await hub.Clients.Client(connId).RunSpeedTest();
    return Results.Ok(new { started = true });
});

app.MapPost("/api/devices/{deviceId}/update-agent", async (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, _) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)) return Results.Forbid();
    var connId = store.GetOnlineConnectionId(deviceId);
    if (string.IsNullOrWhiteSpace(connId))
        return Results.BadRequest(new { error = "Cihaz çevrimdışı." });
    await hub.Clients.Client(connId).TriggerSelfUpdate();
    return Results.Ok(new { triggered = true });
});

app.MapPost("/api/devices/{deviceId}/rustdesk/setup", async (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    var connId = store.GetOnlineConnectionId(deviceId);
    if (string.IsNullOrWhiteSpace(connId))
        return Results.BadRequest(new { error = "Cihaz çevrimdışı olduğu için RustDesk kurulumu başlatılamıyor." });

    string? desiredPassword = null;
    try
    {
        if (ctx.Request.ContentLength > 0)
        {
            using var doc = await System.Text.Json.JsonDocument.ParseAsync(ctx.Request.Body);
            if (doc.RootElement.TryGetProperty("password", out var pEl))
                desiredPassword = pEl.GetString()?.Trim();
        }
    }
    catch { }

    if (string.IsNullOrWhiteSpace(desiredPassword))
    {
        const string chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
        var bytes = System.Security.Cryptography.RandomNumberGenerator.GetBytes(10);
        desiredPassword = new string(bytes.Select(b => chars[b % chars.Length]).ToArray());
    }

    store.UpdateRustDeskInfo(deviceId, store.GetDeviceRecord(deviceId)?.RustDeskInstalled ?? false, string.Empty, desiredPassword, "Kurulum / şifre yapılandırması ajana gönderildi...");
    await hub.Clients.Client(connId).EnsureRustDeskInstalled(desiredPassword);
    return Results.Ok(new { started = true, password = desiredPassword });
});

app.MapPost("/api/devices/{deviceId}/rustdesk/wake", async (string deviceId, HttpContext ctx, AuthService auth, DeviceStore store, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    var connId = store.GetOnlineConnectionId(deviceId);
    if (string.IsNullOrWhiteSpace(connId))
        return Results.Ok(new { woken = false });
    await hub.Clients.Client(connId).WakeRustDesk();
    return Results.Ok(new { woken = true });
});

app.MapPost("/api/devices/update-all-agents", async (HttpContext ctx, string? customerToken, AuthService auth, DeviceStore store, IHubContext<AgentHub, IAgentClient> hub) =>
{
    var (user, scope) = ResolveScope(ctx, auth, customerToken);
    if (user is null) return Results.Unauthorized();
    if (!string.Equals(user.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase)) return Results.Forbid();
    var onlineDevices = store.GetDeviceSummaries(scope).Where(d => d.IsOnline).ToList();
    var count = 0;
    foreach (var dev in onlineDevices)
    {
        var connId = store.GetOnlineConnectionId(dev.DeviceId);
        if (!string.IsNullOrWhiteSpace(connId))
        {
            await hub.Clients.Client(connId).TriggerSelfUpdate();
            count++;
        }
    }
    return Results.Ok(new { triggered = count });
});

app.MapPost("/api/devices/{deviceId}/speedtest/record", (string deviceId, SpeedTestRecord req, HttpContext ctx, AuthService auth, DeviceStore store, SystemModuleService sysMod) =>
{
    var (user, scope) = ResolveScope(ctx, auth);
    if (user is null) return Results.Unauthorized();
    if (!store.DeviceBelongsToTenant(deviceId, scope)) return Results.Forbid();
    req.DeviceId = deviceId;
    return Results.Ok(sysMod.RecordSpeedTest(req));
});

// --- Plans & Downloads ---
app.MapGet("/api/plans", (TenantLicenseService tenants) => Results.Ok(tenants.PlanMatrix));

var releasesDir = Environment.GetEnvironmentVariable("RELEASES_DIR")
                  ?? Path.Combine(AppContext.BaseDirectory, "releases");
Directory.CreateDirectory(releasesDir);
var releaseMetaPath = Path.Combine(releasesDir, "manifest-meta.json");

Dictionary<string, ReleaseFileMetaDto> LoadReleaseMeta()
{
    try
    {
        if (File.Exists(releaseMetaPath))
        {
            var json = File.ReadAllText(releaseMetaPath);
            return System.Text.Json.JsonSerializer.Deserialize<Dictionary<string, ReleaseFileMetaDto>>(json) ?? new();
        }
    }
    catch { }
    return new();
}

void SaveReleaseMeta(string platformId, string version)
{
    var map = LoadReleaseMeta();
    map[platformId] = new ReleaseFileMetaDto(version.Trim(), DateTime.UtcNow);
    File.WriteAllText(releaseMetaPath, System.Text.Json.JsonSerializer.Serialize(map, new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
}

static string BumpPatchVersion(string? current, string baseline)
{
    var hasCur = Version.TryParse(current, out var cv);
    var hasBase = Version.TryParse(baseline, out var bv);
    if (!hasCur && hasBase) return $"{bv!.Major}.{bv.Minor}.{Math.Max(0, bv.Build)}";
    if (!hasCur) return "1.2.0";
    if (hasBase && bv is not null && cv is not null && bv > cv) return $"{bv.Major}.{bv.Minor}.{Math.Max(0, bv.Build)}";
    var patch = cv!.Build < 0 ? 1 : cv.Build + 1;
    return $"{cv.Major}.{cv.Minor}.{patch}";
}

// Auto-sync Docker-built Agent ZIPs (/app/built-releases) into persistent /app/releases on startup
var builtReleasesDir = Environment.GetEnvironmentVariable("BUILT_RELEASES_DIR")
                       ?? Path.Combine(AppContext.BaseDirectory, "built-releases");
if (Directory.Exists(builtReleasesDir))
{
    var builtVersion = Environment.GetEnvironmentVariable("AGENT_LATEST_VERSION") ?? "1.2.0";
    var autoPlatforms = new (string Id, string FileName)[]
    {
        ("win-x64", "ITPlatform-Desktop-win-x64.zip"),
        ("win-x64-agent", "ITPlatform-Agent-win-x64.zip"),
        ("osx-arm64", "ITPlatform-Agent-osx-arm64.zip"),
        ("osx-x64", "ITPlatform-Agent-osx-x64.zip"),
        ("linux-x64", "ITPlatform-Agent-linux-x64.zip")
    };
    static string ComputeFileSha256(string path)
    {
        using var fs = File.OpenRead(path);
        return Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(fs)).ToLowerInvariant();
    }

    var existingMeta = LoadReleaseMeta();
    foreach (var (pid, fname) in autoPlatforms)
    {
        var srcPath = Path.Combine(builtReleasesDir, fname);
        var dstPath = Path.Combine(releasesDir, fname);
        if (!File.Exists(srcPath)) continue;

        existingMeta.TryGetValue(pid, out var curMeta);
        var needsCopy = !File.Exists(dstPath);
        string? nextVersion = null;

        if (needsCopy)
        {
            nextVersion = curMeta is null ? builtVersion : BumpPatchVersion(curMeta.Version, builtVersion);
        }
        else if (curMeta is null)
        {
            needsCopy = true;
            nextVersion = builtVersion; // Old pre-metadata v1.0.0 file -> upgrade to baseline
        }
        else if (Version.TryParse(builtVersion, out var bv) && Version.TryParse(curMeta.Version, out var cv) && bv > cv)
        {
            needsCopy = true;
            nextVersion = builtVersion;
        }
        else if (!string.Equals(ComputeFileSha256(srcPath), ComputeFileSha256(dstPath), StringComparison.OrdinalIgnoreCase))
        {
            needsCopy = true; // Any binary/script change inside the rebuilt ZIP -> auto-bump version!
            nextVersion = BumpPatchVersion(curMeta.Version, builtVersion);
        }

        if (needsCopy && nextVersion is not null)
        {
            File.Copy(srcPath, dstPath, overwrite: true);
            SaveReleaseMeta(pid, nextVersion);
            Console.WriteLine($"[AutoRelease] Synced {fname} (v{nextVersion}) into {releasesDir}");
        }
    }
}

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

    var metaMap = LoadReleaseMeta();
    var items = platforms.Select(p =>
    {
        var fullPath = Path.Combine(releasesDir, p.fileName);
        var localExists = File.Exists(fullPath);
        string? sha256 = null;
        DateTime? uploadedAtUtc = null;
        string? fileVersion = null;
        if (localExists)
        {
            using var fs = File.OpenRead(fullPath);
            sha256 = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(fs)).ToLowerInvariant();
            if (metaMap.TryGetValue(p.id, out var m))
            {
                fileVersion = m.Version;
                uploadedAtUtc = m.UploadedAtUtc;
            }
            else
            {
                fileVersion = "1.0.0";
                uploadedAtUtc = File.GetLastWriteTimeUtc(fullPath);
            }
        }
        return new
        {
            p.id,
            p.label,
            p.fileName,
            available = localExists,
            version = fileVersion,
            uploadedAtUtc,
            sizeBytes = localExists ? new FileInfo(fullPath).Length : 0L,
            sha256,
            downloadUrl = $"/api/downloads/{p.id}"
        };
    });

    var baseVersion = Environment.GetEnvironmentVariable("AGENT_LATEST_VERSION") ?? "1.2.0";
    var version = metaMap.Values
        .Select(m => m.Version)
        .Append(baseVersion)
        .OrderByDescending(v => Version.TryParse(v, out var parsed) ? parsed : new Version(0, 0, 0))
        .First();
    return Results.Ok(new { version, items });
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
                await using var writer = new StreamWriter(entry.Open(), new System.Text.UTF8Encoding(false));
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

    var versionParam = ctx.Request.Query["version"].FirstOrDefault();
    var baselineVer = Environment.GetEnvironmentVariable("AGENT_LATEST_VERSION") ?? "1.2.0";
    var existingMap = LoadReleaseMeta();
    var currentVer = existingMap.TryGetValue(platform, out var curPlatformMeta) ? curPlatformMeta.Version : null;
    string releaseVersion;
    if (!string.IsNullOrWhiteSpace(versionParam) &&
        Version.TryParse(versionParam.Trim(), out var reqVer) &&
        (!Version.TryParse(currentVer, out var curParsed) || reqVer > curParsed))
    {
        releaseVersion = versionParam.Trim();
    }
    else
    {
        releaseVersion = BumpPatchVersion(currentVer, baselineVer);
    }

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
            SaveReleaseMeta(platform, releaseVersion);
            return Results.Ok(new { uploaded = true, completed = true, fileName, version = releaseVersion, sizeBytes = new FileInfo(fullPath).Length });
        }

        return Results.Ok(new { uploaded = true, completed = false, chunkIndex, totalChunks });
    }

    await using (var fs = File.Create(fullPath))
    {
        await ctx.Request.Body.CopyToAsync(fs);
        await fs.FlushAsync();
    }

    SaveReleaseMeta(platform, releaseVersion);
    return Results.Ok(new { uploaded = true, completed = true, fileName, version = releaseVersion, sizeBytes = new FileInfo(fullPath).Length });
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
public sealed record TwoFactorCodeDto(string Code);
public sealed record TestEmailDto(string? ToEmail);
public sealed record SeatTransferDto(string TargetCustomerOrgId, int Seats);
public sealed record ReleaseFileMetaDto(string Version, DateTime UploadedAtUtc);
public sealed record VerifyUninstallKeyRequest(string? CustomerToken, string? Key);
