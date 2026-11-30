using Backend.Api.Hubs;
using Backend.Api.Services;
using Microsoft.AspNetCore.SignalR;
using Shared.Contracts.Hubs;
using Shared.Contracts.Models;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<AlertEngine>();
builder.Services.AddSingleton<DeviceStore>();
builder.Services.AddSingleton<RemoteSessionManager>();
builder.Services.AddSingleton<CredentialVaultService>();
builder.Services.AddSingleton<AssetManagementService>();
builder.Services.AddSingleton<TenantLicenseService>();
builder.Services.AddSingleton<EnterpriseSecurityService>();
builder.Services.AddSignalR(options =>
{
    // Allow JPEG screen frames and file transfer chunks up to 10 MB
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
        {
            policy.SetIsOriginAllowed(_ => true);
        }
        else
        {
            var origins = corsOriginsRaw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            policy.WithOrigins(origins);
        }
    });
});

var app = builder.Build();
app.UseCors();

app.MapGet("/api/health", () => Results.Ok(new
{
    status = "ok",
    service = "ITPlatform.Backend",
    timestampUtc = DateTime.UtcNow
}));

app.MapGet("/api/devices", (DeviceStore store) => Results.Ok(store.GetDeviceSummaries()));

app.MapGet("/api/activity", (DeviceStore store) => Results.Ok(store.GetActivityHistory()));

app.MapGet("/api/devices/{deviceId}", (string deviceId, DeviceStore store) =>
{
    var device = store.GetDevice(deviceId);
    return device is null ? Results.NotFound() : Results.Ok(device);
});

app.MapGet("/api/devices/{deviceId}/history", (string deviceId, DeviceStore store) =>
    Results.Ok(store.GetDeviceHistory(deviceId)));

