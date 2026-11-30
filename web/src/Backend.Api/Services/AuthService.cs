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
    public string? OrgId { get; init; }
    public string? OrgName { get; init; }
    public string? CustomerToken { get; init; }
}

public sealed record LoginRequestDto(string Email, string Password);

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
    }

    private const string UsersFileName = "users.json";
    private readonly ConcurrentDictionary<string, StoredUser> _usersByEmail = new(StringComparer.OrdinalIgnoreCase);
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

        // Ensure configured SuperAdmin always exists
        var superEmail = Environment.GetEnvironmentVariable("SUPERADMIN_EMAIL") ?? "admin@bttakip.local";
        var superPassword = Environment.GetEnvironmentVariable("SUPERADMIN_PASSWORD") ?? "Admin123!";
        if (!_usersByEmail.ContainsKey(superEmail.Trim()))
        {
            RegisterUser(new AuthUserDto
            {
                Id = "USR-ROOT",
                Email = superEmail,
                FullName = "Sistem Yöneticisi (Süper Admin)",
                Role = "SuperAdmin"
            }, superPassword);
        }
    }

    public AuthUserDto RegisterUser(AuthUserDto profile, string plainPassword)
    {
        var stored = new StoredUser
        {
            Profile = profile,
            PasswordHash = HashPassword(plainPassword)
        };
        _usersByEmail[profile.Email.Trim()] = stored;
        PersistentStoreHelper.Save(UsersFileName, _usersByEmail.Values.ToList());
        return profile;
    }

    public (string Token, AuthUserDto User)? Authenticate(string email, string password)
    {
        if (!_usersByEmail.TryGetValue(email.Trim(), out var stored)) return null;
        if (!VerifyPassword(password, stored.PasswordHash)) return null;
        var token = GenerateToken(stored.Profile);
        return (token, stored.Profile);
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
            .OrderBy(u => u.Role)
            .ThenBy(u => u.Email)
            .ToList();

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
