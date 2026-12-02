using System.Globalization;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using Shared.Contracts.Models;

namespace Agent.Service.Services;

/// <summary>
/// Pure-C# cross-platform SNMPv2c (UDP/161) + ICMP poller for agentless network devices:
/// QNAP, NAS (Synology/TrueNAS), Firewalls (FortiGate/MikroTik/Sophos), Switches, and Network Printers.
/// </summary>
public static class SnmpPollerService
{
    public static async Task<List<SnmpPollResultDto>> PollAllAsync(
        IReadOnlyList<SnmpPollTargetDto> targets,
        string scannerDeviceId,
        CancellationToken ct)
    {
        if (targets.Count == 0) return [];

        using var gate = new SemaphoreSlim(4);
        var tasks = targets.Select(async t =>
        {
            await gate.WaitAsync(ct);
            try
            {
                return await PollSingleAsync(t, scannerDeviceId, ct);
            }
            catch (Exception ex)
            {
                return new SnmpPollResultDto
                {
                    TargetId = t.TargetId,
                    ScannerDeviceId = scannerDeviceId,
                    Reachable = false,
                    SnmpResponding = false,
                    StatusMessage = $"Tarama hatası: {ex.Message}",
                    PolledAtUtc = DateTime.UtcNow
                };
            }
            finally
            {
                gate.Release();
            }
        }).ToArray();

        return (await Task.WhenAll(tasks)).ToList();
    }

