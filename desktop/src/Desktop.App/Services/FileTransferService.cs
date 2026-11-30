using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR.Client;
using Shared.Contracts.Models;

namespace Desktop.App.Services;

public sealed class FileTransferService
{
    private const int ChunkSizeBytes = 256 * 1024; // 256 KB per SignalR message
    private readonly ConcurrentDictionary<string, FileStream> _incomingStreams = new();
    private readonly ConcurrentDictionary<string, string> _incomingPaths = new();

    public string ReceiveDirectory { get; }

    public FileTransferService()
    {
        var downloads = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.UserProfile),
            "Downloads",
            "ITPlatform-Received");
        Directory.CreateDirectory(downloads);
        ReceiveDirectory = downloads;
    }

    public async Task SendFileAsync(
        HubConnection hub,
        string sessionId,
        string localFilePath,
        Action<int, int>? onProgress = null,
        CancellationToken ct = default)
    {
        var fileInfo = new FileInfo(localFilePath);
        if (!fileInfo.Exists) throw new FileNotFoundException("Gönderilecek dosya bulunamadı.", localFilePath);

        var transferId = Guid.NewGuid().ToString("N")[..10];
        var totalChunks = Math.Max(1, (int)Math.Ceiling((double)fileInfo.Length / ChunkSizeBytes));
        var buffer = new byte[ChunkSizeBytes];

        await using var fs = File.OpenRead(localFilePath);
        for (var i = 0; i < totalChunks; i++)
        {
            ct.ThrowIfCancellationRequested();
            var bytesRead = await fs.ReadAsync(buffer.AsMemory(0, ChunkSizeBytes), ct);
            var chunkData = bytesRead == ChunkSizeBytes ? buffer : buffer[..bytesRead];

            var dto = new FileTransferChunkDto
            {
                SessionId = sessionId,
                TransferId = transferId,
                FileName = fileInfo.Name,
                TotalBytes = fileInfo.Length,
                ChunkIndex = i,
                TotalChunks = totalChunks,
                DataBase64 = Convert.ToBase64String(chunkData)
            };

            await hub.InvokeAsync("SendFileChunk", dto, ct);
            onProgress?.Invoke(i + 1, totalChunks);
        }
    }

    public async Task<FileTransferAckDto?> HandleIncomingChunkAsync(FileTransferChunkDto chunk)
    {
        var safeName = Path.GetFileName(chunk.FileName);
        if (string.IsNullOrWhiteSpace(safeName))
            safeName = $"file-{chunk.TransferId}.bin";

        var targetPath = _incomingPaths.GetOrAdd(
            chunk.TransferId,
            _ => Path.Combine(ReceiveDirectory, $"{DateTime.Now:HHmmss}-{safeName}"));

        var stream = _incomingStreams.GetOrAdd(
            chunk.TransferId,
            _ => new FileStream(targetPath, FileMode.Create, FileAccess.Write, FileShare.None));

        var bytes = Convert.FromBase64String(chunk.DataBase64);
        await stream.WriteAsync(bytes);

        if (chunk.ChunkIndex + 1 >= chunk.TotalChunks)
        {
            await stream.FlushAsync();
            await stream.DisposeAsync();
            _incomingStreams.TryRemove(chunk.TransferId, out _);
            _incomingPaths.TryRemove(chunk.TransferId, out _);

            return new FileTransferAckDto
            {
                SessionId = chunk.SessionId,
                TransferId = chunk.TransferId,
                FileName = safeName,
                Completed = true,
                SavedPath = targetPath
            };
        }

        return null;
    }
}
