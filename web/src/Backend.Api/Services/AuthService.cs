using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Backend.Api.Services;

public sealed record AuthUserDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string Email { get; init; } = string.Empty;
    public string FullName { get; init; } = string.Empty;
    public string Role { get; init; } = "CompanyAdmin"; // SuperAdmin | CompanyAdmin
    public string SystemRole { get; init; } = "Organizasyon Admin";
    public string? OrgId { get; init; }
    public string? OrgName { get; init; }
    public string OrgType { get; init; } = "Müşteri";
    public string? CustomerToken { get; init; }
    public string Status { get; init; } = "Aktif"; // Aktif | Pasif | Silindi
    public string Country { get; init; } = string.Empty;
    public string City { get; init; } = string.Empty;
    public string District { get; init; } = string.Empty;
    public bool TwoFactorEnabled { get; init; }
    public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record CreateUserRequestDto
{
    public string Email { get; init; } = string.Empty;
    public string FirstName { get; init; } = string.Empty;
    public string LastName { get; init; } = string.Empty;
    public string Password { get; init; } = string.Empty;
    public string? CustomerToken { get; init; }
    public string? NewCompanyName { get; init; }
    public string SystemRole { get; init; } = "Organizasyon Admin";
    public string Country { get; init; } = string.Empty;
    public string City { get; init; } = string.Empty;
    public string District { get; init; } = string.Empty;
    public bool IsActive { get; init; } = true;
}

public sealed record UpdateUserRequestDto
{
    public string FullName { get; init; } = string.Empty;
    public string SystemRole { get; init; } = "Organizasyon Admin";
    public string? CustomerToken { get; init; }
    public string Status { get; init; } = "Aktif";
    public string Country { get; init; } = string.Empty;
    public string City { get; init; } = string.Empty;
    public string District { get; init; } = string.Empty;
    public string? NewPassword { get; init; }
}

public sealed record UserInvitationDto
{
    public string Id { get; init; } = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
    public string Token { get; init; } = Guid.NewGuid().ToString("N");
    public string Kind { get; init; } = "single"; // single | public
    public string? Email { get; init; }
    public string SystemRole { get; init; } = "Rol Yok";
    public string? CustomerToken { get; init; }
    public string? OrgName { get; init; }
    public int? MaxUses { get; init; } = 1;
    public int UsedCount { get; init; } = 0;
    public string CreatedBy { get; init; } = string.Empty;
    public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record CreateInvitationRequestDto(
    string Kind,
    string? Email,
    string? SystemRole,
    string? CustomerToken,
    int? MaxUses,
    bool Unlimited);

public sealed record LoginRequestDto(string Email, string Password, string? TotpCode = null);

public sealed record CreateCompanyWithAdminDto
{
    public string CompanyName { get; init; } = string.Empty;
    public string PlanTier { get; init; } = "Standard";
    public int MaxDevices { get; init; } = 25;
    public string AdminEmail { get; init; } = string.Empty;
    public string AdminFullName { get; init; } = string.Empty;
    public string AdminPassword { get; init; } = string.Empty;
}

public sealed class AuthService
{
    private sealed class StoredUser
    {
        public required AuthUserDto Profile { get; init; }
        public required string PasswordHash { get; init; }
        public string? TwoFactorSecret { get; init; }
    }

    private const string UsersFileName = "users.json";
    private const string InvitationsFileName = "invitations.json";
    private readonly ConcurrentDictionary<string, StoredUser> _usersByEmail = new(StringComparer.OrdinalIgnoreCase);
    private readonly ConcurrentDictionary<string, UserInvitationDto> _invitations = new(StringComparer.OrdinalIgnoreCase);
    private readonly byte[] _signingKey;