    private static async Task<SnmpPollResultDto> PollSingleAsync(
        SnmpPollTargetDto target,
        string scannerDeviceId,
        CancellationToken ct)
    {
        var ip = (target.IpAddress ?? string.Empty).Trim();
        var port = target.Port > 0 ? target.Port : 161;
        var community = string.IsNullOrWhiteSpace(target.Community) ? "public" : target.Community.Trim();

        // 1. ICMP Ping check
        var pingOk = false;
        var pingMs = 0.0;
        try
        {
            using var pinger = new Ping();
            var reply = await pinger.SendPingAsync(ip, 1800);
            if (reply.Status == IPStatus.Success)
            {
                pingOk = true;
                pingMs = reply.RoundtripTime;
            }
        }
        catch { }

        // 2. Standard MIB-II queries
        using var snmp = new SnmpV2Client(ip, port, community, timeoutMs: 2200);
        var sysDescr = await snmp.GetStringAsync("1.3.6.1.2.1.1.1.0", ct);
        var sysUpTicks = await snmp.GetLongAsync("1.3.6.1.2.1.1.3.0", ct);
        var sysName = await snmp.GetStringAsync("1.3.6.1.2.1.1.5.0", ct);
        var sysLocation = await snmp.GetStringAsync("1.3.6.1.2.1.1.6.0", ct);
        var ifNumber = await snmp.GetLongAsync("1.3.6.1.2.1.2.1.0", ct);

        var snmpOk = !string.IsNullOrWhiteSpace(sysDescr) || !string.IsNullOrWhiteSpace(sysName) || sysUpTicks.HasValue;
        var reachable = pingOk || snmpOk;

        if (!snmpOk)
        {
            return new SnmpPollResultDto
            {
                TargetId = target.TargetId,
                ScannerDeviceId = scannerDeviceId,
                Reachable = reachable,
                PingMs = pingMs,
                SnmpResponding = false,
                StatusMessage = pingOk
                    ? "Ping OK ancak SNMP yanıt vermedi (SNMP kapalı veya community hatalı olabilir)."
                    : "Cihaza ulaşılamıyor (Ping ve SNMP yanıt yok).",
                PolledAtUtc = DateTime.UtcNow
            };
        }

        var uptimeFormatted = sysUpTicks.HasValue ? FormatTimeTicks(sysUpTicks.Value) : string.Empty;
        double? cpuPct = null;
        double? memPct = null;
        double? tempC = null;
        var portSummary = string.Empty;
        var storageSummary = string.Empty;
        var diskHealthSummary = string.Empty;
        var tonerSummary = string.Empty;
        long? pageCount = null;
        long? activeSessions = null;

        var typeLower = (target.DeviceType ?? string.Empty).ToLowerInvariant();
        var descrLower = (sysDescr ?? string.Empty).ToLowerInvariant();

        // 3. Port count / Active ports (Switches, Firewalls, Routers, or when ifNumber > 0)
        if (typeLower.Contains("switch") || typeLower.Contains("firewall") || (ifNumber.HasValue && ifNumber.Value > 0 && ifNumber.Value <= 128))
        {
            var operStatuses = await snmp.WalkLongsAsync("1.3.6.1.2.1.2.2.1.8", maxEntries: 64, ct);
            if (operStatuses.Count > 0)
            {
                var upCount = operStatuses.Count(v => v.Value == 1);
                portSummary = $"{upCount} aktif / {operStatuses.Count} port";
            }
            else if (ifNumber.HasValue)
            {
                portSummary = $"{ifNumber.Value} arayüz";
            }
        }

        // 4. QNAP Enterprise MIB (1.3.6.1.4.1.24681.*)
        if (typeLower.Contains("qnap") || descrLower.Contains("qnap"))
        {
            var qCpu = await snmp.GetStringAsync("1.3.6.1.4.1.24681.1.2.1.0", ct);
            var qTemp = await snmp.GetStringAsync("1.3.6.1.4.1.24681.1.2.6.0", ct);
            var qTotalMem = await snmp.GetStringAsync("1.3.6.1.4.1.24681.1.2.2.0", ct);
            var qFreeMem = await snmp.GetStringAsync("1.3.6.1.4.1.24681.1.2.3.0", ct);

            cpuPct ??= ParseFirstDouble(qCpu);
            tempC ??= ParseFirstDouble(qTemp);

            var totMemVal = ParseFirstDouble(qTotalMem);
            var freeMemVal = ParseFirstDouble(qFreeMem);
            if (totMemVal.HasValue && freeMemVal.HasValue && totMemVal.Value > 0)
                memPct = Math.Round(((totMemVal.Value - freeMemVal.Value) / totMemVal.Value) * 100.0, 1);

            var diskStatuses = await snmp.WalkStringsAsync("1.3.6.1.4.1.24681.1.2.11.1.7", maxEntries: 16, ct);
            var diskTemps = await snmp.WalkStringsAsync("1.3.6.1.4.1.24681.1.2.11.1.3", maxEntries: 16, ct);
            if (diskStatuses.Count > 0)
            {
                var parts = new List<string>();
                for (var i = 0; i < diskStatuses.Count; i++)
                {
                    var st = diskStatuses[i].Value.Trim();
                    var dt = i < diskTemps.Count ? diskTemps[i].Value.Split(' ')[0] : string.Empty;
                    parts.Add(string.IsNullOrWhiteSpace(dt) ? $"Disk{i + 1}: {st}" : $"Disk{i + 1}: {st} ({dt})");
                }
                diskHealthSummary = string.Join(" | ", parts);
            }

            var volStatuses = await snmp.WalkStringsAsync("1.3.6.1.4.1.24681.1.2.17.1.6", maxEntries: 8, ct);
            var volTotal = await snmp.WalkStringsAsync("1.3.6.1.4.1.24681.1.2.17.1.4", maxEntries: 8, ct);
            var volFree = await snmp.WalkStringsAsync("1.3.6.1.4.1.24681.1.2.17.1.5", maxEntries: 8, ct);
            if (volTotal.Count > 0)
            {
                var vParts = new List<string>();
                for (var i = 0; i < volTotal.Count; i++)
                {
                    var st = i < volStatuses.Count ? volStatuses[i].Value.Trim() : "";
                    var fr = i < volFree.Count ? volFree[i].Value.Trim() : "";
                    vParts.Add($"Vol{i + 1}: {volTotal[i].Value.Trim()} (Boş: {fr}{(string.IsNullOrWhiteSpace(st) ? "" : ", " + st)})");
                }
                storageSummary = string.Join(" | ", vParts);
            }
        }

        // 5. Firewall specific (FortiGate Enterprise MIB 1.3.6.1.4.1.12356.101.4.1.*)
        if (typeLower.Contains("firewall") || descrLower.Contains("forti"))
        {
            var fgCpu = await snmp.GetLongAsync("1.3.6.1.4.1.12356.101.4.1.3.0", ct);
            var fgMem = await snmp.GetLongAsync("1.3.6.1.4.1.12356.101.4.1.4.0", ct);
            var fgSess = await snmp.GetLongAsync("1.3.6.1.4.1.12356.101.4.1.8.0", ct);
            if (fgCpu.HasValue) cpuPct = fgCpu.Value;
            if (fgMem.HasValue) memPct = fgMem.Value;
            if (fgSess.HasValue) activeSessions = fgSess.Value;
        }

        // 6. Network Printer (Printer-MIB 1.3.6.1.2.1.43.*)
        if (typeLower.Contains("yazıcı") || typeLower.Contains("yazici") || typeLower.Contains("printer") ||
            descrLower.Contains("printer") || descrLower.Contains("laserjet") || descrLower.Contains("kyocera") ||
            descrLower.Contains("ricoh") || descrLower.Contains("xerox") || descrLower.Contains("canon") || descrLower.Contains("epson"))
        {
            var pages = await snmp.GetLongAsync("1.3.6.1.2.1.43.10.2.1.4.1.1", ct);
            if (pages.HasValue && pages.Value >= 0) pageCount = pages.Value;

            var supplyNames = await snmp.WalkStringsAsync("1.3.6.1.2.1.43.11.1.1.6.1", maxEntries: 10, ct);
            var supplyMax = await snmp.WalkLongsAsync("1.3.6.1.2.1.43.11.1.1.8.1", maxEntries: 10, ct);
            var supplyCur = await snmp.WalkLongsAsync("1.3.6.1.2.1.43.11.1.1.9.1", maxEntries: 10, ct);

            if (supplyNames.Count > 0)
            {
                var toners = new List<string>();
                for (var i = 0; i < supplyNames.Count; i++)
                {
                    var sName = CleanSupplyName(supplyNames[i].Value);
                    if (string.IsNullOrWhiteSpace(sName)) continue;
                    var max = i < supplyMax.Count ? supplyMax[i].Value : 0;
                    var cur = i < supplyCur.Count ? supplyCur[i].Value : -1;
                    if (max > 0 && cur >= 0)
                    {
                        var pct = Math.Clamp((int)Math.Round(cur * 100.0 / max), 0, 100);
                        toners.Add($"{sName}: %{pct}");
                    }
                }
                tonerSummary = string.Join(" | ", toners.Take(6));
            }
        }

        // 7. Generic HOST-RESOURCES-MIB fallback (works on Synology, TrueNAS, MikroTik, Linux appliances, Switches)
        if (!cpuPct.HasValue)
        {
            var loads = await snmp.WalkLongsAsync("1.3.6.1.2.1.25.3.3.1.2", maxEntries: 16, ct);
            if (loads.Count > 0)
                cpuPct = Math.Round(loads.Average(x => x.Value), 1);
        }

        if (!memPct.HasValue || (string.IsNullOrWhiteSpace(storageSummary) && (typeLower.Contains("nas") || typeLower.Contains("qnap"))))
        {
            var descrList = await snmp.WalkStringsAsync("1.3.6.1.2.1.25.2.3.1.3", maxEntries: 20, ct);
            var unitList = await snmp.WalkLongsAsync("1.3.6.1.2.1.25.2.3.1.4", maxEntries: 20, ct);
            var sizeList = await snmp.WalkLongsAsync("1.3.6.1.2.1.25.2.3.1.5", maxEntries: 20, ct);
            var usedList = await snmp.WalkLongsAsync("1.3.6.1.2.1.25.2.3.1.6", maxEntries: 20, ct);

            var storageParts = new List<string>();
            for (var i = 0; i < descrList.Count; i++)
            {
                var d = descrList[i].Value.Trim();
                var unit = i < unitList.Count ? unitList[i].Value : 1;
                var size = i < sizeList.Count ? sizeList[i].Value : 0;
                var used = i < usedList.Count ? usedList[i].Value : 0;
                if (size <= 0 || unit <= 0) continue;

                var pct = Math.Round((used * 100.0) / size, 1);
                if (!memPct.HasValue && (d.Contains("Physical memory", StringComparison.OrdinalIgnoreCase) || d.Equals("RAM", StringComparison.OrdinalIgnoreCase)))
                {
                    memPct = pct;
                }
                else if (d.StartsWith("/") || d.Contains("volume", StringComparison.OrdinalIgnoreCase) || d.Contains("share", StringComparison.OrdinalIgnoreCase) || d.Contains("pool", StringComparison.OrdinalIgnoreCase))
                {
                    var totalGb = (size * (double)unit) / (1024d * 1024d * 1024d);
                    if (totalGb >= 5)
                    {
                        var usedGb = (used * (double)unit) / (1024d * 1024d * 1024d);
                        storageParts.Add($"{d}: {usedGb:F0}/{totalGb:F0} GB (%{pct:F0})");
                    }
                }
            }
            if (string.IsNullOrWhiteSpace(storageSummary) && storageParts.Count > 0)
                storageSummary = string.Join(" | ", storageParts.Take(4));
        }

        return new SnmpPollResultDto
        {
            TargetId = target.TargetId,
            ScannerDeviceId = scannerDeviceId,
            Reachable = true,
            PingMs = pingMs,
            SnmpResponding = true,
            SysName = sysName ?? string.Empty,
            SysDescr = sysDescr ?? string.Empty,
            SysLocation = sysLocation ?? string.Empty,
            UptimeFormatted = uptimeFormatted,
            CpuPercent = cpuPct,
            MemoryPercent = memPct,
            TemperatureC = tempC,
            PortSummary = portSummary,
            StorageSummary = storageSummary,
            DiskHealthSummary = diskHealthSummary,
            TonerSummary = tonerSummary,
            PageCount = pageCount,
            ActiveSessions = activeSessions,
            StatusMessage = "SNMP verileri başarıyla alındı.",
            PolledAtUtc = DateTime.UtcNow
        };
    }

