"use client";

import React, { useState } from "react";
import { authFetch } from "../lib/authFetch";
import {
  CredentialSummary,
  DeviceSummary,
  ManualAsset,
  Organization,
  SoftwareLicense,
  Ticket,
  WarrantyRecord
} from "../types/api";

function formatPlatformLabel(osName?: string, osVersion?: string): string {
  const rawName = (osName ?? "").trim();
  const rawVer = (osVersion ?? "").trim();
  const lower = `${rawName} ${rawVer}`.toLowerCase();

  if (lower.includes("windows")) {
    if (/windows\s*(11|10|server)/i.test(rawName)) {
      const displayVer = rawVer.match(/\b(2[0-9]H[12])\b/i)?.[1];
      return `⊞ ${rawName}${displayVer ? ` ${displayVer}` : ""}`;
    }
    const buildMatch = rawVer.match(/10\.0\.(\d{5})/);
    if (buildMatch) {
      const build = parseInt(buildMatch[1], 10);
      return build >= 22000 ? `⊞ Windows 11 (Build ${build})` : `⊞ Windows 10 (Build ${build})`;
    }
    return `⊞ ${rawName || "Windows"}`;
  }

  if (lower.includes("mac") || lower.includes("darwin")) {
    if (/macos\s+\d/i.test(rawName)) return ` ${rawName}`;
    const dm = rawVer.match(/darwin\s+(\d+)/i);
    if (dm) {
      const macMap: Record<number, string> = {
        25: "macOS 26 (Tahoe)",
        24: "macOS 15 (Sequoia)",
        23: "macOS 14 (Sonoma)",
        22: "macOS 13 (Ventura)",
        21: "macOS 12 (Monterey)",
        20: "macOS 11 (Big Sur)"
      };
      return ` ${macMap[parseInt(dm[1], 10)] ?? "macOS"}`;
    }
    return ` ${rawName || "macOS"}`;
  }

  return `🐧 ${rawName || "Linux"}`;
}