    public AuthService()
    {
        var secret = Environment.GetEnvironmentVariable("JWT_SIGNING_KEY")
                     ?? Environment.GetEnvironmentVariable("VAULT__MASTERKEY")
                     ?? "BT-Takip-Default-Signing-Key-Change-In-Production-2026!";
        _signingKey = SHA256.HashData(Encoding.UTF8.GetBytes(secret));

        // Load previously persisted users from /app/data/users.json
        var saved = PersistentStoreHelper.Load<List<StoredUser>>(UsersFileName);
        if (saved is not null)
        {
            foreach (var u in saved)
                _usersByEmail[u.Profile.Email.Trim()] = u;
        }

        var savedInvites = PersistentStoreHelper.Load<List<UserInvitationDto>>(InvitationsFileName);
        if (savedInvites is not null)
        {
            foreach (var inv in savedInvites)
                _invitations[inv.Id] = inv;
        }

        // Always enforce & self-heal USR-ROOT SuperAdmin from SUPERADMIN_EMAIL & SUPERADMIN_PASSWORD env vars
        // (even if someone previously created a CompanyAdmin using the SuperAdmin email!)
        var superEmail = GetSuperAdminEmail();
        var superPassword = Environment.GetEnvironmentVariable("SUPERADMIN_PASSWORD") ?? "Admin123!";
        var existingRootEntry = _usersByEmail.FirstOrDefault(kv =>
            string.Equals(kv.Value.Profile.Id, "USR-ROOT", StringComparison.OrdinalIgnoreCase));

        StoredUser? priorRoot = null;
        if (!string.IsNullOrWhiteSpace(existingRootEntry.Key))
        {
            priorRoot = existingRootEntry.Value;
            if (!string.Equals(existingRootEntry.Key, superEmail, StringComparison.OrdinalIgnoreCase))
                _usersByEmail.TryRemove(existingRootEntry.Key, out _);
        }

        _usersByEmail[superEmail] = new StoredUser
        {
            Profile = new AuthUserDto
            {
                Id = "USR-ROOT",
                Email = superEmail,
                FullName = priorRoot?.Profile.FullName ?? "Sistem Yöneticisi (Süper Admin)",
                Role = "SuperAdmin",
                SystemRole = "Tam Erişim",
                OrgId = null,
                OrgName = "Medicom Bilişim",
                OrgType = "Sağlayıcı",
                CustomerToken = null,
                Status = "Aktif",
                TwoFactorEnabled = priorRoot?.Profile.TwoFactorEnabled ?? false,
                CreatedAtUtc = priorRoot?.Profile.CreatedAtUtc ?? DateTime.UtcNow
            },
            PasswordHash = HashPassword(superPassword),
            TwoFactorSecret = priorRoot?.TwoFactorSecret
        };
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
    }

    public static string GetSuperAdminEmail() =>
        (Environment.GetEnvironmentVariable("SUPERADMIN_EMAIL") ?? "admin@bttakip.local").Trim();