    private static string FormatTimeTicks(long ticks)
    {
        var totalSeconds = ticks / 100;
        var ts = TimeSpan.FromSeconds(totalSeconds);
        return ts.Days > 0
            ? $"{ts.Days}g {ts.Hours}s {ts.Minutes}dk"
            : $"{ts.Hours}s {ts.Minutes}dk";
    }

    private static double? ParseFirstDouble(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var m = Regex.Match(raw, @"-?\d+(\.\d+)?");
        return m.Success && double.TryParse(m.Value, NumberStyles.Any, CultureInfo.InvariantCulture, out var val) ? val : null;
    }

    private static string CleanSupplyName(string raw)
    {
        var s = raw.Trim().Replace("\0", "");
        if (s.Length > 28) s = s[..28];
        return s;
    }

    /// <summary>
    /// Minimal pure-C# SNMPv2c UDP client supporting GetRequest (0xA0) and GetNextRequest (0xA1).
    /// </summary>
    private sealed class SnmpV2Client(string host, int port, string community, int timeoutMs) : IDisposable
    {
        private readonly UdpClient _udp = new();
        private int _reqId = Random.Shared.Next(1000, 999999);

        public async Task<string?> GetStringAsync(string oid, CancellationToken ct)
        {
            var vb = await SendSnmpAsync(0xA0, oid, ct);
            return vb?.StringValue;
        }

