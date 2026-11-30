"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary } from "../types/api";

interface PerfPoint {
  timestampUtc: string;
  cpuUsagePercent: number;
  ramUsagePercent: number;
  diskUsagePercent: number;
  networkMbps: number;
}

interface DeviceSeries {
  deviceId: string;
  hostname: string;
  isOnline: boolean;
  networkMbps: number;
  points: PerfPoint[];
}

interface GlobalProcessRow {
  deviceId: string;
  hostname: string;
  pid: number;
  name: string;
  cpuPercent: number;
  memoryMb: number;
  status: string;
}

interface PerformanceOverviewResponse {
  windowHours: number;
  deviceCount: number;
  avgCpu: number;
  avgRam: number;
  avgDisk: number;
  avgNetworkMbps: number;
  series: DeviceSeries[];
  topProcesses: GlobalProcessRow[];
}

const SERIES_COLORS = [
  "#22c55e",
  "#3b82f6",
  "#f59e0b",
  "#ef4444",
  "#a855f7",
  "#06b6d4",
  "#ec4899",
  "#84cc16"
];

const TIMEFRAMES = [
  { label: "1s", hours: 1 },
  { label: "3s", hours: 3 },
  { label: "6s", hours: 6 },
  { label: "12s", hours: 12 },
  { label: "24s", hours: 24 }
];