    public bool IsProtectedSuperAdminEmail(string? email)
    {
        if (string.IsNullOrWhiteSpace(email)) return false;
        var clean = email.Trim();
        if (string.Equals(clean, GetSuperAdminEmail(), StringComparison.OrdinalIgnoreCase))
            return true;
        return _usersByEmail.TryGetValue(clean, out var existing) &&
               (string.Equals(existing.Profile.Role, "SuperAdmin", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(existing.Profile.Id, "USR-ROOT", StringComparison.OrdinalIgnoreCase));
    }

    public bool EmailExists(string? email) =>
        !string.IsNullOrWhiteSpace(email) && _usersByEmail.ContainsKey(email.Trim());

    public void ResetToSuperAdminOnly()
    {
        _usersByEmail.Clear();
        _invitations.Clear();

        var superEmail = (Environment.GetEnvironmentVariable("SUPERADMIN_EMAIL") ?? "admin@bttakip.local").Trim();
        var superPassword = Environment.GetEnvironmentVariable("SUPERADMIN_PASSWORD") ?? "Admin123!";
        RegisterUser(new AuthUserDto
        {
            Id = "USR-ROOT",
            Email = superEmail,
            FullName = "Sistem Yöneticisi (Süper Admin)",
            Role = "SuperAdmin",
            SystemRole = "Tam Erişim",
            OrgName = "Medicom Bilişim",
            OrgType = "Sağlayıcı",
            Status = "Aktif",
            TwoFactorEnabled = false
        }, superPassword);

        PersistentStoreHelper.Save(InvitationsFileName, new List<UserInvitationDto>());
    }

    public AuthUserDto RegisterUser(AuthUserDto profile, string plainPassword)
    {
        var cleanEmail = profile.Email.Trim();
        if (!string.Equals(profile.Id, "USR-ROOT", StringComparison.OrdinalIgnoreCase) &&
            IsProtectedSuperAdminEmail(cleanEmail))
        {
            throw new InvalidOperationException("Süper Admin e-posta adresi başka bir kullanıcı veya organizasyon için kullanılamaz.");
        }

        var stored = new StoredUser
        {
            Profile = profile with { Email = cleanEmail },
            PasswordHash = HashPassword(plainPassword)
        };
        _usersByEmail[cleanEmail] = stored;
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return stored.Profile;
    }

    public (string Token, AuthUserDto User)? Authenticate(string email, string password)
    {
        if (!_usersByEmail.TryGetValue(email.Trim(), out var stored)) return null;
        if (!string.Equals(stored.Profile.Status, "Aktif", StringComparison.OrdinalIgnoreCase)) return null;
        if (!VerifyPassword(password, stored.PasswordHash)) return null;
        var token = GenerateToken(stored.Profile);
        return (token, stored.Profile);
    }

    public bool RequiresTwoFactor(string email, string password, out string? secret)
    {
        secret = null;
        if (!_usersByEmail.TryGetValue(email.Trim(), out var stored)) return false;
        if (!string.Equals(stored.Profile.Status, "Aktif", StringComparison.OrdinalIgnoreCase)) return false;
        if (!VerifyPassword(password, stored.PasswordHash)) return false;
        if (!stored.Profile.TwoFactorEnabled || string.IsNullOrWhiteSpace(stored.TwoFactorSecret)) return false;
        secret = stored.TwoFactorSecret;
        return true;
    }

    public bool EnableTwoFactor(string email, string secretBase32)
    {
        if (!_usersByEmail.TryGetValue(email.Trim(), out var stored)) return false;
        _usersByEmail[email.Trim()] = new StoredUser
        {
            Profile = stored.Profile with { TwoFactorEnabled = true },
            PasswordHash = stored.PasswordHash,
            TwoFactorSecret = secretBase32
        };
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return true;
    }

    public bool DisableTwoFactor(string email)
    {
        if (!_usersByEmail.TryGetValue(email.Trim(), out var stored)) return false;
        _usersByEmail[email.Trim()] = new StoredUser
        {
            Profile = stored.Profile with { TwoFactorEnabled = false },
            PasswordHash = stored.PasswordHash,
            TwoFactorSecret = null
        };
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return true;
    }

    public AuthUserDto? ValidateToken(string? bearerHeader)
    {
        if (string.IsNullOrWhiteSpace(bearerHeader)) return null;
        var token = bearerHeader.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase)
            ? bearerHeader[7..].Trim()
            : bearerHeader.Trim();

        var parts = token.Split('.');
        if (parts.Length != 2) return null;

        try
        {
            var payloadBytes = Convert.FromBase64String(parts[0]);
            var providedSig = Convert.FromBase64String(parts[1]);

            using var hmac = new HMACSHA256(_signingKey);
            var expectedSig = hmac.ComputeHash(payloadBytes);
            if (!CryptographicOperations.FixedTimeEquals(providedSig, expectedSig)) return null;

            var payload = JsonSerializer.Deserialize<TokenPayload>(payloadBytes);
            if (payload is null || payload.ExpiresAtUtc < DateTime.UtcNow) return null;

            return _usersByEmail.TryGetValue(payload.Email, out var stored) ? stored.Profile : null;
        }
        catch
        {
            return null;
        }
    }

    public IReadOnlyList<AuthUserDto> ListUsers(string? customerTokenFilter = null) =>
        _usersByEmail.Values
            .Select(u => u.Profile)
            .Where(u => string.IsNullOrWhiteSpace(customerTokenFilter) || u.CustomerToken == customerTokenFilter)
            .OrderBy(u => u.Status == "Silindi")
            .ThenByDescending(u => u.CreatedAtUtc)
            .ToList();

    public AuthUserDto? FindById(string id) =>
        _usersByEmail.Values.FirstOrDefault(u => u.Profile.Id == id)?.Profile;

