"use client";

import React, { useMemo, useState } from "react";
import { AlertEvent, SecurityEvent } from "../types/api";
import { NotificationPrefsModal } from "./Phase2AutomationModals";

interface NotifItem {
  id: string;
  title: string;
  category: "Performans" | "Ajan" | "Güvenlik" | "Lisans" | "Sistem";
  severity: "Critical" | "Warning" | "Info";
  hostname: string;
  createdAtUtc: string;
}

export function NotificationsView({
  apiBase = "",
  alerts,
  securityEvents,
  onReload
}: {
  apiBase?: string;
  alerts: AlertEvent[];
  securityEvents: SecurityEvent[];
  onReload: () => void;
}) {
  const [showPrefs, setShowPrefs] = useState(false);
  const [readIds, setReadIds] = useState<string[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [catTab, setCatTab] = useState<"all" | "unread" | "Performans" | "Ajan" | "Güvenlik" | "Lisans" | "Sistem">("all");
  const [viewMode, setViewMode] = useState<"flat" | "grouped" | "compact">("flat");
  const [search, setSearch] = useState("");

  const items = useMemo<NotifItem[]>(() => {
    const fromAlerts: NotifItem[] = alerts.map((a) => ({
      id: `al-${a.id}`,
      title: `Alarm oluşturuldu: ${a.message} (${a.ruleName})`,
      category: a.ruleName.toLowerCase().includes("cpu") || a.ruleName.toLowerCase().includes("ram") || a.ruleName.toLowerCase().includes("disk") ? "Performans" : "Sistem",
      severity: a.severity === "Critical" ? "Critical" : a.severity === "Warning" ? "Warning" : "Info",
      hostname: a.hostname,
      createdAtUtc: a.createdAtUtc
    }));
    const fromSec: NotifItem[] = securityEvents.map((e) => ({
      id: `sec-${e.id}`,
      title: `Güvenlik Uyarısı: ${e.ruleName} — ${e.details}`,
      category: "Güvenlik",
      severity: e.severity === "Critical" ? "Critical" : "Warning",
      hostname: e.hostname,
      createdAtUtc: e.detectedAtUtc
    }));
    return [...fromAlerts, ...fromSec]
      .filter((x) => !dismissedIds.includes(x.id))
      .sort((a, b) => new Date(b.createdAtUtc).getTime() - new Date(a.createdAtUtc).getTime());
  }, [alerts, securityEvents, dismissedIds]);

  const unreadCount = items.filter((i) => !readIds.includes(i.id)).length;
  const critCount = items.filter((i) => i.severity === "Critical").length;
  const warnCount = items.filter((i) => i.severity === "Warning").length;

  const filtered = items.filter((i) => {
    if (catTab === "unread" && readIds.includes(i.id)) return false;
    if (catTab !== "all" && catTab !== "unread" && i.category !== catTab) return false;
    if (search.trim() && !`${i.title} ${i.hostname}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const markAllRead = () => setReadIds(items.map((i) => i.id));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Bildirimler</div>
          <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Bildirimler</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>Tüm sistem bildirimlerini görüntüleyin ve yönetin</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setShowPrefs(true)} className="btn-dark">⚙ Tercihler</button>
          <button onClick={onReload} className="btn-dark">↻ Yenile</button>
          <button onClick={markAllRead} className="btn-dark">✓ Tümünü okundu işaretle</button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
        <NotifKpi label="Toplam" value={items.length} />
        <NotifKpi label="Okunmamış" value={unreadCount} color="#60a5fa" />
        <NotifKpi label="Kritik" value={critCount} color="#f87171" />
        <NotifKpi label="Uyarı" value={warnCount} color="#facc15" />
      </div>

      {/* 7 Category Tabs */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderBottom: "1px solid #26262a", paddingBottom: 8 }}>
        {([
          { id: "all", label: "Tümü", count: items.length },
          { id: "unread", label: "Okunmamış", count: unreadCount },
          { id: "Performans", label: "Performans", count: items.filter((i) => i.category === "Performans").length },
          { id: "Ajan", label: "Ajan", count: items.filter((i) => i.category === "Ajan").length },
          { id: "Güvenlik", label: "Güvenlik", count: items.filter((i) => i.category === "Güvenlik").length },
          { id: "Lisans", label: "Lisans", count: 0 },
          { id: "Sistem", label: "Sistem", count: items.filter((i) => i.category === "Sistem").length }
        ] as const).map((t) => (
          <button
            key={t.id}
            onClick={() => setCatTab(t.id)}
            className="btn-dark"
            style={{ fontSize: 12, borderColor: catTab === t.id ? "#3b82f6" : "#2e2e33" }}
          >
            {t.label} <span style={{ color: "#71717a", marginLeft: 4 }}>{t.count}</span>
          </button>
        ))}
      </div>

      {/* Search & View Mode Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Bildirimlerde ara..." className="input-dark" style={{ width: 260 }} />
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setViewMode("flat")} className="btn-dark" style={{ fontSize: 11.5, borderColor: viewMode === "flat" ? "#3b82f6" : "#2e2e33" }}>Düz görünüm</button>
          <button onClick={() => setViewMode("grouped")} className="btn-dark" style={{ fontSize: 11.5, borderColor: viewMode === "grouped" ? "#3b82f6" : "#2e2e33" }}>Tarihe göre</button>
          <button onClick={() => setViewMode("compact")} className="btn-dark" style={{ fontSize: 11.5, borderColor: viewMode === "compact" ? "#3b82f6" : "#2e2e33" }}>Kompakt</button>
        </div>
      </div>

      {/* List */}
      <div className="card" style={{ padding: 14 }}>
        {filtered.length === 0 ? (
          <div style={{ textAlign: "center", padding: 26, color: "#71717a", fontSize: 13 }}>Bu filtrede bildirim bulunmuyor.</div>
        ) : (
          filtered.map((n) => {
            const isRead = readIds.includes(n.id);
            return (
              <div
                key={n.id}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 12,
                  padding: viewMode === "compact" ? "7px 6px" : "11px 8px",
                  borderBottom: "1px solid #242429",
                  opacity: isRead ? 0.6 : 1
                }}
              >
                <div>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    {!isRead && <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 999, background: "#1d4ed8", color: "#fff", fontWeight: 700 }}>Yeni</span>}
                    <span style={{ fontSize: 10.5, padding: "1px 6px", borderRadius: 6, background: "#27272a", color: "#d4d4d8" }}>{n.category}</span>
                    {n.severity === "Critical" && <span style={{ fontSize: 10.5, padding: "1px 6px", borderRadius: 6, background: "#450a0a", color: "#f87171", fontWeight: 700 }}>Acil</span>}
                    <strong style={{ fontSize: 13, color: "#fafafa" }}>{n.title}</strong>
                  </div>
                  <div style={{ fontSize: 11.5, color: "#71717a", marginTop: 3 }}>
                    🖥 {n.hostname} • {new Date(n.createdAtUtc).toLocaleString("tr-TR")}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  {!isRead && (
                    <button onClick={() => setReadIds((p) => [...p, n.id])} className="btn-dark" style={{ fontSize: 11, padding: "4px 8px" }}>
                      Okundu
                    </button>
                  )}
                  <button onClick={() => setDismissedIds((p) => [...p, n.id])} className="btn-dark" style={{ fontSize: 11, padding: "4px 8px", color: "#f87171" }}>
                    ✕
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {showPrefs && <NotificationPrefsModal apiBase={apiBase} onClose={() => setShowPrefs(false)} />}
    </div>
  );
}

function NotifKpi({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
