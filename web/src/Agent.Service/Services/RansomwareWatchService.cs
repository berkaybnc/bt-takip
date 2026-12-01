using System.Collections.Concurrent;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

/// <summary>
/// Real-time FileSystemWatcher monitor that detects ransomware-like mass renames,
/// known encrypted extensions, or ransom notes in user document folders.
/// </summary>
public sealed class RansomwareWatchService : IDisposable
{
    private static readonly HashSet<string> SuspiciousExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".locked", ".encrypted", ".crypt", ".crypto", ".locky", ".wannacry", ".ryuk",
        ".blackcat", ".akira", ".enc", ".crypted", ".cerber", ".zepto"
    };

    private static readonly string[] RansomNoteTokens =
        ["readme_decrypt", "how_to_decrypt", "restore_files", "decrypt_instructions", "recover_files"];

    private readonly List<FileSystemWatcher> _watchers = [];
    private readonly ConcurrentQueue<DateTime> _recentMutations = new();
    private DateTime _lastAlertUtc = DateTime.MinValue;
    private string _deviceId = string.Empty;
    private string _hostname = Environment.MachineName;
    private Func<RansomwareAlertDto, Task>? _onAlert;

    public void Start(string deviceId, string hostname, Func<RansomwareAlertDto, Task> onAlert)
    {
        _deviceId = deviceId;
        _hostname = hostname;
        _onAlert = onAlert;

        var dirs = new[]
        {
            Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments),
            Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
        }.Where(d => !string.IsNullOrWhiteSpace(d) && Directory.Exists(d)).Distinct();

        foreach (var dir in dirs)
        {
            try
            {
                var w = new FileSystemWatcher(dir)
                {
                    IncludeSubdirectories = true,
                    NotifyFilter = NotifyFilters.FileName | NotifyFilters.LastWrite,
                    EnableRaisingEvents = true
                };
                w.Created += (_, e) => InspectEvent(e.FullPath);
                w.Renamed += (_, e) => InspectEvent(e.FullPath);
                w.Changed += (_, e) => InspectEvent(e.FullPath);
                _watchers.Add(w);
            }
            catch
            {
                // Skip inaccessible user directories
            }
        }
    }

    private void InspectEvent(string fullPath)
    {
        try
        {
            var now = DateTime.UtcNow;
            var fileName = Path.GetFileName(fullPath);
            var ext = Path.GetExtension(fullPath);

            var isSuspiciousExt = !string.IsNullOrWhiteSpace(ext) && SuspiciousExtensions.Contains(ext);
            var isRansomNote = RansomNoteTokens.Any(t => fileName.Contains(t, StringComparison.OrdinalIgnoreCase));

            _recentMutations.Enqueue(now);
            while (_recentMutations.TryPeek(out var oldest) && (now - oldest).TotalSeconds > 10)
                _recentMutations.TryDequeue(out _);

            var burstCount = _recentMutations.Count;
            if (!isSuspiciousExt && !isRansomNote && burstCount < 25) return;
            if ((now - _lastAlertUtc).TotalSeconds < 30) return;

            _lastAlertUtc = now;
            var reason = isSuspiciousExt
                ? $"Bilinen fidye yazılımı uzantısı tespit edildi: {fileName}"
                : isRansomNote
                    ? $"Fidye notu dosyası algılandı: {fileName}"
                    : $"10 saniye içinde {burstCount} adet hızlı dosya değişikliği (toplu şifreleme şüphesi).";

            var alert = new RansomwareAlertDto
            {
                DeviceId = _deviceId,
                Hostname = _hostname,
                AffectedDirectory = Path.GetDirectoryName(fullPath) ?? fullPath,
                ModifiedFilesPerMinute = Math.Max(1, burstCount * 6),
                SuspiciousExtension = isSuspiciousExt ? ext : (isRansomNote ? fileName : reason),
                DetectedAtUtc = now
            };

            if (_onAlert is not null)
                _ = Task.Run(() => _onAlert(alert));
        }
        catch { }
    }

    public void Dispose()
    {
        foreach (var w in _watchers) w.Dispose();
        _watchers.Clear();
    }
}