        public async Task<long?> GetLongAsync(string oid, CancellationToken ct)
        {
            var vb = await SendSnmpAsync(0xA0, oid, ct);
            return vb?.LongValue;
        }

        public async Task<List<(string Oid, string Value)>> WalkStringsAsync(string rootOid, int maxEntries, CancellationToken ct)
        {
            var list = new List<(string, string)>();
            var current = rootOid;
            for (var i = 0; i < maxEntries; i++)
            {
                var vb = await SendSnmpAsync(0xA1, current, ct);
                if (vb is null || !vb.Oid.StartsWith(rootOid + ".", StringComparison.Ordinal) || vb.Oid == current)
                    break;
                if (!string.IsNullOrWhiteSpace(vb.StringValue))
                    list.Add((vb.Oid, vb.StringValue));
                current = vb.Oid;
            }
            return list;
        }

        public async Task<List<(string Oid, long Value)>> WalkLongsAsync(string rootOid, int maxEntries, CancellationToken ct)
        {
            var list = new List<(string, long)>();
            var current = rootOid;
            for (var i = 0; i < maxEntries; i++)
            {
                var vb = await SendSnmpAsync(0xA1, current, ct);
                if (vb is null || !vb.Oid.StartsWith(rootOid + ".", StringComparison.Ordinal) || vb.Oid == current)
                    break;
                if (vb.LongValue.HasValue)
                    list.Add((vb.Oid, vb.LongValue.Value));
                current = vb.Oid;
            }
            return list;
        }