    public AuthUserDto? UpdateUser(string id, UpdateUserRequestDto req, string? orgId, string? orgName, string? customerToken)
    {
        var existing = _usersByEmail.Values.FirstOrDefault(u => u.Profile.Id == id);
        if (existing is null) return null;

        var updatedProfile = existing.Profile with
        {
            FullName = string.IsNullOrWhiteSpace(req.FullName) ? existing.Profile.FullName : req.FullName.Trim(),
            SystemRole = string.IsNullOrWhiteSpace(req.SystemRole) ? existing.Profile.SystemRole : req.SystemRole.Trim(),
            Status = req.Status is "Aktif" or "Pasif" or "Silindi" ? req.Status : existing.Profile.Status,
            OrgId = orgId ?? existing.Profile.OrgId,
            OrgName = orgName ?? existing.Profile.OrgName,
            CustomerToken = customerToken ?? existing.Profile.CustomerToken,
            Country = req.Country ?? existing.Profile.Country,
            City = req.City ?? existing.Profile.City,
            District = req.District ?? existing.Profile.District
        };

        var newHash = !string.IsNullOrWhiteSpace(req.NewPassword)
            ? HashPassword(req.NewPassword.Trim())
            : existing.PasswordHash;

        _usersByEmail[updatedProfile.Email.Trim()] = new StoredUser
        {
            Profile = updatedProfile,
            PasswordHash = newHash,
            TwoFactorSecret = existing.TwoFactorSecret
        };
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return updatedProfile;
    }

    public AuthUserDto? AssignUserOrganization(string id, string orgId, string orgName, string customerToken, string role = "CompanyAdmin")
    {
        var existing = _usersByEmail.Values.FirstOrDefault(u => u.Profile.Id == id);
        if (existing is null) return null;
        var updated = existing.Profile with
        {
            Role = role,
            OrgId = orgId,
            OrgName = orgName,
            OrgType = "Müşteri",
            CustomerToken = customerToken
        };
        _usersByEmail[updated.Email.Trim()] = new StoredUser
        {
            Profile = updated,
            PasswordHash = existing.PasswordHash,
            TwoFactorSecret = existing.TwoFactorSecret
        };
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return updated;
    }

    public AuthUserDto? SetUserStatus(string id, string status)
    {
        var existing = _usersByEmail.Values.FirstOrDefault(u => u.Profile.Id == id);
        if (existing is null) return null;
        if (existing.Profile.Id == "USR-ROOT" && status == "Silindi") return null;

        var updated = existing.Profile with { Status = status };
        _usersByEmail[updated.Email.Trim()] = new StoredUser { Profile = updated, PasswordHash = existing.PasswordHash, TwoFactorSecret = existing.TwoFactorSecret };
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return updated;
    }

    public bool RestoreUser(string id) => SetUserStatus(id, "Aktif") is not null;

    public bool PermanentDeleteUser(string id)
    {
        var existing = _usersByEmail.Values.FirstOrDefault(u => u.Profile.Id == id);
        if (existing is null || existing.Profile.Id == "USR-ROOT") return false;
        if (!_usersByEmail.TryRemove(existing.Profile.Email.Trim(), out _)) return false;
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return true;
    }

    public UserInvitationDto CreateInvitation(UserInvitationDto inv)
    {
        _invitations[inv.Id] = inv;
        PersistentStoreHelper.Save(InvitationsFileName, _invitations.Values.ToList());
        return inv;
    }

    public IReadOnlyList<UserInvitationDto> ListInvitations(string? customerTokenFilter = null) =>
        _invitations.Values
            .Where(i => string.IsNullOrWhiteSpace(customerTokenFilter) || i.CustomerToken == customerTokenFilter)
            .OrderByDescending(i => i.CreatedAtUtc)
            .ToList();

    public bool DeleteInvitation(string id)
    {
        var removed = _invitations.TryRemove(id, out _);
        if (removed) PersistentStoreHelper.Save(InvitationsFileName, _invitations.Values.ToList());
        return removed;
    }

    private string GenerateToken(AuthUserDto user)
    {
        var payload = new TokenPayload(user.Email, DateTime.UtcNow.AddDays(7));
        var payloadBytes = JsonSerializer.SerializeToUtf8Bytes(payload);
        using var hmac = new HMACSHA256(_signingKey);
        var sig = hmac.ComputeHash(payloadBytes);
        return $"{Convert.ToBase64String(payloadBytes)}.{Convert.ToBase64String(sig)}";
    }

    private static string HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, 32);
        return $"{Convert.ToBase64String(salt)}:{Convert.ToBase64String(hash)}";
    }

    private static bool VerifyPassword(string password, string stored)
    {
        var parts = stored.Split(':');
        if (parts.Length != 2) return false;
        var salt = Convert.FromBase64String(parts[0]);
        var expected = Convert.FromBase64String(parts[1]);
        var actual = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, 32);
        return CryptographicOperations.FixedTimeEquals(actual, expected);
    }

    private sealed record TokenPayload(string Email, DateTime ExpiresAtUtc);
}