app.MapPatch("/api/devices/{deviceId}/meta", (string deviceId, DeviceMetaUpdateDto meta, DeviceStore store) =>
{
    var updated = store.UpdateDeviceMeta(deviceId, meta);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

app.MapPost("/api/devices/{deviceId}/refresh", async (
    string deviceId,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var device = store.GetDevice(deviceId);
    if (device is null || !device.IsOnline)
        return Results.NotFound(new { error = "Cihaz çevrimdışı veya bulunamadı." });

    var connId = store.FindConnectionByRemoteId(device.RemoteId);
    if (connId is not null)
        await hub.Clients.Client(connId).RequestInventoryRefresh();

    return Results.Accepted();
});

app.MapGet("/api/remote/sessions", (RemoteSessionManager sessions) =>
    Results.Ok(sessions.GetActiveSessions()));

app.MapPost("/api/remote/connect", async (
    RemoteSessionRequestDto request,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var targetConn = store.FindConnectionByRemoteId(request.TargetRemoteId);
    if (targetConn is null)
        return Results.NotFound(new { error = "Hedef cihaz çevrimdışı veya Remote ID geçersiz." });

    await hub.Clients.Client(targetConn).StartRemoteSession(request);
    return Results.Ok(new
    {
        sessionId = request.SessionId,
        targetRemoteId = request.TargetRemoteId,
        status = "signaling_dispatched"
    });
});

app.MapGet("/api/devices/{deviceId}/monitoring", (string deviceId, DeviceStore store) =>
{
    var mon = store.GetDeviceMonitoring(deviceId);
    return mon is null ? Results.NotFound() : Results.Ok(mon);
});

app.MapGet("/api/alerts", (AlertEngine alerts) => Results.Ok(alerts.GetAlerts()));

app.MapGet("/api/alert-rules", (AlertEngine alerts) => Results.Ok(alerts.GetRules()));

app.MapPost("/api/alert-rules", (AlertRuleConfigDto rule, AlertEngine alerts) =>
    Results.Ok(alerts.UpsertRule(rule)));

app.MapDelete("/api/alert-rules/{id}", (string id, AlertEngine alerts) =>
    alerts.DeleteRule(id) ? Results.NoContent() : Results.NotFound());

app.MapGet("/api/security/events", (AlertEngine alerts) => Results.Ok(alerts.GetSecurityEvents()));

app.MapGet("/api/tickets", (DeviceStore store) => Results.Ok(store.GetTickets()));

app.MapPost("/api/tickets", (TicketDto ticket, DeviceStore store) =>
{
    var created = store.AddTicket(ticket);
    return Results.Created($"/api/tickets/{created.Id}", created);
});

app.MapPatch("/api/tickets/{id}/status", (string id, TicketStatusUpdateDto body, DeviceStore store) =>
{
    var updated = store.UpdateTicketStatus(id, body.Status);
    return updated is null ? Results.NotFound() : Results.Ok(updated);
});

// --- Phase 4: Manual Assets, 50x25mm SVG Label & 30-Day Recycle Bin ---
app.MapGet("/api/assets", (bool? deleted, AssetManagementService assets) =>
    Results.Ok(assets.GetAssets(deleted == true)));

app.MapPost("/api/assets", (ManualAssetDto asset, AssetManagementService assets) =>
{
    var created = assets.AddAsset(asset);
    return Results.Created($"/api/assets/{created.Id}", created);
});

app.MapDelete("/api/assets/{id}", (string id, AssetManagementService assets) =>
    assets.SoftDeleteAsset(id) ? Results.NoContent() : Results.NotFound());

app.MapPost("/api/assets/{id}/restore", (string id, AssetManagementService assets) =>
    assets.RestoreAsset(id) ? Results.Ok(new { restored = true }) : Results.NotFound());

app.MapGet("/api/assets/{id}/label.svg", (string id, AssetManagementService assets) =>
{
    var svg = assets.GenerateAssetLabelSvg(id);
    return svg is null ? Results.NotFound() : Results.Content(svg, "image/svg+xml");
});

// --- Phase 4: Warranties & Software Licenses ---
app.MapGet("/api/warranties", (AssetManagementService assets) => Results.Ok(assets.GetWarranties()));
app.MapGet("/api/warranties/expiring", (AssetManagementService assets) => Results.Ok(assets.GetExpiringWarranties(30)));
app.MapPost("/api/warranties", (WarrantyRecordDto w, AssetManagementService assets) => Results.Ok(assets.AddWarranty(w)));

app.MapGet("/api/licenses", (AssetManagementService assets) => Results.Ok(assets.GetLicenses()));
app.MapPost("/api/licenses", (SoftwareLicenseDto lic, AssetManagementService assets) => Results.Ok(assets.AddLicense(lic)));

// --- Phase 4: AES-256-GCM Credential Vault ---
app.MapGet("/api/vault", (CredentialVaultService vault) => Results.Ok(vault.ListCredentials()));
app.MapPost("/api/vault", (CreateCredentialRequestDto req, CredentialVaultService vault) => Results.Ok(vault.AddCredential(req)));
app.MapPost("/api/vault/{id}/reveal", (string id, CredentialVaultService vault) =>
{
    var revealed = vault.RevealSecret(id, "Admin");
    return revealed is null
        ? Results.NotFound()
        : Results.Ok(new { revealed.Value.Summary, secret = revealed.Value.PlainSecret });
});
app.MapDelete("/api/vault/{id}", (string id, CredentialVaultService vault) =>
    vault.DeleteCredential(id) ? Results.NoContent() : Results.NotFound());
app.MapGet("/api/vault/audit", (CredentialVaultService vault) => Results.Ok(vault.GetAuditLog()));

// --- Phase 4: Software Deployment & Smart Groups ---
app.MapGet("/api/packages", (AssetManagementService assets) => Results.Ok(assets.GetPackages()));
app.MapPost("/api/packages", (SoftwarePackageDto pkg, AssetManagementService assets) => Results.Ok(assets.AddPackage(pkg)));
app.MapPost("/api/packages/{packageId}/deploy/{deviceId}", async (
    string packageId,
    string deviceId,
    AssetManagementService assets,
    DeviceStore store,
    IHubContext<AgentHub, IAgentClient> hub) =>
{
    var pkg = assets.GetPackage(packageId);
    var device = store.GetDevice(deviceId);
    if (pkg is null || device is null || !device.IsOnline)
        return Results.NotFound(new { error = "Paket bulunamadı veya hedef cihaz çevrimdışı." });

    var connId = store.FindConnectionByRemoteId(device.RemoteId);
    if (connId is null) return Results.NotFound();

    var cmd = new SoftwareDeploymentCommandDto
    {
        PackageId = pkg.Id,
        PackageName = pkg.Name,
        InstallCommand = pkg.InstallCommand
    };
    await hub.Clients.Client(connId).DeploySoftwarePackage(cmd);
    return Results.Accepted(value: cmd);
});

app.MapGet("/api/smart-groups", (AssetManagementService assets) => Results.Ok(assets.GetSmartGroups()));
app.MapPost("/api/smart-groups", (SmartGroupDto group, AssetManagementService assets) => Results.Ok(assets.AddSmartGroup(group)));

// --- Phase 4: CSV Reports ---
app.MapGet("/api/reports/devices.csv", (DeviceStore store, AssetManagementService assets) =>
    Results.File(assets.ExportDevicesCsv(store.GetDeviceSummaries()), "text/csv", "cihaz-envanteri.csv"));

app.MapGet("/api/reports/warranties.csv", (AssetManagementService assets) =>
    Results.File(assets.ExportWarrantiesCsv(), "text/csv", "garanti-raporu.csv"));

// --- Phase 5: Multi-Tenant Organizations & 5-Tier License Matrix ---
app.MapGet("/api/plans", (TenantLicenseService tenants) => Results.Ok(tenants.PlanMatrix));

app.MapGet("/api/organizations", (TenantLicenseService tenants) => Results.Ok(tenants.GetOrganizations()));

app.MapPost("/api/organizations", (OrganizationDto org, TenantLicenseService tenants) =>
{
    var created = tenants.CreateOrganization(org);
    return Results.Created($"/api/organizations/{created.Id}", created);
});

// --- Phase 5: RBAC + TOTP 2FA ---
app.MapPost("/api/auth/2fa/setup", (string email, EnterpriseSecurityService sec) =>
    Results.Ok(sec.SetupTwoFactor(email)));

app.MapPost("/api/auth/2fa/verify", (TwoFactorVerifyRequestDto req, EnterpriseSecurityService sec) =>
    Results.Ok(new { verified = sec.VerifyTwoFactorCode(req.Email, req.Code) }));

// --- Phase 5: CVE & Compliance + Ransomware Protection ---
app.MapGet("/api/compliance/cve/{deviceId}", (string deviceId, DeviceStore store, EnterpriseSecurityService sec) =>
{
    var device = store.GetDevice(deviceId);
    return device is null ? Results.NotFound() : Results.Ok(sec.EvaluateCompliance(device));
});

app.MapGet("/api/security/ransomware", (EnterpriseSecurityService sec) => Results.Ok(sec.GetRansomwareAlerts()));

app.MapPost("/api/security/ransomware/report", (RansomwareAlertDto alert, EnterpriseSecurityService sec) =>
    Results.Created($"/api/security/ransomware/{alert.Id}", sec.RecordRansomwareAlert(alert)));

// --- Desktop Installer Downloads (Coolify /app/releases volume) ---
var releasesDir = Environment.GetEnvironmentVariable("RELEASES_DIR")
                  ?? Path.Combine(AppContext.BaseDirectory, "releases");
Directory.CreateDirectory(releasesDir);

app.MapGet("/api/downloads/manifest", () =>
{
    var platforms = new[]
    {
        new { id = "win-x64", label = "Windows (64-bit)", fileName = "ITPlatform-Desktop-win-x64.zip" },
        new { id = "osx-arm64", label = "macOS (Apple Silicon)", fileName = "ITPlatform-Desktop-osx-arm64.zip" },
        new { id = "osx-x64", label = "macOS (Intel)", fileName = "ITPlatform-Desktop-osx-x64.zip" },
        new { id = "linux-x64", label = "Linux (x64)", fileName = "ITPlatform-Desktop-linux-x64.tar.gz" }
    };

    var items = platforms.Select(p =>
    {
        var fullPath = Path.Combine(releasesDir, p.fileName);
        var exists = File.Exists(fullPath);
        var sizeBytes = exists ? new FileInfo(fullPath).Length : 0L;
        return new
        {
            p.id,
            p.label,
            p.fileName,
            available = exists,
            sizeBytes,
            downloadUrl = $"/api/downloads/{p.id}"
        };
    });

    return Results.Ok(new
    {
        version = "1.1.0",
        releasesDir,
        items
    });
});

app.MapGet("/api/downloads/{platform}", (string platform) =>
{
    var fileName = platform switch
    {
        "win-x64" => "ITPlatform-Desktop-win-x64.zip",
        "osx-arm64" => "ITPlatform-Desktop-osx-arm64.zip",
        "osx-x64" => "ITPlatform-Desktop-osx-x64.zip",
        "linux-x64" => "ITPlatform-Desktop-linux-x64.tar.gz",
        _ => null
    };

    if (fileName is null) return Results.BadRequest(new { error = "Geçersiz platform." });
    var fullPath = Path.Combine(releasesDir, fileName);
    if (!File.Exists(fullPath))
        return Results.NotFound(new { error = $"'{fileName}' henüz sunucuya yüklenmedi. GitHub Actions çıktısını /app/releases klasörüne yükleyin." });

    return Results.File(fullPath, "application/octet-stream", fileName);
});

app.MapGet("/api/downloads/config", (string? token, HttpContext ctx) =>
{
    var publicUrl = Environment.GetEnvironmentVariable("PUBLIC_API_URL")
                    ?? $"{ctx.Request.Scheme}://{ctx.Request.Host}";
    var configJson = System.Text.Json.JsonSerializer.Serialize(new
    {
        ServerUrl = publicUrl,
        CustomerToken = string.IsNullOrWhiteSpace(token) ? "default-org-token" : token,
        AutoConnect = true
    }, new System.Text.Json.JsonSerializerOptions { WriteIndented = true });

    return Results.File(System.Text.Encoding.UTF8.GetBytes(configJson), "application/json", "agent-config.json");
});

app.MapHub<AgentHub>("/hubs/agent");

app.Run("http://0.0.0.0:5100");