        private async Task<VarBind?> SendSnmpAsync(byte pduType, string oid, CancellationToken ct)
        {
            try
            {
                if (!IPAddress.TryParse(host, out var ipAddr))
                {
                    var addrs = await Dns.GetHostAddressesAsync(host, ct);
                    ipAddr = addrs.FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork);
                    if (ipAddr is null) return null;
                }

                var reqId = Interlocked.Increment(ref _reqId);
                var packet = BuildRequestPacket(pduType, reqId, community, oid);
                var endpoint = new IPEndPoint(ipAddr, port);

                await _udp.SendAsync(packet, packet.Length, endpoint);
                using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                cts.CancelAfter(timeoutMs);
                var result = await _udp.ReceiveAsync(cts.Token);
                return ParseResponsePacket(result.Buffer);
            }
            catch
            {
                return null;
            }
        }

        private static byte[] BuildRequestPacket(byte pduType, int requestId, string community, string oid)
        {
            var oidBytes = EncodeOid(oid);
            var varBind = WrapTlv(0x30, Concat(WrapTlv(0x06, oidBytes), [0x05, 0x00]));
            var varBindList = WrapTlv(0x30, varBind);
            var pduBody = Concat(
                WrapTlv(0x02, EncodeInt(requestId)),
                WrapTlv(0x02, [0x00]), // error-status
                WrapTlv(0x02, [0x00]), // error-index
                varBindList);
            var pdu = WrapTlv(pduType, pduBody);

            var msgBody = Concat(
                WrapTlv(0x02, [0x01]), // SNMPv2c = 1
                WrapTlv(0x04, Encoding.ASCII.GetBytes(community)),
                pdu);
            return WrapTlv(0x30, msgBody);
        }

        private static VarBind? ParseResponsePacket(byte[] buf)
        {
            var pos = 0;
            if (!ReadTlv(buf, ref pos, out var msgTag, out var msgLen) || msgTag != 0x30) return null;
            var msgEnd = pos + msgLen;

            // Skip version + community
            if (!ReadTlv(buf, ref pos, out _, out var verLen)) return null;
            pos += verLen;
            if (!ReadTlv(buf, ref pos, out _, out var commLen)) return null;
            pos += commLen;

            // PDU (0xA2 = GetResponse)
            if (!ReadTlv(buf, ref pos, out var pduTag, out _) || pduTag != 0xA2) return null;

            // Skip reqId, check errorStatus, skip errorIndex
            if (!ReadTlv(buf, ref pos, out _, out var rLen)) return null;
            pos += rLen;
            if (!ReadTlv(buf, ref pos, out _, out var errLen)) return null;
            var errStatus = DecodeSignedLong(buf, pos, errLen);
            pos += errLen;
            if (errStatus != 0) return null;
            if (!ReadTlv(buf, ref pos, out _, out var idxLen)) return null;
            pos += idxLen;

            // VarBindList -> first VarBind
            if (!ReadTlv(buf, ref pos, out var vblTag, out _) || vblTag != 0x30) return null;
            if (!ReadTlv(buf, ref pos, out var vbTag, out _) || vbTag != 0x30) return null;
            if (!ReadTlv(buf, ref pos, out var oidTag, out var oidLen) || oidTag != 0x06) return null;
            var oidStr = DecodeOid(buf, pos, oidLen);
            pos += oidLen;

            if (pos >= msgEnd || !ReadTlv(buf, ref pos, out var valTag, out var valLen)) return null;
            // NoSuchObject / NoSuchInstance / EndOfMibView / Null
            if (valTag is 0x80 or 0x81 or 0x82 or 0x05) return null;

            return valTag switch
            {
                0x02 => new VarBind(oidStr, DecodeSignedLong(buf, pos, valLen), DecodeSignedLong(buf, pos, valLen).ToString(CultureInfo.InvariantCulture)),
                0x41 or 0x42 or 0x43 or 0x46 => new VarBind(oidStr, DecodeUnsignedLong(buf, pos, valLen), DecodeUnsignedLong(buf, pos, valLen).ToString(CultureInfo.InvariantCulture)),
                0x04 => new VarBind(oidStr, null, Encoding.UTF8.GetString(buf, pos, valLen).Trim('\0', ' ', '\r', '\n')),
                0x06 => new VarBind(oidStr, null, DecodeOid(buf, pos, valLen)),
                _ => null
            };
        }

