"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary } from "../types/api";

interface WorkHoursConfig {
  workStartTime: string;
  workEndTime: string;
  workDays: string[];
}

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return "-";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}g ${h}s ${m}dk` : `${h}s ${m}dk`;
}

function isWithinWorkHours(iso: string, cfg: WorkHoursConfig): boolean {
  const dt = new Date(iso);
  const dayNames = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];
  const dayLabel = dayNames[dt.getDay()];
  if (!cfg.workDays.includes(dayLabel)) return false;

  const [sh, sm] = cfg.workStartTime.split(":").map(Number);
  const [eh, em] = cfg.workEndTime.split(":").map(Number);
  const curMin = dt.getHours() * 60 + dt.getMinutes();
  const startMin = (sh || 9) * 60 + (sm || 0);
  const endMin = (eh || 18) * 60 + (em || 0);
  return curMin >= startMin && curMin <= endMin;
}

export function EmployeeActivityView({
  apiBase,
  devices,
  isSuperAdmin,
  companyFilter,
  onSelectAgent,
  onOpenSettings
}: {
  apiBase: string;
  devices: DeviceSummary[];
  isSuperAdmin: boolean;
  companyFilter: string;
  onSelectAgent: (device: DeviceSummary) => void;
  onOpenSettings: () => void;
}) {
  const [workCfg, setWorkCfg] = useState<WorkHoursConfig>({
    workStartTime: "09:00",
    workEndTime: "18:00",
    workDays: ["Pzt", "Sal", "Çar", "Per", "Cum"]
  });
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "offline">("all");

  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";

  useEffect(() => {
    authFetch(`${apiBase}/api/agent-settings${scopeQs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setWorkCfg({
            workStartTime: data.workStartTime || "09:00",
            workEndTime: data.workEndTime || "18:00",
            workDays: Array.isArray(data.workDays) ? data.workDays : ["Pzt", "Sal", "Çar", "Per", "Cum"]
          });
        }
      })
      .catch(() => {});
  }, [apiBase, scopeQs]);

  const filtered = useMemo(() => {
    return devices.filter((d) => {
      if (statusFilter === "online" && !d.isOnline) return false;
      if (statusFilter === "offline" && d.isOnline) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const hay = `${d.activeUser} ${d.hostname} ${d.companyName ?? ""} ${d.department ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [devices, query, statusFilter]);

  const activeUsersCount = devices.filter((d) => d.isOnline).length;
  const offlineUsersCount = devices.length - activeUsersCount;
  const afterHoursActive = devices.filter((d) => d.isOnline && !isWithinWorkHours(d.lastSeenUtc, workCfg)).length;
  const avgUptimeSec =
    devices.length > 0
      ? Math.round(devices.reduce((acc, d) => acc + (Number.isFinite(d.uptimeSeconds) ? d.uptimeSeconds : 0), 0) / devices.length)
      : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Personel Aktiviteleri</div>
          <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Personel Aktiviteleri</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>
            Tanımlı mesai: <strong style={{ color: "#e4e4e7" }}>{workCfg.workStartTime}–{workCfg.workEndTime}</strong> ({workCfg.workDays.join(", ")})
          </div>
        </div>
        <button onClick={onOpenSettings} className="btn-dark">
          🕒 Mesai Saatlerini Düzenle
        </button>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        <ActivityKpi label="Aktif Personel" value={`${activeUsersCount}`} sub="Şu an çevrimiçi" color="#4ade80" />
        <ActivityKpi label="Çevrimdışı" value={`${offlineUsersCount}`} sub="Bağlı değil" color="#a1a1aa" />
        <ActivityKpi label="Mesai Dışı Aktif" value={`${afterHoursActive}`} sub="Mesai saatleri dışında" color={afterHoursActive > 0 ? "#f59e0b" : "#4ade80"} />
        <ActivityKpi label="Ort. Çalışma Süresi" value={formatDuration(avgUptimeSec)} sub="Sistem açık kalma" color="#60a5fa" />
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: "10px 14px", display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Personel, bilgisayar veya departman ara..."
          className="input-dark"
          style={{ width: 260 }}
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "all" | "online" | "offline")}
          className="input-dark"
        >
          <option value="all">Tüm Personel ({devices.length})</option>
          <option value="online">Çevrimiçi ({activeUsersCount})</option>
          <option value="offline">Çevrimdışı ({offlineUsersCount})</option>
        </select>
      </div>

      {/* Activity Table */}
      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 12 }}>
              <th style={{ padding: 11 }}>Personel (Kullanıcı)</th>
              <th style={{ padding: 11 }}>Bilgisayar</th>
              <th style={{ padding: 11 }}>Firma / Departman</th>
              <th style={{ padding: 11 }}>Durum</th>
              <th style={{ padding: 11 }}>Mesai Durumu</th>
              <th style={{ padding: 11 }}>Açık Kalma (Uptime)</th>
              <th style={{ padding: 11 }}>Son Aktivite</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 26, textAlign: "center", color: "#71717a" }}>
                  Kayıtlı personel aktivitesi bulunamadı.
                </td>
              </tr>
            ) : (
              filtered.map((d) => {
                const inWork = isWithinWorkHours(d.lastSeenUtc, workCfg);
                return (
                  <tr key={d.deviceId} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 11, fontWeight: 600, color: "#fafafa" }}>👤 {d.activeUser || "-"}</td>
                    <td style={{ padding: 11 }}>
                      <button
                        onClick={() => onSelectAgent(d)}
                        style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontWeight: 600 }}
                      >
                        {d.hostname}
                      </button>
                    </td>
                    <td style={{ padding: 11, color: "#a1a1aa", fontSize: 12 }}>
                      {d.companyName || "Atanmamış"} {d.department ? `• ${d.department}` : ""}
                    </td>
                    <td style={{ padding: 11 }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "3px 8px",
                          borderRadius: 999,
                          background: d.isOnline ? "rgba(20, 83, 45, 0.55)" : "rgba(63, 63, 70, 0.45)",
                          color: d.isOnline ? "#4ade80" : "#a1a1aa"
                        }}
                      >
                        {d.isOnline ? "● Aktif" : "○ Çevrimdışı"}
                      </span>
                    </td>
                    <td style={{ padding: 11 }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "3px 8px",
                          borderRadius: 6,
                          background: inWork ? "rgba(37, 99, 235, 0.18)" : "rgba(245, 158, 11, 0.16)",
                          color: inWork ? "#93c5fd" : "#fbbf24"
                        }}
                      >
                        {inWork ? "Mesai İçi" : "Mesai Dışı"}
                      </span>
                    </td>
                    <td style={{ padding: 11, fontFamily: "monospace", color: "#d4d4d8" }}>{formatDuration(d.uptimeSeconds)}</td>
                    <td style={{ padding: 11, fontSize: 12, color: "#a1a1aa" }}>
                      {new Date(d.lastSeenUtc).toLocaleString("tr-TR")}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ActivityKpi({ label, value, sub, color }: { label: string; value: string; sub: string; color: string }) {
  return (
    <div className="card" style={{ padding: "14px 16px" }}>
      <div style={{ fontSize: 12, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
      <div style={{ fontSize: 11, color: "#71717a", marginTop: 3 }}>{sub}</div>
    </div>
  );
}
