using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using Shared.Contracts.Models;

namespace Backend.Api.Services;

public sealed class GeoLocationService
{
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(5) };
    private readonly ConcurrentDictionary<string, DeviceLocationDto> _cache = new();

    public static string? ExtractClientIp(HttpContext? ctx)
    {
        if (ctx is null) return null;

        var cfIp = ctx.Request.Headers["CF-Connecting-IP"].FirstOrDefault()?.Trim();
        if (IsPublicIp(cfIp)) return cfIp;

        var xff = ctx.Request.Headers["X-Forwarded-For"].FirstOrDefault();
        if (!string.IsNullOrWhiteSpace(xff))
        {
            foreach (var part in xff.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
            {
                if (IsPublicIp(part)) return part;
            }
        }

        var remote = ctx.Connection.RemoteIpAddress?.ToString();
        return IsPublicIp(remote) ? remote : null;
    }

    private static bool IsPublicIp(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        if (!IPAddress.TryParse(raw, out var ip)) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (IPAddress.IsLoopback(ip)) return false;

        var bytes = ip.GetAddressBytes();
        if (bytes.Length == 4)
        {
            if (bytes[0] == 10) return false;
            if (bytes[0] == 127) return false;
            if (bytes[0] == 169 && bytes[1] == 254) return false;
            if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return false;
            if (bytes[0] == 192 && bytes[1] == 168) return false;
        }

        return true;
    }

    public async Task<DeviceLocationDto?> ResolveAsync(string? ip)
    {
        if (!IsPublicIp(ip)) return null;
        var cleanIp = ip!.Trim();

        if (_cache.TryGetValue(cleanIp, out var cached) &&
            (DateTime.UtcNow - cached.ResolvedAtUtc).TotalHours < 24)
        {
            return cached;
        }

        try
        {
            var url = $"http://ip-api.com/json/{Uri.EscapeDataString(cleanIp)}?fields=status,country,regionName,city,lat,lon,isp,query&lang=tr";
            var json = await _http.GetStringAsync(url);
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (!root.TryGetProperty("status", out var st) || st.GetString() != "success")
                return null;

            var loc = new DeviceLocationDto
            {
                PublicIp = root.TryGetProperty("query", out var q) ? q.GetString() ?? cleanIp : cleanIp,
                City = root.TryGetProperty("city", out var c) ? c.GetString() ?? string.Empty : string.Empty,
                Region = root.TryGetProperty("regionName", out var r) ? r.GetString() ?? string.Empty : string.Empty,
                Country = root.TryGetProperty("country", out var co) ? co.GetString() ?? string.Empty : string.Empty,
                Isp = root.TryGetProperty("isp", out var isp) ? isp.GetString() ?? string.Empty : string.Empty,
                Latitude = root.TryGetProperty("lat", out var lat) ? lat.GetDouble() : 0,
                Longitude = root.TryGetProperty("lon", out var lon) ? lon.GetDouble() : 0,
                ResolvedAtUtc = DateTime.UtcNow
            };

            if (loc.Latitude == 0 && loc.Longitude == 0) return null;
            _cache[cleanIp] = loc;
            return loc;
        }
        catch
        {
            return null;
        }
    }
}
