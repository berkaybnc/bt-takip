using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class CredentialVaultService
{
    private sealed class VaultRecord
    {
        public required string Id { get; init; }
        public required string Title { get; init; }
        public required string TargetHost { get; init; }
        public required string Protocol { get; init; }
        public required string Username { get; init; }
        public required string Notes { get; init; }
        public required byte[] Nonce { get; init; }
        public required byte[] Ciphertext { get; init; }
        public required byte[] Tag { get; init; }
        public DateTime CreatedAtUtc { get; init; } = DateTime.UtcNow;
        public int AccessCount { get; set; }
    }

    private const string VaultFile = "vault.json";
    private readonly byte[] _masterKey;
    private readonly ConcurrentDictionary<string, VaultRecord> _records = new();
    private readonly ConcurrentQueue<string> _auditLog = new();

    public CredentialVaultService(IConfiguration config)
    {
        var configuredKey = config["Vault:MasterKey"];
        if (!string.IsNullOrWhiteSpace(configuredKey))
        {
            _masterKey = SHA256.HashData(Encoding.UTF8.GetBytes(configuredKey));
        }
        else
        {
            _masterKey = SHA256.HashData(Encoding.UTF8.GetBytes("BT-Takip-Vault-Default-Key-2026!"));
        }

        foreach (var rec in PersistentStoreHelper.Load<List<VaultRecord>>(VaultFile) ?? [])
        {
            _records[rec.Id] = rec;
        }
    }

    public CredentialSummaryDto AddCredential(CreateCredentialRequestDto req)
    {
        var id = Guid.NewGuid().ToString("N")[..8].ToUpperInvariant();
        var plainBytes = Encoding.UTF8.GetBytes(req.PlainSecret);
        var nonce = RandomNumberGenerator.GetBytes(12); // 96-bit GCM nonce
        var ciphertext = new byte[plainBytes.Length];
        var tag = new byte[16]; // 128-bit GCM auth tag

        using (var aes = new AesGcm(_masterKey, 16))
        {
            aes.Encrypt(nonce, plainBytes, ciphertext, tag);
        }

        var record = new VaultRecord
        {
            Id = id,
            Title = req.Title,
            TargetHost = req.TargetHost,
            Protocol = req.Protocol,
            Username = req.Username,
            Notes = req.Notes,
            Nonce = nonce,
            Ciphertext = ciphertext,
            Tag = tag
        };

        _records[id] = record;
        PersistentStoreHelper.Save(VaultFile, _records.Values.ToList());
        LogAudit($"CREATED credential #{id} ({req.Title} - {req.Protocol}://{req.TargetHost})");
        return ToSummary(record);
    }

    public IReadOnlyList<CredentialSummaryDto> ListCredentials() =>
        _records.Values.OrderByDescending(r => r.CreatedAtUtc).Select(ToSummary).ToList();

    public (CredentialSummaryDto Summary, string PlainSecret)? RevealSecret(string id, string actor)
    {
        if (!_records.TryGetValue(id, out var record)) return null;

        var plainBytes = new byte[record.Ciphertext.Length];
        using (var aes = new AesGcm(_masterKey, 16))
        {
            aes.Decrypt(record.Nonce, record.Ciphertext, record.Tag, plainBytes);
        }

        record.AccessCount++;
        LogAudit($"REVEALED credential #{id} ({record.Title}) by {actor}");
        return (ToSummary(record), Encoding.UTF8.GetString(plainBytes));
    }

    public bool DeleteCredential(string id)
    {
        var removed = _records.TryRemove(id, out _);
        if (removed)
        {
            PersistentStoreHelper.Save(VaultFile, _records.Values.ToList());
            LogAudit($"DELETED credential #{id}");
        }
        return removed;
    }

    public IReadOnlyList<string> GetAuditLog() => _auditLog.Reverse().Take(100).ToList();

    private void LogAudit(string entry)
    {
        _auditLog.Enqueue($"[{DateTime.UtcNow:yyyy-MM-dd HH:mm:ss}Z] {entry}");
        while (_auditLog.Count > 250) _auditLog.TryDequeue(out _);
    }

    private static CredentialSummaryDto ToSummary(VaultRecord r) => new()
    {
        Id = r.Id,
        Title = r.Title,
        TargetHost = r.TargetHost,
        Protocol = r.Protocol,
        Username = r.Username,
        Notes = r.Notes,
        CreatedAtUtc = r.CreatedAtUtc,
        AccessCount = r.AccessCount
    };
}
