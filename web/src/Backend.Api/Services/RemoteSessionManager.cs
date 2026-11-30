using System.Collections.Concurrent;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class RemoteSessionState
{
    public required string SessionId { get; init; }
    public required string HostRemoteId { get; init; }
    public required string HostConnectionId { get; init; }
    public required string ViewerConnectionId { get; init; }
    public required string RequesterName { get; init; }
    public required string Mode { get; init; }
    public string Status { get; set; } = "Pending"; // Pending | Active | Rejected | Closed
    public DateTime StartedAtUtc { get; init; } = DateTime.UtcNow;
}

public sealed class RemoteSessionManager
{
    private readonly ConcurrentDictionary<string, RemoteSessionState> _sessions = new();

    public RemoteSessionState CreateSession(
        RemoteSessionRequestDto request,
        string hostConnectionId,
        string viewerConnectionId)
    {
        var state = new RemoteSessionState
        {
            SessionId = request.SessionId,
            HostRemoteId = request.TargetRemoteId,
            HostConnectionId = hostConnectionId,
            ViewerConnectionId = viewerConnectionId,
            RequesterName = request.RequesterName,
            Mode = request.Mode,
            Status = "Pending"
        };

        _sessions[state.SessionId] = state;
        return state;
    }

    public RemoteSessionState? GetSession(string sessionId) =>
        _sessions.TryGetValue(sessionId, out var session) ? session : null;

    public RemoteSessionState? SetStatus(string sessionId, string status)
    {
        if (_sessions.TryGetValue(sessionId, out var session))
        {
            session.Status = status;
            return session;
        }
        return null;
    }

    public RemoteSessionState? CloseSession(string sessionId)
    {
        if (_sessions.TryRemove(sessionId, out var session))
        {
            session.Status = "Closed";
            return session;
        }
        return null;
    }

    public IReadOnlyList<RemoteSessionState> CloseSessionsForConnection(string connectionId)
    {
        var affected = _sessions.Values
            .Where(s => s.HostConnectionId == connectionId || s.ViewerConnectionId == connectionId)
            .ToList();

        foreach (var s in affected)
        {
            if (_sessions.TryRemove(s.SessionId, out var removed))
            {
                removed.Status = "Closed";
            }
        }

        return affected;
    }

    public IReadOnlyList<ActiveRemoteSessionDto> GetActiveSessions() =>
        _sessions.Values
            .OrderByDescending(s => s.StartedAtUtc)
            .Select(s => new ActiveRemoteSessionDto
            {
                SessionId = s.SessionId,
                HostRemoteId = s.HostRemoteId,
                RequesterName = s.RequesterName,
                Mode = s.Mode,
                Status = s.Status,
                StartedAtUtc = s.StartedAtUtc
            })
            .ToList();
}
