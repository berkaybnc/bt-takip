"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { NavView } from "./Sidebar";

interface AuditLogItem {
  id: string;
  timestampUtc: string;
  severity: string;
  action: string;
  organizationName: string;
  entityType: string;
  details: string;
  actorName: string;
  actorType: string;
  deviceName: string;
  ipAddress: string;
  result: string;
}

interface AgentSessionItem {
  id: string;
  hostname: string;
  connection: string;
  ipAddress: string;
  uptimeSeconds: number;
  lastActivityUtc: string;
  status: string;
}

interface UserSessionItem {
  id: string;
  userEmail: string;
  userAgent: string;
  ipAddress: string;
  startedAtUtc: string;
  lastActivityUtc: string;
  status: string;
}

interface UpdateComplianceRow {
  deviceId: string;
  hostname: string;
  osName: string;
  isWindows: boolean;
  isOnline: boolean;
  status: string;
  pendingCount: number;
  criticalCount: number;
  importantCount: number;
  rebootRequired: boolean;
  lastUpdateDate: string;
  lastCheckedUtc: string;
}

interface UpdateOperationItem {
  id: string;
  operationType: string;
  targetSummary: string;
  onlineCount: number;
  queuedOfflineCount: number;
  concurrency: number;
  status: string;
  triggeredBy: string;
  createdAtUtc: string;
}

const AUDIT_ACTIONS = [
  "Tüm işlemler",
  "Ajan eklendi",
  "Ajan verileri silindi",
  "Ajan elle kaldırıldı",
  "Uzaktan kaldırma kabul edildi",
  "Toplu uzaktan kaldırma istendi",
  "Uzaktan kaldırma istendi",
  "Ajan güncellendi",
  "Parola sıfırlama tamamlandı",
  "Parola sıfırlama istendi",
  "Destek modu sona erdi",
  "Destek modu başladı",
  "E-posta doğrulandı",
  "Organizasyon lisansı atandı",
  "Oturum açıldı",
  "Oturum sonlandırıldı",
  "Üst organizasyon değişti",
  "Organizasyon güncellendi",
  "Uzak bağlantı reddedildi",
  "Kullanıcı kaydoldu",
  "Kullanıcı güncellendi"
];

const ACTOR_TYPES = [
  "Tüm yapan türleri",
  "Kullanıcı",
  "BT Takip Destek",
  "Üst organizasyon",
  "Sistem",
  "Bilinmeyen",
  "Başka organizasyon"
];

function formatRelativeDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 60) return "bir dakikadan az";
  const mins = Math.round(seconds / 60);
  if (mins < 60) return `${mins} dakika`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `yaklaşık ${hrs} saat`;
  return `${Math.round(hrs / 24)} gün`;
}