function formatRelativeTime(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}sn önce`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}dk önce`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}s önce`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 14) return `${diffDay}g önce`;
  return new Date(iso).toLocaleDateString("tr-TR");
}

export function AgentsListView({
  devices,
  searchText,
  onSelectAgent,
  onRemoteConnect,
  onRefreshInventory,
  onDeleteDevice,
  onUpdateAllAgents,
  onOpenInstaller
}: {
  devices: DeviceSummary[];
  searchText: string;
  onSelectAgent: (d: DeviceSummary) => void;
  onRemoteConnect: (remoteId: string, hostname: string, password?: string | null) => void;
  onRefreshInventory: (deviceId: string) => void;
  onDeleteDevice?: (deviceId: string, hostname: string) => void;
  onUpdateAllAgents?: () => void;
  onOpenInstaller?: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "offline" | "critical">("all");
  const [platformFilter, setPlatformFilter] = useState<string>("all");
  const [deptFilter, setDeptFilter] = useState<string>("all");
  const [versionFilter, setVersionFilter] = useState<string>("all");
  const [localSearch, setLocalSearch] = useState<string>("");
  const [showInactive, setShowInactive] = useState<boolean>(true);

  const total = devices.length;
  const online = devices.filter((d) => d.isOnline).length;
  const offline = total - online;
  const critical = devices.filter((d) => d.cpuUsagePercent >= 85 || d.ramUsagePercent >= 85 || d.diskUsagePercent >= 85).length;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const effectiveSearch = (localSearch || searchText).trim().toLowerCase();

  const filtered = devices.filter((d) => {
    if (!showInactive && !d.isOnline) return false;
    if (statusFilter === "online" && !d.isOnline) return false;
    if (statusFilter === "offline" && d.isOnline) return false;
    if (statusFilter === "critical" && !(d.cpuUsagePercent >= 85 || d.ramUsagePercent >= 85 || d.diskUsagePercent >= 85)) return false;
    if (platformFilter !== "all" && d.osName !== platformFilter) return false;
    if (deptFilter !== "all" && (d.department || "-") !== deptFilter) return false;
    if (versionFilter !== "all" && d.agentVersion !== versionFilter) return false;
    if (effectiveSearch) {
      const hay = `${d.hostname} ${d.activeUser} ${d.remoteId} ${d.companyName ?? ""} ${d.department ?? ""} ${d.tag ?? ""} ${d.latestInventory?.serialNumber ?? ""}`.toLowerCase();
      if (!hay.includes(effectiveSearch)) return false;
    }
    return true;
  });

  const platforms = [...new Set(devices.map((d) => d.osName).filter(Boolean))];
  const departments = [...new Set(devices.map((d) => d.department).filter(Boolean))] as string[];
  const versions = [...new Set(devices.map((d) => d.agentVersion).filter(Boolean))];

  return (
    <div>
      {/* Header Row */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Ajanlar</div>
          <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Ajanlar</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>Tüm ajanları yönetin ve izleyin</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {onUpdateAllAgents && (
            <button
              onClick={onUpdateAllAgents}
              style={{
                background: "rgba(22, 163, 74, 0.18)",
                border: "1px solid rgba(34, 197, 94, 0.45)",
                color: "#86efac",
                padding: "7px 12px",
                borderRadius: 7,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              🔄 Tüm Ajanları Güncelle
            </button>
          )}
          {onOpenInstaller && (
            <button
              onClick={onOpenInstaller}
              style={{
                background: "rgba(37, 99, 235, 0.18)",
                border: "1px solid rgba(59, 130, 246, 0.45)",
                color: "#93c5fd",
                padding: "7px 12px",
                borderRadius: 7,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              ⬇ Ajan İndir
            </button>
          )}
        </div>
      </div>

      {/* 5 Clickable Stat Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 12, marginBottom: 14 }}>
        <StatFilterCard
          active={statusFilter === "all"}
          icon="🖥"
          iconColor="#60a5fa"
          value={total}
          label="Ajanlar"
          sub={`${total} toplam`}
          onClick={() => setStatusFilter("all")}
        />
        <StatFilterCard
          active={statusFilter === "online"}
          icon="✓"
          iconColor="#4ade80"
          value={online}
          label="Çevrimiçi"
          sub={`${pct(online)}% • ${online}/${total}`}
          onClick={() => setStatusFilter(statusFilter === "online" ? "all" : "online")}
        />
        <StatFilterCard
          active={statusFilter === "offline"}
          icon="✕"
          iconColor="#a1a1aa"
          value={offline}
          label="Çevrimdışı"
          sub={`${pct(offline)}% • ${offline}/${total}`}
          onClick={() => setStatusFilter(statusFilter === "offline" ? "all" : "offline")}
        />
        <StatFilterCard
          active={statusFilter === "critical"}
          icon="▲"
          iconColor="#f87171"
          value={critical}
          label="Kritik"
          sub={`${pct(critical)}% • ${critical}/${total}`}
          onClick={() => setStatusFilter(statusFilter === "critical" ? "all" : "critical")}
        />
        <StatFilterCard
          active={false}
          icon="🛡"
          iconColor="#c084fc"
          value={total}
          label="Lisanslı"
          sub={`${total > 0 ? 100 : 0}% • ${total}/${total}`}
          onClick={() => setStatusFilter("all")}
        />
      </div>

      {/* Filter Toolbar */}
      <div
        className="card"
        style={{
          padding: "10px 14px",
          marginBottom: 14,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 10,
          flexWrap: "wrap"
        }}
      >
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            value={localSearch}
            onChange={(e) => setLocalSearch(e.target.value)}
            placeholder="Hostname, kullanıcı, IP, SN..."
            className="input-dark"
            style={{ width: 210 }}
          />
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Departmanlar</option>
            {departments.map((dep) => (
              <option key={dep} value={dep}>{dep}</option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | "online" | "offline" | "critical")} className="input-dark">
            <option value="all">Tüm Durumlar</option>
            <option value="online">Çevrimiçi</option>
            <option value="offline">Çevrimdışı</option>
            <option value="critical">Kritik</option>
          </select>
          <select value={versionFilter} onChange={(e) => setVersionFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Versiyonlar</option>
            {versions.map((v) => (
              <option key={v} value={v}>v{v}</option>
            ))}
          </select>
          <select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Platformlar</option>
            {platforms.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#a1a1aa", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            style={{ accentColor: "#3b82f6" }}
          />
          İnaktifleri Göster
        </label>
      </div>

      {/* Rich Agent Table */}
      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
              <th style={{ padding: "10px 10px" }}>Durum</th>
              <th style={{ padding: "10px 8px" }}>Lisans</th>
              <th style={{ padding: "10px 10px" }}>Ajan</th>
              <th style={{ padding: "10px 10px" }}>Organizasyon</th>
              <th style={{ padding: "10px 8px" }}>Versiyon</th>
              <th style={{ padding: "10px 8px" }}>Platform</th>
              <th style={{ padding: "10px 10px" }}>RustDesk</th>
              <th style={{ padding: "10px 10px", minWidth: 96 }}>CPU Kullanımı %</th>
              <th style={{ padding: "10px 10px", minWidth: 96 }}>Bellek %</th>
              <th style={{ padding: "10px 10px", minWidth: 118 }}>Disk %</th>
              <th style={{ padding: "10px 10px" }}>Son Görülme</th>
              <th style={{ padding: "10px 10px", textAlign: "right" }}>İşlemler</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={12} style={{ padding: 28, textAlign: "center", color: "#71717a" }}>
                  Kriterlere uygun ajan bulunamadı.
                </td>
              </tr>
            ) : (
              filtered.map((d) => {
                const totalDiskGb = Math.round(
                  (d.latestInventory?.disks ?? []).reduce((sum, dk) => sum + (Number.isFinite(dk.totalGb) ? dk.totalGb : 0), 0)
                );
                const cpu = Number.isFinite(d.cpuUsagePercent) ? d.cpuUsagePercent : 0;
                const ram = Number.isFinite(d.ramUsagePercent) ? d.ramUsagePercent : 0;
                const disk = Number.isFinite(d.diskUsagePercent) ? d.diskUsagePercent : 0;
                const isUnassigned = !d.customerToken || d.companyName === "Atanmamış";

                return (
                  <tr key={d.deviceId} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 600,
                          padding: "3px 8px",
                          borderRadius: 999,
                          background: d.isOnline ? "rgba(20, 83, 45, 0.55)" : "rgba(69, 10, 10, 0.45)",
                          color: d.isOnline ? "#4ade80" : "#f59e0b"
                        }}
                      >
                        {d.isOnline ? "● Çevrimiçi" : "○ Çevrimdışı"}
                      </span>
                    </td>
                    <td style={{ padding: "10px 8px", textAlign: "center" }}>
                      <span title="Lisanslı Ajan" style={{ color: "#4ade80", fontSize: 13 }}>🛡</span>
                    </td>
                    <td style={{ padding: "10px 10px" }}>
                      <button
                        onClick={() => onSelectAgent(d)}
                        style={{
                          background: "none",
                          border: "none",
                          color: "#fafafa",
                          fontWeight: 600,
                          cursor: "pointer",
                          padding: 0,
                          fontSize: 13
                        }}
                      >
                        {d.hostname}
                      </button>
                      <div style={{ fontSize: 11, color: "#71717a", marginTop: 1 }}>
                        {d.activeUser}
                        {d.tag ? ` • 🏷 ${d.tag}` : ""}
                      </div>
                    </td>
                    <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                      <span
                        style={{
                          fontSize: 12,
                          color: isUnassigned ? "#f59e0b" : "#d4d4d8",
                          fontWeight: isUnassigned ? 600 : 500
                        }}
                      >
                        🏢 {d.companyName || "Atanmamış"}
                      </span>
                    </td>
                    <td style={{ padding: "10px 8px", fontFamily: "monospace", color: "#60a5fa", fontSize: 12 }}>
                      {d.agentVersion}
                    </td>
                    <td style={{ padding: "10px 8px", color: "#d4d4d8", whiteSpace: "nowrap", fontSize: 12 }}>
                      {formatPlatformLabel(d.osName, d.latestInventory?.osVersion)}
                    </td>
                    <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                      {d.rustDeskInstalled ? (
                        <button
                          onClick={() => onRemoteConnect(d.remoteId, d.hostname, d.rustDeskPassword)}
                          title={d.rustDeskPassword ? "RustDesk ile bağlan (şifre panoya kopyalanır)" : "RustDesk ile bağlan"}
                          style={{
                            background: "transparent",
                            border: "none",
                            color: d.isOnline ? "#4ade80" : "#a1a1aa",
                            fontFamily: "monospace",
                            fontSize: 12,
                            cursor: "pointer",
                            padding: 0,
                            display: "flex",
                            alignItems: "center",
                            gap: 5
                          }}
                        >
                          <span style={{ color: d.isOnline ? "#22c55e" : "#71717a" }}>●</span>
                          <span style={{ color: "#e4e4e7" }}>{d.remoteId}</span>
                          <span style={{ color: "#60a5fa", fontSize: 11 }}>↗</span>
                        </button>
                      ) : (
                        <button
                          onClick={() => onSelectAgent(d)}
                          title="Cihaz detayından RustDesk'i uzaktan tek tıkla kurabilirsiniz"
                          style={{
                            background: "rgba(120,53,15,0.35)",
                            border: "1px solid rgba(245,158,11,0.35)",
                            color: "#fde68a",
                            fontSize: 11,
                            padding: "2px 8px",
                            borderRadius: 6,
                            cursor: "pointer"
                          }}
                        >
                          ⬇ RustDesk Kur
                        </button>
                      )}
                    </td>
                    <td style={{ padding: "10px 10px" }}>
                      <InlineBar value={cpu} color={cpu >= 85 ? "#ef4444" : "#3b82f6"} />
                    </td>
                    <td style={{ padding: "10px 10px" }}>
                      <InlineBar value={ram} color={ram >= 85 ? "#ef4444" : "#f59e0b"} />
                    </td>
                    <td style={{ padding: "10px 10px" }}>
                      <InlineBar
                        value={disk}
                        color={disk >= 85 ? "#ef4444" : "#22c55e"}
                        extra={totalDiskGb > 0 ? `${totalDiskGb} GB` : undefined}
                      />
                    </td>
                    <td style={{ padding: "10px 10px", fontSize: 11.5, color: "#a1a1aa", whiteSpace: "nowrap" }}>
                      {formatRelativeTime(d.lastSeenUtc)}
                    </td>
                    <td style={{ padding: "10px 10px", textAlign: "right", whiteSpace: "nowrap" }}>
                      <div style={{ display: "inline-flex", gap: 5 }}>
                        <button onClick={() => onSelectAgent(d)} className="btn-dark" style={{ padding: "4px 8px", fontSize: 11.5 }}>
                          Detay
                        </button>
                        <button onClick={() => onRefreshInventory(d.deviceId)} className="btn-dark" style={{ padding: "4px 7px", fontSize: 11.5 }} title="Envanteri Yenile">
                          ↻
                        </button>
                        {onDeleteDevice && (
                          <button
                            onClick={() => onDeleteDevice(d.deviceId, d.hostname)}
                            className="btn-dark"
                            style={{ padding: "4px 8px", fontSize: 11.5, color: "#f87171", borderColor: "rgba(239,68,68,0.35)" }}
                            title="Cihazı Sil"
                          >
                            🗑 Sil
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        <div style={{ padding: "8px 12px", borderTop: "1px solid #242429", fontSize: 11.5, color: "#71717a" }}>
          {filtered.length > 0 ? `1–${filtered.length} / ${total} ajan gösteriliyor` : `0 / ${total} ajan`}
        </div>
      </div>
    </div>
  );
}

function StatFilterCard({
  active,
  icon,
  iconColor,
  value,
  label,
  sub,
  onClick
}: {
  active: boolean;
  icon: string;
  iconColor: string;
  value: number;
  label: string;
  sub: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card"
      style={{
        padding: "14px 12px",
        textAlign: "center",
        cursor: "pointer",
        border: active ? "1px solid #2563eb" : "1px solid #26262a",
        background: active ? "rgba(30, 58, 138, 0.14)" : "#18181b"
      }}
    >
      <div style={{ fontSize: 15, color: iconColor, marginBottom: 4 }}>{icon}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: "#fafafa", lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: 12, color: "#d4d4d8", marginTop: 3 }}>{label}</div>
      <div style={{ fontSize: 10.5, color: "#71717a", marginTop: 2 }}>{sub}</div>
    </button>
  );
}

function InlineBar({ value, color, extra }: { value: number; color: string; extra?: string }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 3 }}>
        <span style={{ color: "#e4e4e7", fontWeight: 600 }}>{Math.round(value)}%</span>
        {extra && <span style={{ color: "#71717a" }}>{extra}</span>}
      </div>
      <div style={{ height: 4, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
        <div style={{ width: `${Math.min(100, Math.max(0, value))}%`, height: "100%", background: color }} />
      </div>
    </div>
  );
}

export function TicketsView({
  apiBase,
  tickets,
  onReload
}: {
  apiBase: string;
  tickets: Ticket[];
  onReload: () => void;
}) {
  const [mode, setMode] = useState<"board" | "list">("board");
  const [showForm, setShowForm] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [title, setTitle] = useState("");
  const [hostname, setHostname] = useState("");
  const [priority, setPriority] = useState("Orta");
  const [description, setDescription] = useState("");

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await authFetch(`${apiBase}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, hostname: hostname || "Genel", priority, description })
    });
    setTitle("");
    setDescription("");
    setShowForm(false);
    onReload();
  };

  const updateStatus = async (id: string, status: string) => {
    await authFetch(`${apiBase}/api/tickets/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    if (selectedTicket?.id === id) {
      setSelectedTicket({ ...selectedTicket, status });
    }
    onReload();
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Destek Talepleri</div>
          <h1 style={{ margin: "4px 0 0", fontSize: 22 }}>Destek Talepleri ({tickets.length})</h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setMode("list")} className="btn-dark" style={{ borderColor: mode === "list" ? "#e87a1e" : "#323238" }}>☰ Liste</button>
          <button onClick={() => setMode("board")} className="btn-dark" style={{ borderColor: mode === "board" ? "#e87a1e" : "#323238" }}>▦ Pano (Kanban)</button>
          <button onClick={() => setShowForm((v) => !v)} className="btn-accent">+ Yeni Talep</button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={createTicket} className="card" style={{ padding: 16, marginBottom: 16, display: "grid", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Talep başlığı" className="input-dark" required />
            <input value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="Cihaz / Host Adı" className="input-dark" />
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input-dark">
              <option value="Düşük">Düşük</option>
              <option value="Orta">Orta</option>
              <option value="Yüksek">Yüksek</option>
              <option value="Kritik">Kritik</option>
            </select>
          </div>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Sorunun detaylı açıklaması..." className="input-dark" rows={3} />
          <div>
            <button type="submit" className="btn-accent">Talebi Oluştur</button>
          </div>
        </form>
      )}

      {/* Selected Ticket Full Detail Drawer */}
      {selectedTicket && (
        <div className="card" style={{ padding: 18, marginBottom: 16, borderColor: "#e87a1e" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 12, color: "#f97316", fontWeight: 600 }}>
                Talep #{selectedTicket.id} • {selectedTicket.priority} • {selectedTicket.hostname}
              </div>
              <h3 style={{ margin: "4px 0 0", fontSize: 17, color: "#fafafa" }}>{selectedTicket.title}</h3>
            </div>
            <button onClick={() => setSelectedTicket(null)} className="btn-dark">✕ Kapat</button>
          </div>
          <div style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 14, fontSize: 13, color: "#e4e4e7", whiteSpace: "pre-wrap", marginBottom: 12 }}>
            {selectedTicket.description?.trim() ? selectedTicket.description : "Açıklama girilmemiş."}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: "#71717a" }}>
            <span>Oluşturulma: {new Date(selectedTicket.createdAtUtc).toLocaleString("tr-TR")}</span>
            <select value={selectedTicket.status} onChange={(e) => updateStatus(selectedTicket.id, e.target.value)} className="input-dark" style={{ padding: "5px 10px" }}>
              <option value="Yeni">Yeni</option>
              <option value="Devam Ediyor">Devam Ediyor</option>
              <option value="Çözüldü">Çözüldü</option>
              <option value="Kapandı">Kapandı</option>
            </select>
          </div>
        </div>
      )}

      {mode === "board" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          {["Yeni", "Devam Ediyor", "Çözüldü", "Kapandı"].map((col) => (
            <div key={col} className="card" style={{ padding: 12, background: "#161618" }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10, color: "#a1a1aa" }}>
                {col} ({tickets.filter((t) => t.status === col).length})
              </div>
              {tickets
                .filter((t) => t.status === col)
                .map((t) => (
                  <div key={t.id} className="card" style={{ padding: 11, marginBottom: 8, fontSize: 12 }}>
                    <div
                      onClick={() => setSelectedTicket(t)}
                      style={{ fontWeight: 600, marginBottom: 4, color: "#fafafa", cursor: "pointer", textDecoration: "underline" }}
                    >
                      #{t.id} — {t.title}
                    </div>
                    <div style={{ color: "#71717a", marginBottom: 6 }}>{t.hostname} • {t.priority}</div>
                    {t.description?.trim() && (
                      <div style={{ color: "#d4d4d8", fontSize: 11.5, background: "#141417", padding: "6px 8px", borderRadius: 6, marginBottom: 8, whiteSpace: "pre-wrap" }}>
                        {t.description}
                      </div>
                    )}
                    <select value={t.status} onChange={(e) => updateStatus(t.id, e.target.value)} className="input-dark" style={{ width: "100%", padding: "4px 6px", fontSize: 11 }}>
                      <option value="Yeni">Yeni</option>
                      <option value="Devam Ediyor">Devam Ediyor</option>
                      <option value="Çözüldü">Çözüldü</option>
                      <option value="Kapandı">Kapandı</option>
                    </select>
                  </div>
                ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 10 }}>ID</th>
                <th style={{ padding: 10 }}>Başlık</th>
                <th style={{ padding: 10 }}>Açıklama</th>
                <th style={{ padding: 10 }}>Cihaz</th>
                <th style={{ padding: 10 }}>Öncelik</th>
                <th style={{ padding: 10 }}>Durum</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 10, fontFamily: "monospace" }}>#{t.id}</td>
                  <td style={{ padding: 10, fontWeight: 600 }}>
                    <button onClick={() => setSelectedTicket(t)} style={{ background: "none", border: "none", color: "#fafafa", fontWeight: 600, cursor: "pointer", padding: 0, textDecoration: "underline" }}>
                      {t.title}
                    </button>
                  </td>
                  <td style={{ padding: 10, color: "#d4d4d8", maxWidth: 340, whiteSpace: "pre-wrap" }}>{t.description || "-"}</td>
                  <td style={{ padding: 10 }}>{t.hostname}</td>
                  <td style={{ padding: 10 }}>{t.priority}</td>
                  <td style={{ padding: 10 }}>
                    <select value={t.status} onChange={(e) => updateStatus(t.id, e.target.value)} className="input-dark" style={{ padding: "4px 6px", fontSize: 12 }}>
                      <option value="Yeni">Yeni</option>
                      <option value="Devam Ediyor">Devam Ediyor</option>
                      <option value="Çözüldü">Çözüldü</option>
                      <option value="Kapandı">Kapandı</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function InventoryView({
  apiBase,
  assets,
  isTrash,
  onReload
}: {
  apiBase: string;
  assets: ManualAsset[];
  isTrash: boolean;
  onReload: () => void;
}) {
  const [name, setName] = useState("");
  const [deviceType, setDeviceType] = useState("Masaüstü Bilgisayar");
  const [serialNumber, setSerialNumber] = useState("");
  const [department, setDepartment] = useState("BT");

  const addAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await authFetch(`${apiBase}/api/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, deviceType, serialNumber, department })
    });
    setName("");
    setSerialNumber("");
    onReload();
  };

  const deleteAsset = async (id: string) => {
    await authFetch(`${apiBase}/api/assets/${id}`, { method: "DELETE" });
    onReload();
  };

  const restoreAsset = async (id: string) => {
    await authFetch(`${apiBase}/api/assets/${id}/restore`, { method: "POST" });
    onReload();
  };

  return (
    <div>
      <h1 style={{ margin: "0 0 14px", fontSize: 22 }}>
        {isTrash ? `Çöp Kutusu — 30 Günlük (${assets.length})` : `Varlık Envanteri (${assets.length})`}
      </h1>

      {!isTrash && (
        <form onSubmit={addAsset} className="card" style={{ padding: 14, marginBottom: 14, display: "grid", gridTemplateColumns: "2fr 1.5fr 1.5fr 1fr auto", gap: 10 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Varlık Adı (örn. HP Switch 24p)" className="input-dark" required />
          <select value={deviceType} onChange={(e) => setDeviceType(e.target.value)} className="input-dark">
            {["Masaüstü Bilgisayar", "Dizüstü Bilgisayar", "Sanal Sunucu", "Fiziksel Sunucu", "Router", "Switch", "Firewall", "Yazıcı", "Telefon", "Tablet", "UPS", "Diğer"].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <input value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} placeholder="Seri Numarası" className="input-dark" />
          <input value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Departman" className="input-dark" />
          <button type="submit" className="btn-accent">+ Yeni Envanter</button>
        </form>
      )}

      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
              <th style={{ padding: 10 }}>Varlık Etiketi</th>
              <th style={{ padding: 10 }}>Ad</th>
              <th style={{ padding: 10 }}>Tür</th>
              <th style={{ padding: 10 }}>Seri No</th>
              <th style={{ padding: 10 }}>Departman</th>
              <th style={{ padding: 10 }}>İşlemler</th>
            </tr>
          </thead>
          <tbody>
            {assets.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: 24, textAlign: "center", color: "#71717a" }}>Kayıt yok.</td>
              </tr>
            ) : (
              assets.map((a) => (
                <tr key={a.id} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 10, fontFamily: "monospace", color: "#f97316" }}>{a.assetTag}</td>
                  <td style={{ padding: 10, fontWeight: 600 }}>{a.name}</td>
                  <td style={{ padding: 10 }}>{a.deviceType}</td>
                  <td style={{ padding: 10, color: "#a1a1aa" }}>{a.serialNumber || "-"}</td>
                  <td style={{ padding: 10 }}>{a.department}</td>
                  <td style={{ padding: 10, display: "flex", gap: 8 }}>
                    {!isTrash ? (
                      <>
                        <a href={`${apiBase}/api/assets/${a.id}/label.svg`} target="_blank" className="btn-dark" style={{ textDecoration: "none" }}>
                          🏷 50×25mm Etiket
                        </a>
                        <button onClick={() => deleteAsset(a.id)} className="btn-dark" style={{ color: "#f87171" }}>Sil</button>
                      </>
                    ) : (
                      <button onClick={() => restoreAsset(a.id)} className="btn-accent">Geri Yükle</button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function VaultView({
  apiBase,
  items,
  onReload
}: {
  apiBase: string;
  items: CredentialSummary[];
  onReload: () => void;
}) {
  const [title, setTitle] = useState("");
  const [targetHost, setTargetHost] = useState("");
  const [protocol, setProtocol] = useState("RDP");
  const [username, setUsername] = useState("");
  const [plainSecret, setPlainSecret] = useState("");
  const [revealed, setRevealed] = useState<Record<string, string>>({});

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !plainSecret.trim()) return;
    await authFetch(`${apiBase}/api/vault`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, targetHost, protocol, username, plainSecret, notes: "" })
    });
    setTitle("");
    setTargetHost("");
    setUsername("");
    setPlainSecret("");
    onReload();
  };

  const revealSecret = async (id: string) => {
    const res = await authFetch(`${apiBase}/api/vault/${id}/reveal`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setRevealed((prev) => ({ ...prev, [id]: data.secret }));
      onReload();
    }
  };

  return (
    <div>
      <h1 style={{ margin: "0 0 14px", fontSize: 22 }}>Cihaz Kimlik Bilgileri — AES-256-GCM Şifre Kasası ({items.length})</h1>

      <form onSubmit={addItem} className="card" style={{ padding: 14, marginBottom: 14, display: "grid", gridTemplateColumns: "1.5fr 1.5fr 0.8fr 1fr 1fr auto", gap: 8 }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Başlık (örn. DC01 RDP)" className="input-dark" required />
        <input value={targetHost} onChange={(e) => setTargetHost(e.target.value)} placeholder="Host / IP" className="input-dark" />
        <select value={protocol} onChange={(e) => setProtocol(e.target.value)} className="input-dark">
          <option value="RDP">RDP</option>
          <option value="SSH">SSH</option>
          <option value="Web">Web</option>
          <option value="Database">DB</option>
        </select>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Kullanıcı" className="input-dark" />
        <input type="password" value={plainSecret} onChange={(e) => setPlainSecret(e.target.value)} placeholder="Parola" className="input-dark" required />
        <button type="submit" className="btn-accent">+ Kaydet</button>
      </form>

      <div className="card" style={{ padding: 14 }}>
        {items.length === 0 ? (
          <p style={{ color: "#71717a", fontSize: 13 }}>Henüz kayıtlı kimlik bilgisi yok.</p>
        ) : (
          items.map((v) => (
            <div key={v.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <div>
                <strong>{v.title}</strong> ({v.protocol}://{v.targetHost}) • Kullanıcı: <code>{v.username}</code> • Erişim: {v.accessCount}
                {revealed[v.id] && (
                  <span style={{ marginLeft: 12, background: "#14532d", color: "#4ade80", padding: "2px 8px", borderRadius: 6, fontFamily: "monospace" }}>
                    {revealed[v.id]}
                  </span>
                )}
              </div>
              <button onClick={() => revealSecret(v.id)} className="btn-dark">👁 Şifreyi Göster</button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OrganizationsAndLicensesView({
  apiBase,
  isSuperAdmin,
  orgs,
  warranties,
  licenses,
  onReload
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  orgs: Organization[];
  warranties: WarrantyRecord[];
  licenses: SoftwareLicense[];
  onReload: () => void;
}) {
  const [companyName, setCompanyName] = useState("");
  const [planTier, setPlanTier] = useState("Standard");
  const [maxDevices, setMaxDevices] = useState("25");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [createdInfo, setCreatedInfo] = useState("");

  const createOrgWithAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() || !adminEmail.trim() || !adminPassword.trim()) return;
    const res = await authFetch(`${apiBase}/api/organizations/with-admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName,
        planTier,
        maxDevices: Number(maxDevices) || 25,
        adminEmail,
        adminFullName: `${companyName} Yöneticisi`,
        adminPassword
      })
    });
    if (res.ok) {
      const data = await res.json();
      setCreatedInfo(`Firma oluşturuldu! Firma Sahibi Girişi: ${adminEmail} • Kurum Token: ${data.organization.customerToken}`);
      setCompanyName("");
      setAdminEmail("");
      setAdminPassword("");
      onReload();
    }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card" style={{ padding: 18 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 18 }}>
          {isSuperAdmin ? `Firmalar & Firma Admin Panelleri (${orgs.length})` : "Firmanız & Lisans Bilgileri"}
        </h2>

        {isSuperAdmin && (
          <form onSubmit={createOrgWithAdmin} style={{ display: "grid", gap: 10, marginBottom: 16, padding: 14, background: "#141417", border: "1px solid #27272a", borderRadius: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>+ Yeni Firma ve Firma Yöneticisi Hesabı Oluştur</div>
            <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 0.7fr 1.4fr 1fr auto", gap: 8 }}>
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Firma Adı (örn. ABC Makina)" className="input-dark" required />
              <select value={planTier} onChange={(e) => setPlanTier(e.target.value)} className="input-dark">
                <option value="Free">Free</option>
                <option value="Basic">Basic</option>
                <option value="Standard">Standard</option>
                <option value="Enterprise">Enterprise</option>
              </select>
              <input type="number" value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} placeholder="Koltuk" className="input-dark" />
              <input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="Firma Admin E-posta" className="input-dark" required />
              <input type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="Admin Şifre" className="input-dark" required />
              <button type="submit" className="btn-accent">Oluştur</button>
            </div>
            {createdInfo && <div style={{ fontSize: 12, color: "#4ade80" }}>✓ {createdInfo}</div>}
          </form>
        )}

        {orgs.length === 0 ? (
          <p style={{ color: "#71717a", fontSize: 13 }}>Henüz firma eklenmedi. Yukarıdan yeni bir firma ve yönetici hesabı oluşturabilirsiniz.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
            {orgs.map((o) => (
              <div key={o.id} style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 12, fontSize: 13 }}>
                <div style={{ fontWeight: 700, color: "#fff" }}>{o.name}</div>
                <div style={{ color: "#a1a1aa", fontSize: 12 }}>{o.planTier} • {o.maxDevices} koltuk</div>
                <div style={{ fontFamily: "monospace", fontSize: 11, color: "#f97316", marginTop: 6, wordBreak: "break-all" }}>
                  Token: {o.customerToken}
                </div>
                <a
                  href={`${apiBase}/api/downloads/config?token=${encodeURIComponent(o.customerToken)}`}
                  className="btn-dark"
                  style={{ display: "inline-block", marginTop: 8, textDecoration: "none", fontSize: 11 }}
                >
                  ⬇ Bu Firma İçin agent-config.json İndir
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Yazılım Lisansları ({licenses.length})</h3>
          {licenses.length === 0 ? <p style={{ color: "#71717a", fontSize: 13 }}>Kayıtlı yazılım lisansı yok.</p> : licenses.map((l) => (
            <div key={l.id} style={{ padding: "6px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <strong>{l.softwareName}</strong> ({l.tier}) • {l.totalSeats} koltuk • {l.daysRemaining} gün kaldı
            </div>
          ))}
        </div>

        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Donanım Garantileri ({warranties.length})</h3>
          {warranties.length === 0 ? <p style={{ color: "#71717a", fontSize: 13 }}>Kayıtlı garanti yok.</p> : warranties.map((w) => (
            <div key={w.id} style={{ padding: "6px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <strong>{w.assetName}</strong> ({w.vendor}) • {w.status} ({w.daysRemaining} gün)
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MiniKpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: "#71717a" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
