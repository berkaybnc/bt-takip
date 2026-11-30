namespace Shared.Contracts.Models;

public sealed record RemoteSessionResponseDto
{
    public string SessionId { get; init; } = string.Empty;
    public string HostRemoteId { get; init; } = string.Empty;
    public bool Accepted { get; init; }
    public string Reason { get; init; } = string.Empty;
    public int ScreenWidth { get; init; }
    public int ScreenHeight { get; init; }
}

public sealed record RemoteFrameDto
{
    public string SessionId { get; init; } = string.Empty;
    public string ImageBase64 { get; init; } = string.Empty;
    public string Format { get; init; } = "jpeg";
    public int Width { get; init; }
    public int Height { get; init; }
    public long SequenceNumber { get; init; }
    public DateTime CapturedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed record RemoteInputEventDto
{
    public string SessionId { get; init; } = string.Empty;
    public string EventType { get; init; } = string.Empty; // MouseMove | MouseDown | MouseUp | MouseWheel | KeyDown | KeyUp
    public double NormalizedX { get; init; } // 0.0 - 1.0
    public double NormalizedY { get; init; } // 0.0 - 1.0
    public string Button { get; init; } = "Left"; // Left | Right | Middle
    public int WheelDelta { get; init; }
    public string Key { get; init; } = string.Empty;
}

public sealed record FileTransferChunkDto
{
    public string SessionId { get; init; } = string.Empty;
    public string TransferId { get; init; } = string.Empty;
    public string FileName { get; init; } = string.Empty;
    public long TotalBytes { get; init; }
    public int ChunkIndex { get; init; }
    public int TotalChunks { get; init; }
    public string DataBase64 { get; init; } = string.Empty;
}

public sealed record FileTransferAckDto
{
    public string SessionId { get; init; } = string.Empty;
    public string TransferId { get; init; } = string.Empty;
    public string FileName { get; init; } = string.Empty;
    public bool Completed { get; init; }
    public string SavedPath { get; init; } = string.Empty;
    public string? Error { get; init; }
}

public sealed record ActiveRemoteSessionDto
{
    public string SessionId { get; init; } = string.Empty;
    public string HostRemoteId { get; init; } = string.Empty;
    public string RequesterName { get; init; } = string.Empty;
    public string Mode { get; init; } = "RemoteControl";
    public string Status { get; init; } = "Pending"; // Pending | Active | Rejected | Closed
    public DateTime StartedAtUtc { get; init; } = DateTime.UtcNow;
}