        private static bool ReadTlv(byte[] buf, ref int pos, out byte tag, out int length)
        {
            tag = 0;
            length = 0;
            if (pos + 2 > buf.Length) return false;
            tag = buf[pos++];
            var first = buf[pos++];
            if ((first & 0x80) == 0)
            {
                length = first;
            }
            else
            {
                var count = first & 0x7F;
                if (count == 0 || count > 4 || pos + count > buf.Length) return false;
                for (var i = 0; i < count; i++)
                    length = (length << 8) | buf[pos++];
            }
            return pos + length <= buf.Length;
        }

        private static byte[] WrapTlv(byte tag, byte[] content)
        {
            var lenBytes = EncodeLength(content.Length);
            var res = new byte[1 + lenBytes.Length + content.Length];
            res[0] = tag;
            Buffer.BlockCopy(lenBytes, 0, res, 1, lenBytes.Length);
            Buffer.BlockCopy(content, 0, res, 1 + lenBytes.Length, content.Length);
            return res;
        }

        private static byte[] EncodeLength(int len)
        {
            if (len < 128) return [(byte)len];
            if (len < 256) return [0x81, (byte)len];
            return [0x82, (byte)((len >> 8) & 0xFF), (byte)(len & 0xFF)];
        }

        private static byte[] EncodeInt(int value)
        {
            var bytes = BitConverter.GetBytes(value);
            if (BitConverter.IsLittleEndian) Array.Reverse(bytes);
            var start = 0;
            while (start < bytes.Length - 1 && bytes[start] == 0 && (bytes[start + 1] & 0x80) == 0)
                start++;
            return bytes[start..];
        }

        private static byte[] EncodeOid(string oid)
        {
            var parts = oid.Split('.', StringSplitOptions.RemoveEmptyEntries).Select(uint.Parse).ToArray();
            var list = new List<byte> { (byte)(parts[0] * 40 + parts[1]) };
            for (var i = 2; i < parts.Length; i++)
            {
                var v = parts[i];
                var stack = new Stack<byte>();
                stack.Push((byte)(v & 0x7F));
                v >>= 7;
                while (v > 0)
                {
                    stack.Push((byte)((v & 0x7F) | 0x80));
                    v >>= 7;
                }
                list.AddRange(stack);
            }
            return list.ToArray();
        }

        private static string DecodeOid(byte[] buf, int offset, int len)
        {
            if (len <= 0) return string.Empty;
            var sb = new StringBuilder();
            sb.Append(buf[offset] / 40).Append('.').Append(buf[offset] % 40);
            uint val = 0;
            for (var i = 1; i < len; i++)
            {
                var b = buf[offset + i];
                val = (val << 7) | (uint)(b & 0x7F);
                if ((b & 0x80) == 0)
                {
                    sb.Append('.').Append(val);
                    val = 0;
                }
            }
            return sb.ToString();
        }

        private static long DecodeSignedLong(byte[] buf, int offset, int len)
        {
            if (len <= 0) return 0;
            long val = (buf[offset] & 0x80) != 0 ? -1 : 0;
            for (var i = 0; i < len; i++)
                val = (val << 8) | buf[offset + i];
            return val;
        }

        private static long DecodeUnsignedLong(byte[] buf, int offset, int len)
        {
            ulong val = 0;
            for (var i = 0; i < len; i++)
                val = (val << 8) | buf[offset + i];
            return val > long.MaxValue ? long.MaxValue : (long)val;
        }

        private static byte[] Concat(params byte[][] arrays)
        {
            var total = arrays.Sum(a => a.Length);
            var res = new byte[total];
            var offset = 0;
            foreach (var a in arrays)
            {
                Buffer.BlockCopy(a, 0, res, offset, a.Length);
                offset += a.Length;
            }
            return res;
        }

        public void Dispose() => _udp.Dispose();

        private sealed record VarBind(string Oid, long? LongValue, string? StringValue);
    }
}