function formatTimeAgo(iso: string): string {
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return "bir dakikadan az önce";
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins} dakika önce`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `yaklaşık ${hrs} saat önce`;
  return `${Math.round(hrs / 24)} gün önce`;
}

function downloadCsv(filename: string, headers: string[], rows: string[][]) {
  const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
  const csv = "\uFEFF" + [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SystemManagementView({
  apiBase,
  mode,
  isSuperAdmin,
  companyFilter,
  orgName,
  onSelectAgent,
  onNavigate
}: {
  apiBase: string;
  mode: "audit-logs" | "sessions" | "updates" | "update-operations";
  isSuperAdmin: boolean;
  companyFilter: string;
  orgName: string;
  onSelectAgent: (deviceId: string) => void;
  onNavigate: (view: NavView) => void;
}) {
  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const [toast, setToast] = useState("");
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3200);
  };

  // --- Audit Logs state ---
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [auditSearch, setAuditSearch] = useState("");
  const [auditAction, setAuditAction] = useState("Tüm işlemler");
  const [auditActorType, setAuditActorType] = useState("Tüm yapan türleri");
  const [auditPresetDays, setAuditPresetDays] = useState<number | null>(null);
  const [showAuditDates, setShowAuditDates] = useState(false);
  const [auditStartDate, setAuditStartDate] = useState("");
  const [auditEndDate, setAuditEndDate] = useState("");
  const [auditPageSize, setAuditPageSize] = useState(25);
  const [auditPage, setAuditPage] = useState(1);

  // --- Sessions state ---
  const [agentSessions, setAgentSessions] = useState<AgentSessionItem[]>([]);
  const [userSessions, setUserSessions] = useState<UserSessionItem[]>([]);
  const [sessionTab, setSessionTab] = useState<"agents" | "users">("agents");
  const [sessionSearch, setSessionSearch] = useState("");
  const [sessionRange, setSessionRange] = useState<"" | "24sa" | "7g" | "30g" | "90g">("");
  const [selectedUserSessIds, setSelectedUserSessIds] = useState<string[]>([]);
  const [sessionPageSize, setSessionPageSize] = useState(50);

  // --- Windows Update Compliance state ---
  const [complianceRows, setComplianceRows] = useState<UpdateComplianceRow[]>([]);
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [compStatusFilter, setCompStatusFilter] = useState("Tüm Durumlar");
  const [compSearch, setCompSearch] = useState("");
  const [compPageSize, setCompPageSize] = useState(10);
  const [showBulkModal, setShowBulkModal] = useState(false);

  // --- Windows Update Operations state ---
  const [operations, setOperations] = useState<UpdateOperationItem[]>([]);
  const [concurrency, setConcurrency] = useState(5);
  const [opRange, setOpRange] = useState<"all" | "24sa" | "7g" | "30g">("all");
  const [opStatusFilter, setOpStatusFilter] = useState("Tüm Durumlar");
  const [opTypeFilter, setOpTypeFilter] = useState("Tüm Tipler");
  const [opStartDate, setOpStartDate] = useState("");
  const [opEndDate, setOpEndDate] = useState("");

  const loadAuditLogs = async () => {
    const r = await authFetch(`${apiBase}/api/audit-logs${scopeQs}`);
    if (r.ok) setAuditLogs(await r.json());
  };

  const loadSessions = async () => {
    const r = await authFetch(`${apiBase}/api/sessions/overview${scopeQs}`);
    if (r.ok) {
      const data = await r.json();
      setAgentSessions(data.agentSessions ?? []);
      setUserSessions(data.userSessions ?? []);
    }
  };

  const loadCompliance = async () => {
    const r = await authFetch(`${apiBase}/api/windows-update/compliance${scopeQs}`);
    if (r.ok) setComplianceRows(await r.json());
  };

  const loadOperations = async () => {
    const r = await authFetch(`${apiBase}/api/windows-update/operations${scopeQs}`);
    if (r.ok) setOperations(await r.json());
  };

  useEffect(() => {
    if (mode === "audit-logs") loadAuditLogs();
    if (mode === "sessions") loadSessions();
    if (mode === "updates" || mode === "update-operations") {
      loadCompliance();
      loadOperations();
    }
  }, [mode, companyFilter]);

  // --- Trigger Update Operation ---
  const triggerUpdateOperation = async (operationType: string, deviceIds?: string[]) => {
    const r = await authFetch(`${apiBase}/api/windows-update/operations${scopeQs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operationType, deviceIds: deviceIds ?? [], concurrency })
    });
    if (r.ok) {
      setShowBulkModal(false);
      await loadOperations();
      notify(`${operationType} işlemi başlatıldı / kuyruğa alındı.`);
    }
  };

  const terminateUserSession = async (id: string) => {
    const r = await authFetch(`${apiBase}/api/sessions/users/${id}/terminate`, { method: "POST" });
    if (r.ok) {
      await loadSessions();
      notify("Kullanıcı oturumu sonlandırıldı.");
    }
  };

  // =========================================================================
  // 1. DENETİM KAYITLARI
  // =========================================================================
  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const now = Date.now();
    return auditLogs.filter((l) => {
      if (q && !l.actorName.toLowerCase().includes(q) && !l.deviceName.toLowerCase().includes(q) && !l.details.toLowerCase().includes(q)) {
        return false;
      }
      if (auditAction !== "Tüm işlemler" && l.action !== auditAction) return false;
      if (auditActorType !== "Tüm yapan türleri" && l.actorType !== auditActorType) return false;
      const t = new Date(l.timestampUtc).getTime();
      if (auditPresetDays !== null && now - t > auditPresetDays * 86_400_000) return false;
      if (auditStartDate && t < new Date(auditStartDate).getTime()) return false;
      if (auditEndDate && t > new Date(auditEndDate + "T23:59:59").getTime()) return false;
      return true;
    });
  }, [auditLogs, auditSearch, auditAction, auditActorType, auditPresetDays, auditStartDate, auditEndDate]);

  if (mode === "audit-logs") {
    const totalPages = Math.max(1, Math.ceil(filteredAuditLogs.length / auditPageSize));
    const safePage = Math.min(auditPage, totalPages);
    const startIdx = (safePage - 1) * auditPageSize;
    const paged = filteredAuditLogs.slice(startIdx, startIdx + auditPageSize);

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 12, color: "#71717a", marginBottom: 4 }}>Sistem &amp; Loglar &gt; Denetim Kayıtları</div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Denetim Kayıtları</h1>
            <div style={{ fontSize: 13, color: "#a1a1aa", marginTop: 4 }}>
              Organizasyonunuzda yapılan işlemlerin kaydı. BT Takip ve üst organizasyon personelinin adları gizlilik nedeniyle gösterilmez.
            </div>
          </div>
          <button
            onClick={() => {
              downloadCsv(
                "denetim-kayitlari.csv",
                ["Zaman", "Önem", "Aksiyon", "Organizasyon", "Varlık Tipi", "Detay", "Kullanıcı", "Cihaz", "IP Adresi", "Sonuç"],
                filteredAuditLogs.map((l) => [
                  new Date(l.timestampUtc).toLocaleString("tr-TR"),
                  l.severity,
                  l.action,
                  l.organizationName,
                  l.entityType,
                  l.details,
                  l.actorName,
                  l.deviceName,
                  l.ipAddress,
                  l.result
                ])
              );
              notify("Denetim kayıtları dışarı aktarıldı.");
            }}
            style={secondaryBtn}
          >
            ⬇ Dışarı Aktar
          </button>
        </div>

        <div style={{ fontSize: 12, color: "#a1a1aa" }}>{filteredAuditLogs.length} kayıt bulundu.</div>

        {/* Filter & Search Toolbar */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            value={auditSearch}
            onChange={(e) => { setAuditSearch(e.target.value); setAuditPage(1); }}
            placeholder="Ajan adı veya kullanıcı adıyla ara..."
            style={{ ...inputStyle, maxWidth: 260 }}
          />
          <select value={auditAction} onChange={(e) => { setAuditAction(e.target.value); setAuditPage(1); }} style={{ ...inputStyle, width: 210 }}>
            {AUDIT_ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select value={auditActorType} onChange={(e) => { setAuditActorType(e.target.value); setAuditPage(1); }} style={{ ...inputStyle, width: 185 }}>
            {ACTOR_TYPES.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <div style={{ display: "inline-flex", background: "#18181b", border: "1px solid #27272a", borderRadius: 8, padding: 2, gap: 2 }}>
            {[
              { label: "Son 24 saat", days: 1 },
              { label: "Son 7 gün", days: 7 },
              { label: "Son 30 gün", days: 30 },
              { label: "Son 90 gün", days: 90 }
            ].map((p) => (
              <button
                key={p.days}
                onClick={() => setAuditPresetDays((prev) => (prev === p.days ? null : p.days))}
                style={{
                  border: "none",
                  borderRadius: 6,
                  padding: "5px 9px",
                  fontSize: 12,
                  cursor: "pointer",
                  background: auditPresetDays === p.days ? "#3b82f6" : "transparent",
                  color: auditPresetDays === p.days ? "#fff" : "#a1a1aa"
                }}
              >
                {p.label}
              </button>
            ))}
          </div>
          <button onClick={() => setShowAuditDates((v) => !v)} style={ghostBtn}>📅 Tarih</button>
        </div>

        {showAuditDates && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <label style={{ fontSize: 12, color: "#a1a1aa" }}>
              Başlangıç:
              <input type="date" value={auditStartDate} onChange={(e) => setAuditStartDate(e.target.value)} style={{ ...inputStyle, width: 155, marginLeft: 8 }} />
            </label>
            <label style={{ fontSize: 12, color: "#a1a1aa" }}>
              Bitiş:
              <input type="date" value={auditEndDate} onChange={(e) => setAuditEndDate(e.target.value)} style={{ ...inputStyle, width: 155, marginLeft: 8 }} />
            </label>
          </div>
        )}

        {/* 10-Column Table */}
        <div className="card" style={{ overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                  <th style={thStyle}>Zaman</th>
                  <th style={thStyle}>Önem</th>
                  <th style={thStyle}>Aksiyon</th>
                  <th style={thStyle}>Organizasyon</th>
                  <th style={thStyle}>Varlık Tipi</th>
                  <th style={thStyle}>Detay</th>
                  <th style={thStyle}>Kullanıcı</th>
                  <th style={thStyle}>Cihaz</th>
                  <th style={thStyle}>IP Adresi</th>
                  <th style={thStyle}>Sonuç</th>
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ padding: 36, textAlign: "center", color: "#a1a1aa" }}>
                      Denetim kaydı bulunamadı.
                    </td>
                  </tr>
                ) : (
                  paged.map((l) => (
                    <tr key={l.id} style={{ borderBottom: "1px solid #27272a" }}>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>{new Date(l.timestampUtc).toLocaleString("tr-TR")}</td>
                      <td style={tdStyle}>
                        <span style={badgeStyle(l.severity === "Uyarı" ? "#78350f" : "#1e3a8a", l.severity === "Uyarı" ? "#fcd34d" : "#93c5fd")}>
                          {l.severity}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa", whiteSpace: "nowrap" }}>{l.action}</td>
                      <td style={tdStyle}>{l.organizationName}</td>
                      <td style={tdStyle}>{l.entityType}</td>
                      <td style={{ ...tdStyle, maxWidth: 280 }}>{l.details}</td>
                      <td style={tdStyle}>{l.actorName}</td>
                      <td style={tdStyle}>{l.deviceName}</td>
                      <td style={{ ...tdStyle, fontFamily: "monospace" }}>{l.ipAddress}</td>
                      <td style={tdStyle}>
                        <span style={badgeStyle(l.result === "Başarılı" ? "#14532d" : "#7f1d1d", l.result === "Başarılı" ? "#86efac" : "#fca5a5")}>
                          {l.result}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", fontSize: 12, color: "#a1a1aa" }}>
            <span>
              {filteredAuditLogs.length === 0
                ? "0 / 0"
                : `${startIdx + 1}-${Math.min(startIdx + auditPageSize, filteredAuditLogs.length)} / ${filteredAuditLogs.length}`}
            </span>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <select value={auditPageSize} onChange={(e) => { setAuditPageSize(Number(e.target.value)); setAuditPage(1); }} style={{ ...inputStyle, width: 72, padding: "4px 8px" }}>
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
              <button disabled={safePage <= 1} onClick={() => setAuditPage((p) => Math.max(1, p - 1))} style={ghostBtn}>‹</button>
              <span>{safePage} / {totalPages}</span>
              <button disabled={safePage >= totalPages} onClick={() => setAuditPage((p) => Math.min(totalPages, p + 1))} style={ghostBtn}>›</button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. OTURUMLAR
  // =========================================================================
  if (mode === "sessions") {
    const q = sessionSearch.trim().toLowerCase();
    const rangeMs =
      sessionRange === "24sa" ? 86_400_000 :
      sessionRange === "7g" ? 7 * 86_400_000 :
      sessionRange === "30g" ? 30 * 86_400_000 :
      sessionRange === "90g" ? 90 * 86_400_000 : 0;

    const filteredAgents = agentSessions.filter((a) => {
      if (q && !a.hostname.toLowerCase().includes(q) && !a.ipAddress.toLowerCase().includes(q)) return false;
      if (rangeMs && Date.now() - new Date(a.lastActivityUtc).getTime() > rangeMs) return false;
      return true;
    });

    const filteredUsers = userSessions.filter((u) => {
      if (q && !u.userEmail.toLowerCase().includes(q) && !u.ipAddress.toLowerCase().includes(q) && !u.userAgent.toLowerCase().includes(q)) return false;
      if (rangeMs && Date.now() - new Date(u.lastActivityUtc).getTime() > rangeMs) return false;
      return true;
    });

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 12, color: "#71717a", marginBottom: 4 }}>Sistem &amp; Loglar &gt; Oturumlar</div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Oturum Yönetimi</h1>
          </div>
          <button onClick={() => { loadSessions(); notify("Oturumlar yenilendi."); }} style={ghostBtn}>↻ Yenile</button>
        </div>

        {/* Filter Toolbar */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <input value={sessionSearch} onChange={(e) => setSessionSearch(e.target.value)} placeholder="Oturum ara..." style={{ ...inputStyle, maxWidth: 280 }} />
          <div style={{ display: "inline-flex", background: "#18181b", border: "1px solid #27272a", borderRadius: 8, padding: 2 }}>
            {(["24sa", "7g", "30g", "90g"] as const).map((r) => (
              <button
                key={r}
                onClick={() => setSessionRange((prev) => (prev === r ? "" : r))}
                style={{
                  border: "none",
                  borderRadius: 6,
                  padding: "5px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  background: sessionRange === r ? "#3b82f6" : "transparent",
                  color: sessionRange === r ? "#fff" : "#a1a1aa"
                }}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        {/* 2 Tabs with Count Badges */}
        <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #27272a" }}>
          <button
            onClick={() => setSessionTab("agents")}
            style={{
              background: "transparent",
              border: "none",
              borderBottom: sessionTab === "agents" ? "2px solid #3b82f6" : "2px solid transparent",
              color: sessionTab === "agents" ? "#fafafa" : "#a1a1aa",
              fontWeight: 600,
              padding: "10px 14px",
              cursor: "pointer",
              fontSize: 13
            }}
          >
            Ajan Oturumları <span style={{ ...badgeStyle("#27272a", "#d4d4d8"), marginLeft: 6 }}>{filteredAgents.length}</span>
          </button>
          <button
            onClick={() => setSessionTab("users")}
            style={{
              background: "transparent",
              border: "none",
              borderBottom: sessionTab === "users" ? "2px solid #3b82f6" : "2px solid transparent",
              color: sessionTab === "users" ? "#fafafa" : "#a1a1aa",
              fontWeight: 600,
              padding: "10px 14px",
              cursor: "pointer",
              fontSize: 13
            }}
          >
            Kullanıcı Oturumları <span style={{ ...badgeStyle("#27272a", "#d4d4d8"), marginLeft: 6 }}>{filteredUsers.length}</span>
          </button>
        </div>

        {/* Table */}
        <div className="card" style={{ overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            {sessionTab === "agents" ? (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                    <th style={thStyle}>Ajan Adı</th>
                    <th style={thStyle}>Bağlantı</th>
                    <th style={thStyle}>IP Adresi</th>
                    <th style={thStyle}>Süre</th>
                    <th style={thStyle}>Son Aktivite</th>
                    <th style={thStyle}>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAgents.slice(0, sessionPageSize).map((a) => (
                    <tr key={a.id} style={{ borderBottom: "1px solid #27272a" }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>{a.hostname}</td>
                      <td style={tdStyle}><span style={badgeStyle("#1e3a8a", "#93c5fd")}>{a.connection}</span></td>
                      <td style={{ ...tdStyle, fontFamily: "monospace" }}>{a.ipAddress}</td>
                      <td style={tdStyle}>{formatRelativeDuration(a.uptimeSeconds)}</td>
                      <td style={{ ...tdStyle, color: "#a1a1aa" }}>{formatTimeAgo(a.lastActivityUtc)}</td>
                      <td style={tdStyle}>
                        <span style={badgeStyle(a.status === "Aktif" ? "#14532d" : "#3f3f46", a.status === "Aktif" ? "#86efac" : "#d4d4d8")}>
                          {a.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {filteredAgents.length === 0 && (
                    <tr><td colSpan={6} style={{ padding: 32, textAlign: "center", color: "#a1a1aa" }}>Ajan oturumu bulunamadı.</td></tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                    <th style={{ ...thStyle, width: 34 }}></th>
                    <th style={thStyle}>Kullanıcı Adı</th>
                    <th style={thStyle}>Tarayıcı</th>
                    <th style={thStyle}>IP Adresi</th>
                    <th style={thStyle}>Süre</th>
                    <th style={thStyle}>Son Aktivite</th>
                    <th style={thStyle}>Durum</th>
                    <th style={{ ...thStyle, textAlign: "right" }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredUsers.slice(0, sessionPageSize).map((u) => {
                    const durSec = Math.max(0, Math.round((new Date(u.lastActivityUtc).getTime() - new Date(u.startedAtUtc).getTime()) / 1000));
                    const ended = u.status === "Sonlandırıldı";
                    return (
                      <tr key={u.id} style={{ borderBottom: "1px solid #27272a" }}>
                        <td style={tdStyle}>
                          <input
                            type="checkbox"
                            disabled={ended}
                            checked={selectedUserSessIds.includes(u.id)}
                            onChange={(e) =>
                              setSelectedUserSessIds((prev) =>
                                e.target.checked ? [...prev, u.id] : prev.filter((x) => x !== u.id)
                              )
                            }
                          />
                        </td>
                        <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>{u.userEmail}</td>
                        <td style={{ ...tdStyle, maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#a1a1aa" }} title={u.userAgent}>
                          {u.userAgent}
                        </td>
                        <td style={{ ...tdStyle, fontFamily: "monospace" }}>{u.ipAddress}</td>
                        <td style={tdStyle}>{formatRelativeDuration(durSec)}</td>
                        <td style={{ ...tdStyle, color: "#a1a1aa" }}>{formatTimeAgo(u.lastActivityUtc)}</td>
                        <td style={tdStyle}>
                          <span style={badgeStyle(u.status === "Aktif" ? "#14532d" : "#3f3f46", u.status === "Aktif" ? "#86efac" : "#d4d4d8")}>
                            {u.status}
                          </span>
                        </td>
                        <td style={{ ...tdStyle, textAlign: "right" }}>
                          {ended ? (
                            <span style={{ color: "#52525b" }}>—</span>
                          ) : (
                            <button onClick={() => terminateUserSession(u.id)} style={{ ...ghostBtn, color: "#f87171" }}>
                              Oturumu Sonlandır
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr><td colSpan={8} style={{ padding: 32, textAlign: "center", color: "#a1a1aa" }}>Kullanıcı oturumu bulunamadı.</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", fontSize: 12, color: "#a1a1aa" }}>
            <span>
              {sessionTab === "agents"
                ? `1-${Math.min(sessionPageSize, filteredAgents.length)} / ${filteredAgents.length}`
                : `1-${Math.min(sessionPageSize, filteredUsers.length)} / ${filteredUsers.length}`}
            </span>
            <select value={sessionPageSize} onChange={(e) => setSessionPageSize(Number(e.target.value))} style={{ ...inputStyle, width: 72, padding: "4px 8px" }}>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. GÜNCELLEME UYUMLULUĞU
  // =========================================================================
  if (mode === "updates") {
    const total = complianceRows.length;
    const compliant = complianceRows.filter((r) => r.status === "Uyumlu").length;
    const critical = complianceRows.filter((r) => r.status === "Kritik Risk").length;
    const nonCompliant = complianceRows.filter((r) => r.status === "Uyumsuz").length;
    const rebootPending = complianceRows.filter((r) => r.rebootRequired || r.status === "Yeniden Başlatma Bekliyor").length;
    const noData = complianceRows.filter((r) => r.status === "Veri Yok").length;
    const eligible = Math.max(0, total - noData);
    const rate = eligible > 0 ? Math.round((compliant / eligible) * 100) : 0;

    const onlineWin = complianceRows.filter((r) => r.isWindows && r.isOnline).length;
    const offlineWin = complianceRows.filter((r) => r.isWindows && !r.isOnline).length;

    const filteredRows = complianceRows.filter((r) => {
      if (onlyOnline && !r.isOnline) return false;
      if (compStatusFilter !== "Tüm Durumlar" && r.status !== compStatusFilter) return false;
      if (compSearch.trim() && !r.hostname.toLowerCase().includes(compSearch.trim().toLowerCase())) return false;
      return true;
    });

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Windows Update Uyumluluk</h1>
            <button onClick={() => onNavigate("help-center")} title="Yardım" style={{ ...ghostBtn, width: 26, height: 26, padding: 0, borderRadius: 999 }}>?</button>
          </div>
          <div style={{ fontSize: 13, color: "#a1a1aa", marginTop: 4 }}>
            Tüm makinelerdeki güncelleme uyumluluk durumunu izleyin
          </div>
        </div>

        {/* Conditional Reboot Pending Banner */}
        {rebootPending > 0 && (
          <div style={{ padding: "12px 16px", borderRadius: 8, background: "rgba(245,158,11,0.1)", border: "1px solid rgba(245,158,11,0.35)", color: "#fcd34d" }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>{rebootPending} cihaz yeniden başlatma bekliyor</div>
            <div style={{ fontSize: 12, marginTop: 3, color: "#fde68a" }}>
              Bu cihazlarda güncellemeler yüklenmiş ancak yeniden başlatılmamış. Güncellemelerin etkili olması için yeniden başlatın.
            </div>
          </div>
        )}

        {/* Compliance Gauge + 6 KPI Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 14, alignItems: "stretch" }}>
          <div className="card" style={{ padding: 18, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#d4d4d8" }}>Uyumluluk Oranı</div>
            <svg width="110" height="110" viewBox="0 0 110 110">
              <circle cx="55" cy="55" r="42" fill="none" stroke="#27272a" strokeWidth="12" />
              <circle
                cx="55" cy="55" r="42" fill="none" stroke="#22c55e" strokeWidth="12"
                strokeDasharray={`${(rate / 100) * 2 * Math.PI * 42} ${2 * Math.PI * 42}`}
                transform="rotate(-90 55 55)"
              />
              <text x="55" y="59" textAnchor="middle" fill="#fafafa" fontSize="18" fontWeight="700">{rate}%</text>
            </svg>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Güncel: <strong style={{ color: "#fafafa" }}>{compliant} / {total}</strong></div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center", fontSize: 11, color: "#a1a1aa" }}>
              <span><span style={{ color: "#22c55e" }}>●</span> Uyumlu</span>
              <span><span style={{ color: "#f97316" }}>●</span> Uyumsuz</span>
              <span><span style={{ color: "#ef4444" }}>●</span> Kritik Risk</span>
              <span><span style={{ color: "#71717a" }}>●</span> Veri Yok</span>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
            <StatMini title="Toplam Makine" value={total} color="#fafafa" />
            <StatMini title="Güncel" value={compliant} color="#4ade80" />
            <StatMini title="Kritik Risk" value={critical} color="#f87171" />
            <StatMini title="Uyumsuz" value={nonCompliant} color="#fb923c" />
            <StatMini title="Yeniden Başlatma Bekliyor" value={rebootPending} color="#facc15" />
            <StatMini title="Veri Yok" value={noData} color="#a1a1aa" />
          </div>
        </div>

        {/* Durum Açıklamaları */}
        <div className="card" style={{ padding: 14, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10, fontSize: 12 }}>
          <div><strong style={{ color: "#4ade80" }}>Uyumlu:</strong> <span style={{ color: "#a1a1aa" }}>Tüm kritik ve önemli güncellemeler yüklendi. Cihaz güvende.</span></div>
          <div><strong style={{ color: "#fb923c" }}>Uyumsuz:</strong> <span style={{ color: "#a1a1aa" }}>Önemli güncellemeler bekliyor. Yakın zamanda yüklenmesi önerilir.</span></div>
          <div><strong style={{ color: "#f87171" }}>Kritik Risk:</strong> <span style={{ color: "#a1a1aa" }}>Kritik güvenlik güncellemeleri yüklenmemiş. Acil müdahale gerektirir.</span></div>
          <div><strong style={{ color: "#facc15" }}>Yeniden Başlatma Bekliyor:</strong> <span style={{ color: "#a1a1aa" }}>Güncellemeler yüklendi ancak değişikliklerin geçerli olması için yeniden başlatma gerekiyor.</span></div>
          <div><strong style={{ color: "#a1a1aa" }}>Veri Yok:</strong> <span style={{ color: "#71717a" }}>Makineden henüz güncelleme verisi alınmadı. Bu makine uyumluluk oranına dahil edilmez.</span></div>
        </div>

        {/* Toolbar */}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button
              onClick={() => setOnlyOnline((v) => !v)}
              style={{
                ...ghostBtn,
                borderColor: onlyOnline ? "#3b82f6" : "#27272a",
                color: onlyOnline ? "#60a5fa" : "#d4d4d8"
              }}
            >
              {onlyOnline ? "✓ " : ""}Sadece Çevrimiçi
            </button>
            <select value={compStatusFilter} onChange={(e) => setCompStatusFilter(e.target.value)} style={{ ...inputStyle, width: 200 }}>
              {["Tüm Durumlar", "Uyumlu", "Uyumsuz", "Kritik Risk", "Yeniden Başlatma Bekliyor", "Veri Yok"].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
            <input value={compSearch} onChange={(e) => setCompSearch(e.target.value)} placeholder="Hostname ara..." style={{ ...inputStyle, width: 200 }} />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              onClick={() =>
                downloadCsv(
                  "guncelleme-uyumluluk.csv",
                  ["Hostname", "Durum", "Bekleyen", "Kritik", "Önemli", "Yeniden Başlat", "Son Güncelleme", "Son Kontrol"],
                  filteredRows.map((r) => [
                    r.hostname, r.status, `${r.pendingCount}`, `${r.criticalCount}`, `${r.importantCount}`,
                    r.rebootRequired ? "Evet" : "-", r.lastUpdateDate, new Date(r.lastCheckedUtc).toLocaleString("tr-TR")
                  ])
                )
              }
              style={secondaryBtn}
            >
              ⬇ Excel İndir
            </button>
            <button onClick={() => setShowBulkModal(true)} style={primaryBtn}>Tümünü Güncelle</button>
          </div>
        </div>

        <div style={{ fontSize: 12, color: "#71717a" }}>
          Kritik sütunu kırmızı, Önemli sütunu turuncu gösterilir. Son Kontrol sütunu makinenin son kontrol zamanını gösterir.
        </div>

        {/* 9-Column Table */}
        <div className="card" style={{ overflow: "hidden" }}>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                  <th style={thStyle}>Hostname</th>
                  <th style={thStyle}>Durum</th>
                  <th style={thStyle}>Bekleyen</th>
                  <th style={thStyle}>Kritik</th>
                  <th style={thStyle}>Önemli</th>
                  <th style={thStyle}>Yeniden Başlat</th>
                  <th style={thStyle}>Son Güncelleme</th>
                  <th style={thStyle}>Son Kontrol</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.slice(0, compPageSize).map((r) => (
                  <tr key={r.deviceId} style={{ borderBottom: "1px solid #27272a" }}>
                    <td style={tdStyle}>
                      <button
                        onClick={() => onSelectAgent(r.deviceId)}
                        style={{ background: "transparent", border: "none", color: "#fafafa", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 8, padding: 0 }}
                      >
                        <span style={{ width: 8, height: 8, borderRadius: 999, background: r.isOnline ? "#22c55e" : "#71717a" }} />
                        {r.hostname}
                      </button>
                    </td>
                    <td style={tdStyle}>
                      <span style={badgeStyle(
                        r.status === "Uyumlu" ? "#14532d" : r.status === "Kritik Risk" ? "#7f1d1d" : r.status === "Uyumsuz" ? "#7c2d12" : r.status === "Yeniden Başlatma Bekliyor" ? "#713f12" : "#27272a",
                        r.status === "Uyumlu" ? "#86efac" : r.status === "Kritik Risk" ? "#fca5a5" : r.status === "Uyumsuz" ? "#fdba74" : r.status === "Yeniden Başlatma Bekliyor" ? "#fde047" : "#a1a1aa"
                      )}>
                        {r.status}
                      </span>
                    </td>
                    <td style={tdStyle}>{r.pendingCount}</td>
                    <td style={{ ...tdStyle, color: r.criticalCount > 0 ? "#f87171" : "#a1a1aa", fontWeight: r.criticalCount > 0 ? 700 : 400 }}>{r.criticalCount}</td>
                    <td style={{ ...tdStyle, color: r.importantCount > 0 ? "#fb923c" : "#a1a1aa", fontWeight: r.importantCount > 0 ? 700 : 400 }}>{r.importantCount}</td>
                    <td style={tdStyle}>
                      {r.rebootRequired ? <span style={badgeStyle("#713f12", "#fde047")}>Yeniden Başlat</span> : "—"}
                    </td>
                    <td style={{ ...tdStyle, color: "#a1a1aa" }}>{r.lastUpdateDate || "—"}</td>
                    <td style={{ ...tdStyle, color: "#a1a1aa" }} title={new Date(r.lastCheckedUtc).toLocaleString("tr-TR")}>
                      {new Date(r.lastCheckedUtc).toLocaleDateString("tr-TR")}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      {r.rebootRequired ? (
                        <span style={{ color: "#52525b" }}>—</span>
                      ) : (
                        <button
                          disabled={!r.isOnline}
                          title={!r.isOnline ? "Makine çevrimdışı. Toplu güncelleme ile kuyruğa alabilirsiniz." : "Güncelleme başlat"}
                          onClick={() => triggerUpdateOperation("Kurulum", [r.deviceId])}
                          style={{ ...ghostBtn, opacity: r.isOnline ? 1 : 0.45, cursor: r.isOnline ? "pointer" : "not-allowed" }}
                        >
                          Güncelle
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr><td colSpan={9} style={{ padding: 32, textAlign: "center", color: "#a1a1aa" }}>Kayıt bulunamadı.</td></tr>
                )}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", fontSize: 12, color: "#a1a1aa" }}>
            <span>1-{Math.min(compPageSize, filteredRows.length)} / {filteredRows.length}</span>
            <select value={compPageSize} onChange={(e) => setCompPageSize(Number(e.target.value))} style={{ ...inputStyle, width: 72, padding: "4px 8px" }}>
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        {/* Bulk Confirm Modal */}
        {showBulkModal && (
          <div style={modalBackdrop}>
            <div style={{ ...modalCard, maxWidth: 460 }}>
              <div style={modalHeader}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Toplu Güncellemeyi Onayla</h3>
                <button onClick={() => setShowBulkModal(false)} style={closeXBtn}>✕</button>
              </div>
              <div style={{ padding: 20, fontSize: 13, color: "#d4d4d8", display: "flex", flexDirection: "column", gap: 10 }}>
                <div>
                  <strong>{onlineWin}</strong> çevrimiçi makineye gönderilecek, <strong>{offlineWin}</strong> çevrimdışı makine için kuyruğa alınacak.
                </div>
                <div style={{ color: "#a1a1aa" }}>Hedef organizasyon: «{orgName || "Medicom Bilişim"}»</div>
              </div>
              <div style={modalFooter}>
                <button onClick={() => setShowBulkModal(false)} style={secondaryBtn}>İptal</button>
                <button onClick={() => triggerUpdateOperation("Kurulum")} style={primaryBtn}>Tümünü Güncelle</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 4. GÜNCELLEME İŞLEMLERİ
  // =========================================================================
  const totalPending = complianceRows.reduce((s, r) => s + r.pendingCount, 0);
  const totalCritical = complianceRows.reduce((s, r) => s + r.criticalCount, 0);
  const totalImportant = complianceRows.reduce((s, r) => s + r.importantCount, 0);
  const rebootCount = complianceRows.filter((r) => r.rebootRequired).length;
  const winCount = complianceRows.filter((r) => r.isWindows).length;
  const nonWinCount = complianceRows.length - winCount;

  const filteredOps = operations.filter((op) => {
    const t = new Date(op.createdAtUtc).getTime();
    if (opRange === "24sa" && Date.now() - t > 86_400_000) return false;
    if (opRange === "7g" && Date.now() - t > 7 * 86_400_000) return false;
    if (opRange === "30g" && Date.now() - t > 30 * 86_400_000) return false;
    if (opStatusFilter !== "Tüm Durumlar" && op.status !== opStatusFilter) return false;
    if (opTypeFilter !== "Tüm Tipler" && op.operationType !== opTypeFilter) return false;
    if (opStartDate && t < new Date(opStartDate).getTime()) return false;
    if (opEndDate && t > new Date(opEndDate + "T23:59:59").getTime()) return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {toast && <div style={toastStyle}>{toast}</div>}

      <div>
        <div style={{ fontSize: 12, color: "#71717a", marginBottom: 4 }}>Güncelleme Uyumluluğu &gt; Güncelleme İşlemleri</div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Windows Update İşlemleri</h1>
          <button onClick={() => onNavigate("help-center")} title="Yardım" style={{ ...ghostBtn, width: 26, height: 26, padding: 0, borderRadius: 999 }}>?</button>
        </div>
        <div style={{ fontSize: 13, color: "#a1a1aa", marginTop: 4 }}>Makinelerdeki güncelleme işlemlerini takip edin</div>
      </div>

      {/* 5 KPI Summary Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))", gap: 12 }}>
        <StatMini title="Bekleyen Güncellemeler" value={`${complianceRows.filter((r) => r.pendingCount > 0).length} / ${winCount}`} sub={`${totalPending} toplam bekleyen güncelleme`} color="#fafafa" />
        <StatMini title="Kritik Güncellemeler" value={totalCritical} sub={`${totalImportant} önemli güncelleme`} color="#f87171" />
        <StatMini title="Yeniden Başlatma Gerekli" value={rebootCount} color="#facc15" />
        <StatMini title="Son İşlemler" value={operations.length} color="#60a5fa" />
        <StatMini
          title="Başarı Oranı"
          value={
            operations.length === 0
              ? "—"
              : `${Math.round((operations.filter((o) => o.status !== "Başarısız" && o.status !== "Zaman Aşımı").length / operations.length) * 100)}%`
          }
          sub={operations.length === 0 ? "Henüz işlem yok" : "Son dönem"}
          color="#4ade80"
        />
      </div>

      {/* Toplu İşlemler Card */}
      <div className="card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Toplu İşlemler</h2>
        <div style={{ fontSize: 12, color: "#a1a1aa" }}>
          Tahmini İndirme (Windows): 0 B · {winCount} makine · {totalPending} güncelleme · {nonWinCount} Windows dışı makine atlandı
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: "#d4d4d8", fontWeight: 500 }}>Eşzamanlılık:</span>
          <input type="range" min={1} max={10} value={concurrency} onChange={(e) => setConcurrency(Number(e.target.value))} style={{ width: 180 }} />
          <span style={{ ...badgeStyle("#27272a", "#fafafa"), minWidth: 28, textAlign: "center" }}>{concurrency}</span>
          <span style={{ fontSize: 11, color: "#71717a" }}>
            Aynı anda kaç makineye komut gönderileceğini belirtir. Düşük değer ağ yükünü azaltır, yüksek değer işlemi hızlandırır.
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button onClick={() => triggerUpdateOperation("Kontrol")} style={secondaryBtn}>Tümünü Kontrol Et</button>
          <button onClick={() => triggerUpdateOperation("Kurulum")} style={primaryBtn}>Tümüne Kur</button>
          <button onClick={() => triggerUpdateOperation("Yeniden Başlatma")} style={{ ...secondaryBtn, color: "#fca5a5" }}>Tümünü Yeniden Başlat</button>
        </div>
      </div>

      {/* Operations History Filter Bar */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "inline-flex", background: "#18181b", border: "1px solid #27272a", borderRadius: 8, padding: 2 }}>
          {([["all", "Tümü"], ["24sa", "24sa"], ["7g", "7g"], ["30g", "30g"]] as const).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setOpRange(id)}
              style={{
                border: "none",
                borderRadius: 6,
                padding: "5px 10px",
                fontSize: 12,
                cursor: "pointer",
                background: opRange === id ? "#3b82f6" : "transparent",
                color: opRange === id ? "#fff" : "#a1a1aa"
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <select value={opStatusFilter} onChange={(e) => setOpStatusFilter(e.target.value)} style={{ ...inputStyle, width: 175 }}>
          {["Tüm Durumlar", "Başlatıldı", "Devam Ediyor", "Tamamlandı", "Başarısız", "Zaman Aşımı", "Kısmi Başarılı"].map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select value={opTypeFilter} onChange={(e) => setOpTypeFilter(e.target.value)} style={{ ...inputStyle, width: 190 }}>
          {["Tüm Tipler", "Kontrol", "Kurulum", "Yeniden Başlatma", "Yeniden Başlatma İptal"].map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <input type="date" value={opStartDate} onChange={(e) => setOpStartDate(e.target.value)} title="Başlangıç tarihi" style={{ ...inputStyle, width: 148 }} />
        <input type="date" value={opEndDate} onChange={(e) => setOpEndDate(e.target.value)} title="Bitiş tarihi" style={{ ...inputStyle, width: 148 }} />
        <button
          disabled={filteredOps.length === 0}
          onClick={() =>
            downloadCsv(
              "guncelleme-islemleri.csv",
              ["Tarih", "Tür", "Hedef", "Eşzamanlılık", "Başlatan", "Durum"],
              filteredOps.map((o) => [new Date(o.createdAtUtc).toLocaleString("tr-TR"), o.operationType, o.targetSummary, `${o.concurrency}`, o.triggeredBy, o.status])
            )
          }
          style={{ ...secondaryBtn, opacity: filteredOps.length ? 1 : 0.45 }}
        >
          ⬇ Excel İndir
        </button>
      </div>

      {/* Operations Table or Empty State */}
      {filteredOps.length === 0 ? (
        <div className="card" style={{ padding: "48px 20px", textAlign: "center", color: "#a1a1aa", fontSize: 14 }}>
          İşlem bulunamadı
        </div>
      ) : (
        <div className="card" style={{ overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                <th style={thStyle}>Tarih</th>
                <th style={thStyle}>Tür</th>
                <th style={thStyle}>Hedef</th>
                <th style={thStyle}>Eşzamanlılık</th>
                <th style={thStyle}>Başlatan</th>
                <th style={thStyle}>Durum</th>
              </tr>
            </thead>
            <tbody>
              {filteredOps.map((o) => (
                <tr key={o.id} style={{ borderBottom: "1px solid #27272a" }}>
                  <td style={{ ...tdStyle, color: "#a1a1aa" }}>{new Date(o.createdAtUtc).toLocaleString("tr-TR")}</td>
                  <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>{o.operationType}</td>
                  <td style={tdStyle}>{o.targetSummary}</td>
                  <td style={tdStyle}>{o.concurrency}</td>
                  <td style={tdStyle}>{o.triggeredBy}</td>
                  <td style={tdStyle}><span style={badgeStyle("#1e3a8a", "#93c5fd")}>{o.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StatMini({ title, value, sub, color }: { title: string; value: number | string; sub?: string; color: string }) {
  return (
    <div className="card" style={{ padding: "14px 16px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
      <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>{title}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: "#71717a", marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

const primaryBtn: React.CSSProperties = { background: "#3b82f6", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" };
const secondaryBtn: React.CSSProperties = { background: "#27272a", color: "#e4e4e7", border: "1px solid #3f3f46", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 500, cursor: "pointer" };
const ghostBtn: React.CSSProperties = { background: "transparent", color: "#d4d4d8", border: "1px solid #27272a", borderRadius: 6, padding: "5px 10px", fontSize: 12, cursor: "pointer" };
const inputStyle: React.CSSProperties = { width: "100%", background: "#18181b", border: "1px solid #27272a", borderRadius: 8, padding: "7px 10px", color: "#fafafa", fontSize: 13, outline: "none" };
const thStyle: React.CSSProperties = { padding: "10px 12px", fontWeight: 500, fontSize: 12 };
const tdStyle: React.CSSProperties = { padding: "10px 12px", color: "#e4e4e7" };
const badgeStyle = (bg: string, color: string): React.CSSProperties => ({ display: "inline-block", padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: bg, color });
const modalBackdrop: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 };
const modalCard: React.CSSProperties = { width: "100%", background: "#18181b", border: "1px solid #27272a", borderRadius: 12, overflow: "hidden" };
const modalHeader: React.CSSProperties = { padding: "14px 20px", borderBottom: "1px solid #27272a", display: "flex", justifyContent: "space-between", alignItems: "center" };
const modalFooter: React.CSSProperties = { padding: "12px 20px", borderTop: "1px solid #27272a", display: "flex", justifyContent: "flex-end", gap: 8 };
const closeXBtn: React.CSSProperties = { background: "transparent", border: "none", color: "#a1a1aa", fontSize: 16, cursor: "pointer" };
const toastStyle: React.CSSProperties = { position: "fixed", bottom: 20, right: 20, background: "#18181b", border: "1px solid #3b82f6", color: "#fafafa", padding: "10px 16px", borderRadius: 8, fontSize: 13, zIndex: 80, boxShadow: "0 10px 25px rgba(0,0,0,0.4)" };
