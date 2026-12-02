"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary, RemoteSession } from "../types/api";

export function DeskDevicesView({
  apiBase,
  initialTab = "devices",
  devices,
  sessions,
  onSelectAgent,
  onRemoteConnect,
  onReload
}: {
  apiBase: string;
  initialTab?: "devices" | "recordings";
  devices: DeviceSummary[];
  sessions: RemoteSession[];
  onSelectAgent: (device: DeviceSummary) => void;
  onRemoteConnect: (remoteId: string, hostname: string, password?: string | null) => void;
  onReload: () => void;
}) {
  const [tab, setTab] = useState<"devices" | "recordings">(initialTab);
  const [query, setQuery] = useState("");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [unattendedFilter, setUnattendedFilter] = useState("all");
  const [flags, setFlags] = useState<Record<string, boolean>>({});
  const [recRange, setRecRange] = useState<"24h" | "7d" | "30d" | "90d">("30d");

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    authFetch(`${apiBase}/api/desk/unattended`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setFlags(d))
      .catch(() => {});
  }, [apiBase]);

  const toggleFlag = async (key: string, nextVal: boolean) => {
    setFlags((p) => ({ ...p, [key]: nextVal }));
    await authFetch(`${apiBase}/api/desk/unattended/${encodeURIComponent(key)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: nextVal })
    });
  };

  const toggleOrgAll = async (nextVal: boolean) => {
    const nextFlags: Record<string, boolean> = { ...flags, org_all: nextVal };
    devices.forEach((d) => {
      nextFlags[d.deviceId] = nextVal;
    });
    setFlags(nextFlags);
    await Promise.all([
      toggleFlag("org_all", nextVal),
      ...devices.map((d) => toggleFlag(d.deviceId, nextVal))
    ]);
  };

  const unattendedCount = devices.filter((d) => Boolean(flags[d.deviceId])).length;
  const deptCount = new Set(devices.map((d) => d.department).filter(Boolean)).size;

  const filtered = useMemo(() => {
    return devices.filter((d) => {
      if (platformFilter !== "all" && d.osName !== platformFilter) return false;
      if (unattendedFilter === "on" && !flags[d.deviceId]) return false;
      if (unattendedFilter === "off" && flags[d.deviceId]) return false;
      if (query.trim()) {
        const q = query.toLowerCase();
        if (!`${d.hostname} ${d.activeUser} ${d.remoteId} ${d.companyName ?? ""}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [devices, platformFilter, unattendedFilter, query, flags]);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Top Tabs: Cihazlar | Kayıtlarım */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ display: "flex", gap: 16, borderBottom: "1px solid #26262a", marginBottom: 8 }}>
            <button
              onClick={() => setTab("devices")}
              style={{ background: "transparent", border: "none", borderBottom: tab === "devices" ? "2px solid #3b82f6" : "2px solid transparent", color: tab === "devices" ? "#fafafa" : "#a1a1aa", padding: "6px 2px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Cihazlar
            </button>
            <button
              onClick={() => setTab("recordings")}
              style={{ background: "transparent", border: "none", borderBottom: tab === "recordings" ? "2px solid #3b82f6" : "2px solid transparent", color: tab === "recordings" ? "#fafafa" : "#a1a1aa", padding: "6px 2px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              Kayıtlarım
            </button>
          </div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>
            {tab === "devices" ? "Desk Cihazlar (RustDesk)" : "Kayıtlarım"}
          </h1>
        </div>
        <button onClick={onReload} className="btn-dark">↻ Yenile</button>
      </div>

      {tab === "recordings" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cihaz ara..." className="input-dark" style={{ width: 220 }} />
            {(["24h", "7d", "30d", "90d"] as const).map((r) => (
              <button key={r} onClick={() => setRecRange(r)} className="btn-dark" style={{ borderColor: recRange === r ? "#3b82f6" : "#2e2e33", fontSize: 12 }}>
                {r === "24h" ? "24sa" : r === "7d" ? "7g" : r === "30d" ? "30g" : "90g"}
              </button>
            ))}
          </div>
          <div className="card" style={{ padding: 28, textAlign: "center", color: "#71717a", fontSize: 13 }}>
            {sessions.length === 0
              ? "Henüz oturum kaydı yok. Uzak bağlantı gerçekleştirdiğinizde oturum geçmişi burada listelenir."
              : `${sessions.length} oturum kaydı bulundu.`}
          </div>
        </div>
      ) : (
        <>
          {/* 4 KPI Cards */}
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
            <DeskKpi label="Toplam Cihaz" value={devices.length} />
            <DeskKpi label="Çevrimiçi" value={devices.filter((d) => d.isOnline).length} color="#4ade80" />
            <DeskKpi label="Departman" value={deptCount} />
            <DeskKpi label="Gözetimsiz erişim açık" value={unattendedCount} color="#60a5fa" />
          </div>

          {/* Organization Unattended Access Banner Card */}
          <div className="card" style={{ padding: "13px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#fafafa" }}>Gözetimsiz Erişim — Tüm Kuruluş</div>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
                {devices.length} cihaz · {unattendedCount} gözetimsiz açık
              </div>
            </div>
            <button
              type="button"
              onClick={() => toggleOrgAll(!Boolean(flags.org_all))}
              style={{ display: "flex", alignItems: "center", gap: 8, background: "transparent", border: "none", cursor: "pointer" }}
            >
              <span style={{ width: 40, height: 22, borderRadius: 999, background: flags.org_all ? "#22c55e" : "#3f3f46", position: "relative", display: "inline-block" }}>
                <span style={{ width: 16, height: 16, borderRadius: "50%", background: "#fff", position: "absolute", top: 3, left: flags.org_all ? 21 : 3 }} />
              </span>
              <span style={{ fontSize: 12.5, color: "#e4e4e7", fontWeight: 600 }}>Tüm makineler</span>
            </button>
          </div>

          {/* Filter Bar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Makine, kullanıcı veya peer id…" className="input-dark" style={{ width: 240 }} />
              <select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className="input-dark">
                <option value="all">Tüm Platformlar</option>
                <option value="Windows">Windows</option>
                <option value="macOS">macOS</option>
                <option value="Linux">Linux</option>
              </select>
              <select value={unattendedFilter} onChange={(e) => setUnattendedFilter(e.target.value)} className="input-dark">
                <option value="all">Tüm gözetimsiz erişim</option>
                <option value="on">Açık</option>
                <option value="off">Kapalı</option>
              </select>
            </div>
            <span style={{ fontSize: 12, color: "#71717a" }}>Toplam: {filtered.length} cihaz</span>
          </div>

          {/* Desk Devices Table */}
          <div className="card" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
                  <th style={{ padding: 10 }}>Hostname &amp; RustDesk ID</th>
                  <th style={{ padding: 10 }}>Kullanıcı Adı</th>
                  <th style={{ padding: 10 }}>Departman</th>
                  <th style={{ padding: 10 }}>Platform</th>
                  <th style={{ padding: 10 }}>Durum</th>
                  <th style={{ padding: 10 }}>Gözetimsiz erişim</th>
                  <th style={{ padding: 10 }}>Son Görülme</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((d) => {
                  const isUnatt = Boolean(flags[d.deviceId]);
                  return (
                    <tr key={d.deviceId} style={{ borderBottom: "1px solid #242429" }}>
                      <td style={{ padding: 10 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <button onClick={() => onSelectAgent(d)} style={{ background: "none", border: "none", color: "#fafafa", fontWeight: 700, cursor: "pointer", padding: 0 }}>
                            {d.hostname}
                          </button>
                          <code style={{ color: "#60a5fa", fontSize: 12 }}>{d.remoteId}</code>
                          <button onClick={() => onRemoteConnect(d.remoteId, d.hostname, d.rustDeskPassword)} className="btn-accent" style={{ fontSize: 11, padding: "3px 9px" }}>
                            📡 RustDesk ile bağlan
                          </button>
                        </div>
                      </td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>{d.activeUser}</td>
                      <td style={{ padding: 10, color: "#a1a1aa" }}>{d.department || "—"}</td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>{d.osName}</td>
                      <td style={{ padding: 10 }}>
                        <span style={{ color: d.isOnline ? "#4ade80" : "#a1a1aa", fontWeight: 600 }}>
                          {d.isOnline ? "● Çevrimiçi" : "○ Çevrimdışı"}
                        </span>
                      </td>
                      <td style={{ padding: 10 }}>
                        <button
                          type="button"
                          onClick={() => toggleFlag(d.deviceId, !isUnatt)}
                          style={{ background: "transparent", border: "none", cursor: "pointer", padding: 0 }}
                        >
                          <span style={{ width: 36, height: 19, borderRadius: 999, background: isUnatt ? "#22c55e" : "#3f3f46", position: "relative", display: "inline-block" }}>
                            <span style={{ width: 13, height: 13, borderRadius: "50%", background: "#fff", position: "absolute", top: 3, left: isUnatt ? 20 : 3 }} />
                          </span>
                        </button>
                      </td>
                      <td style={{ padding: 10, color: "#71717a", whiteSpace: "nowrap" }}>
                        {new Date(d.lastSeenUtc).toLocaleString("tr-TR")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

function DeskKpi({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