export function PerformanceView({
  apiBase,
  devices,
  isSuperAdmin,
  companyFilter,
  onSelectAgent
}: {
  apiBase: string;
  devices: DeviceSummary[];
  isSuperAdmin: boolean;
  companyFilter: string;
  onSelectAgent: (device: DeviceSummary) => void;
}) {
  const [tab, setTab] = useState<"overview" | "benchmark">("overview");
  const [hours, setHours] = useState<number>(24);
  const [data, setData] = useState<PerformanceOverviewResponse | null>(null);
  const [procSort, setProcSort] = useState<"cpu" | "mem" | "name">("cpu");
  const [procSortDir, setProcSortDir] = useState<"desc" | "asc">("desc");

  const scopeQs = isSuperAdmin && companyFilter ? `&customerToken=${encodeURIComponent(companyFilter)}` : "";

  useEffect(() => {
    let active = true;
    const fetchPerf = async () => {
      try {
        const res = await authFetch(`${apiBase}/api/performance/overview?hours=${hours}${scopeQs}`);
        if (active && res.ok) setData(await res.json());
      } catch {
        // Keep last snapshot on transient error
      }
    };
    fetchPerf();
    const timer = setInterval(fetchPerf, 10000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [apiBase, hours, scopeQs]);

  const sortedProcesses = useMemo(() => {
    const list = [...(data?.topProcesses ?? [])];
    list.sort((a, b) => {
      const mul = procSortDir === "desc" ? -1 : 1;
      if (procSort === "name") return mul * a.name.localeCompare(b.name);
      if (procSort === "mem") return mul * (a.memoryMb - b.memoryMb);
      return mul * (a.cpuPercent - b.cpuPercent || a.memoryMb - b.memoryMb);
    });
    return list;
  }, [data, procSort, procSortDir]);

  const toggleSort = (col: "cpu" | "mem" | "name") => {
    if (procSort === col) {
      setProcSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setProcSort(col);
      setProcSortDir("desc");
    }
  };

  const openDeviceById = (deviceId: string) => {
    const found = devices.find((d) => d.deviceId === deviceId);
    if (found) onSelectAgent(found);
  };

  const series = data?.series ?? [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Top Tabs: Genel Bakış | Benchmark */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => setTab("overview")}
            style={{
              background: tab === "overview" ? "rgba(37, 99, 235, 0.16)" : "#18181b",
              border: tab === "overview" ? "1px solid #3b82f6" : "1px solid #27272a",
              color: tab === "overview" ? "#60a5fa" : "#a1a1aa",
              padding: "7px 14px",
              borderRadius: 7,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            〰 Genel Bakış
          </button>
          <button
            onClick={() => setTab("benchmark")}
            style={{
              background: tab === "benchmark" ? "rgba(37, 99, 235, 0.16)" : "#18181b",
              border: tab === "benchmark" ? "1px solid #3b82f6" : "1px solid #27272a",
              color: tab === "benchmark" ? "#60a5fa" : "#a1a1aa",
              padding: "7px 14px",
              borderRadius: 7,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            ⚡ Benchmark
          </button>
        </div>

        {/* Timeframe Selector (1s | 3s | 6s | 12s | 24s) */}
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 12, color: "#a1a1aa" }}>
            {data?.deviceCount ?? devices.length} cihaz izleniyor
          </span>
          <div style={{ display: "flex", background: "#141417", border: "1px solid #27272a", borderRadius: 7, padding: 2 }}>
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.hours}
                onClick={() => setHours(tf.hours)}
                style={{
                  background: hours === tf.hours ? "#1d4ed8" : "transparent",
                  color: hours === tf.hours ? "#ffffff" : "#a1a1aa",
                  border: "none",
                  borderRadius: 5,
                  padding: "4px 9px",
                  fontSize: 12,
                  fontWeight: hours === tf.hours ? 600 : 400,
                  cursor: "pointer"
                }}
              >
                {tf.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4 Top KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        <PerfKpi icon="⚙" iconBg="#172554" iconColor="#60a5fa" value={`${(data?.avgCpu ?? 0).toFixed(1)}%`} label="Ortalama CPU" />
        <PerfKpi icon="▤" iconBg="#14532d" iconColor="#4ade80" value={`${(data?.avgRam ?? 0).toFixed(1)}%`} label="Ortalama RAM" />
        <PerfKpi icon="⛁" iconBg="#431407" iconColor="#fb923c" value={`${(data?.avgDisk ?? 0).toFixed(1)}%`} label="Ortalama Disk" />
        <PerfKpi icon="〰" iconBg="#1e1b4b" iconColor="#818cf8" value={`${(data?.avgNetworkMbps ?? 0).toFixed(1)} Mbps`} label="Ortalama Network" />
      </div>

      {tab === "overview" ? (
        <>
          {/* 2x2 Multi-Device Chart Grid */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 14 }}>
            <MultiSeriesChartCard
              title="CPU Kullanımı"
              unit="%"
              maxY={100}
              warnLine={80}
              series={series}
              accessor={(p) => p.cpuUsagePercent}
              onSelectDevice={openDeviceById}
            />
            <MultiSeriesChartCard
              title="RAM Kullanımı"
              unit="%"
              maxY={100}
              warnLine={80}
              series={series}
              accessor={(p) => p.ramUsagePercent}
              onSelectDevice={openDeviceById}
            />
            <MultiSeriesChartCard
              title="Disk Kullanımı"
              unit="%"
              maxY={100}
              warnLine={80}
              series={series}
              accessor={(p) => p.diskUsagePercent}
              onSelectDevice={openDeviceById}
            />
            <MultiSeriesChartCard
              title="Network Trafiği"
              unit=" Mbps"
              maxY={null}
              warnLine={null}
              series={series}
              accessor={(p) => p.networkMbps}
              onSelectDevice={openDeviceById}
            />
          </div>

          {/* Bottom Table: En Çok CPU Kullanan İşlemler */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "#fafafa" }}>
                En Çok CPU Kullanan İşlemler ({sortedProcesses.length})
              </h3>
              <span style={{ fontSize: 11, color: "#71717a" }}>Tüm bağlı cihazlardan canlı süreç verisi</span>
            </div>

            {sortedProcesses.length === 0 ? (
              <div style={{ padding: "24px 0", textAlign: "center", color: "#71717a", fontSize: 13 }}>
                Süreç verisi bekleniyor (ajanlar her 60 saniyede bir süreç listesini gönderir).
              </div>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 12 }}>
                      <th style={{ padding: "8px 10px", cursor: "pointer" }} onClick={() => toggleSort("name")}>
                        İşlem Adı {procSort === "name" ? (procSortDir === "desc" ? "↓" : "↑") : "⇅"}
                      </th>
                      <th style={{ padding: "8px 10px" }}>Bilgisayar</th>
                      <th style={{ padding: "8px 10px", textAlign: "right", cursor: "pointer" }} onClick={() => toggleSort("cpu")}>
                        CPU % {procSort === "cpu" ? (procSortDir === "desc" ? "↓" : "↑") : "⇅"}
                      </th>
                      <th style={{ padding: "8px 10px", textAlign: "right", cursor: "pointer" }} onClick={() => toggleSort("mem")}>
                        Bellek (MB) {procSort === "mem" ? (procSortDir === "desc" ? "↓" : "↑") : "⇅"}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedProcesses.map((p, idx) => (
                      <tr key={`${p.deviceId}-${p.pid}-${idx}`} style={{ borderBottom: "1px solid #242429" }}>
                        <td style={{ padding: "9px 10px", fontWeight: 500, color: "#e4e4e7" }}>{p.name}</td>
                        <td style={{ padding: "9px 10px" }}>
                          <button
                            onClick={() => openDeviceById(p.deviceId)}
                            style={{
                              background: "transparent",
                              border: "none",
                              color: "#3b82f6",
                              cursor: "pointer",
                              padding: 0,
                              fontSize: 13,
                              fontWeight: 500
                            }}
                          >
                            {p.hostname}
                          </button>
                        </td>
                        <td style={{ padding: "9px 10px", textAlign: "right", fontFamily: "monospace", color: "#e4e4e7" }}>
                          {Number.isFinite(p.cpuPercent) ? `${p.cpuPercent.toFixed(1)}%` : "0.0%"}
                        </td>
                        <td style={{ padding: "9px 10px", textAlign: "right", fontFamily: "monospace", color: "#a1a1aa" }}>
                          {Number.isFinite(p.memoryMb) ? `${Math.round(p.memoryMb)} MB` : "0 MB"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : (
        /* Benchmark Tab */
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Donanım &amp; Performans Karşılaştırması (Benchmark)</h3>
          {devices.length === 0 ? (
            <div style={{ color: "#71717a", fontSize: 13, padding: "20px 0" }}>Karşılaştırılacak cihaz bulunmuyor.</div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 12 }}>
                    <th style={{ padding: 10 }}>Cihaz</th>
                    <th style={{ padding: 10 }}>İşlemci</th>
                    <th style={{ padding: 10 }}>Çekirdek</th>
                    <th style={{ padding: 10 }}>Toplam RAM</th>
                    <th style={{ padding: 10 }}>GPU</th>
                    <th style={{ padding: 10 }}>CPU / RAM / Disk</th>
                    <th style={{ padding: 10 }}>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map((d) => {
                    const inv = d.latestInventory;
                    const ramGb = inv && inv.totalRamMb > 0 ? `${(inv.totalRamMb / 1024).toFixed(1)} GB` : "-";
                    return (
                      <tr key={d.deviceId} style={{ borderBottom: "1px solid #242429" }}>
                        <td style={{ padding: 10 }}>
                          <button
                            onClick={() => onSelectAgent(d)}
                            style={{ background: "transparent", border: "none", color: "#60a5fa", fontWeight: 600, cursor: "pointer", padding: 0 }}
                          >
                            {d.hostname}
                          </button>
                        </td>
                        <td style={{ padding: 10, color: "#d4d4d8" }}>{inv?.cpuModel || "-"}</td>
                        <td style={{ padding: 10, fontFamily: "monospace" }}>{inv?.cpuCores ?? "-"}</td>
                        <td style={{ padding: 10, fontFamily: "monospace" }}>{ramGb}</td>
                        <td style={{ padding: 10, color: "#a1a1aa" }}>{inv?.gpuModel || "-"}</td>
                        <td style={{ padding: 10, fontFamily: "monospace", fontSize: 12 }}>
                          <span style={{ color: "#60a5fa" }}>{d.cpuUsagePercent.toFixed(0)}%</span> /{" "}
                          <span style={{ color: "#f59e0b" }}>{d.ramUsagePercent.toFixed(0)}%</span> /{" "}
                          <span style={{ color: "#4ade80" }}>{d.diskUsagePercent.toFixed(0)}%</span>
                        </td>
                        <td style={{ padding: 10 }}>
                          <span style={{ fontSize: 11, color: d.isOnline ? "#4ade80" : "#f87171", fontWeight: 600 }}>
                            {d.isOnline ? "● Çevrimiçi" : "● Çevrimdışı"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PerfKpi({
  icon,
  iconBg,
  iconColor,
  value,
  label
}: {
  icon: string;
  iconBg: string;
  iconColor: string;
  value: string;
  label: string;
}) {
  return (
    <div className="card" style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 12 }}>
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: 8,
          background: iconBg,
          color: iconColor,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 16,
          flexShrink: 0
        }}
      >
        {icon}
      </div>
      <div>
        <div style={{ fontSize: 17, fontWeight: 700, color: "#fafafa", lineHeight: 1.1 }}>{value}</div>
        <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 2 }}>{label}</div>
      </div>
    </div>
  );
}

function MultiSeriesChartCard({
  title,
  unit,
  maxY,
  warnLine,
  series,
  accessor,
  onSelectDevice
}: {
  title: string;
  unit: string;
  maxY: number | null;
  warnLine: number | null;
  series: DeviceSeries[];
  accessor: (p: PerfPoint) => number;
  onSelectDevice: (deviceId: string) => void;
}) {
  const w = 520;
  const h = 165;
  const padL = 36;
  const padR = 12;
  const padT = 12;
  const padB = 22;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = series.flatMap((s) => s.points.map((p) => {
    const v = accessor(p);
    return Number.isFinite(v) ? v : 0;
  }));
  const yCeiling = maxY ?? Math.max(10, Math.ceil((Math.max(0, ...allVals) * 1.2) / 5) * 5);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => ({
    val: Math.round(yCeiling * f),
    y: padT + plotH * (1 - f)
  }));

  const statsList = series.map((s, idx) => {
    const vals = s.points.map((p) => {
      const v = accessor(p);
      return Number.isFinite(v) ? v : 0;
    });
    const min = vals.length > 0 ? Math.min(...vals) : 0;
    const max = vals.length > 0 ? Math.max(...vals) : 0;
    const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    const curr = vals.length > 0 ? vals[vals.length - 1] : 0;
    return {
      deviceId: s.deviceId,
      hostname: s.hostname,
      color: SERIES_COLORS[idx % SERIES_COLORS.length],
      vals,
      min,
      max,
      avg,
      curr
    };
  });

  const samplePoints = series[0]?.points ?? [];
  const xLabels =
    samplePoints.length >= 2
      ? [0, Math.floor(samplePoints.length / 2), samplePoints.length - 1].map((i) => ({
          x: padL + (i / (samplePoints.length - 1)) * plotW,
          text: new Date(samplePoints[i].timestampUtc).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
        }))
      : [];

  return (
    <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa" }}>{title}</div>

      <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 175, display: "block" }}>
        {yTicks.map((t, i) => (
          <g key={i}>
            <line x1={padL} y1={t.y} x2={w - padR} y2={t.y} stroke="#26262a" strokeWidth="1" />
            <text x={padL - 6} y={t.y + 3} textAnchor="end" fill="#71717a" fontSize="9">
              {t.val}{unit === "%" ? "%" : ""}
            </text>
          </g>
        ))}

        {warnLine !== null && yCeiling >= warnLine && (
          <line
            x1={padL}
            y1={padT + plotH * (1 - warnLine / yCeiling)}
            x2={w - padR}
            y2={padT + plotH * (1 - warnLine / yCeiling)}
            stroke="#ef4444"
            strokeOpacity="0.45"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
        )}

        {statsList.map((s) => {
          if (s.vals.length === 0) return null;
          const pts = s.vals.map((v, i) => ({
            x: s.vals.length === 1 ? padL + plotW / 2 : padL + (i / (s.vals.length - 1)) * plotW,
            y: padT + plotH * (1 - Math.min(yCeiling, Math.max(0, v)) / yCeiling)
          }));
          if (pts.length === 1) {
            return <circle key={s.deviceId} cx={pts[0].x} cy={pts[0].y} r={3.5} fill={s.color} />;
          }
          const d = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
          return <path key={s.deviceId} d={d} fill="none" stroke={s.color} strokeWidth="1.8" strokeOpacity="0.92" />;
        })}

        {xLabels.map((xl, i) => (
          <text key={i} x={xl.x} y={h - 5} textAnchor="middle" fill="#71717a" fontSize="9">
            {xl.text}
          </text>
        ))}
      </svg>

      {/* Legend + Min / Max / Avg / Mevcut Table */}
      {statsList.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11 }}>
          <thead>
            <tr style={{ color: "#71717a", borderBottom: "1px solid #26262a" }}>
              <th style={{ textAlign: "left", padding: "4px 4px", fontWeight: 500 }}>Ajan</th>
              <th style={{ textAlign: "right", padding: "4px 4px", fontWeight: 500 }}>Min</th>
              <th style={{ textAlign: "right", padding: "4px 4px", fontWeight: 500 }}>Max</th>
              <th style={{ textAlign: "right", padding: "4px 4px", fontWeight: 500 }}>Avg</th>
              <th style={{ textAlign: "right", padding: "4px 4px", fontWeight: 500 }}>Mevcut</th>
            </tr>
          </thead>
          <tbody>
            {statsList.map((s) => (
              <tr
                key={s.deviceId}
                onClick={() => onSelectDevice(s.deviceId)}
                style={{ cursor: "pointer", borderBottom: "1px solid #1f1f23" }}
                title={`${s.hostname} — Detay için tıklayın`}
              >
                <td style={{ padding: "5px 4px", display: "flex", alignItems: "center", gap: 6, color: "#d4d4d8" }}>
                  <span style={{ width: 10, height: 2, background: s.color, display: "inline-block" }} />
                  <span>{s.hostname}</span>
                </td>
                <td style={{ textAlign: "right", padding: "5px 4px", color: "#a1a1aa", fontFamily: "monospace" }}>
                  {s.min.toFixed(1)}{unit}
                </td>
                <td style={{ textAlign: "right", padding: "5px 4px", color: "#a1a1aa", fontFamily: "monospace" }}>
                  {s.max.toFixed(1)}{unit}
                </td>
                <td style={{ textAlign: "right", padding: "5px 4px", color: "#a1a1aa", fontFamily: "monospace" }}>
                  {s.avg.toFixed(1)}{unit}
                </td>
                <td style={{ textAlign: "right", padding: "5px 4px", color: "#fafafa", fontWeight: 700, fontFamily: "monospace" }}>
                  {s.curr.toFixed(1)}{unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
