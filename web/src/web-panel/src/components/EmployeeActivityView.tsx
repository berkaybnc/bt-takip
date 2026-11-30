"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary } from "../types/api";

type ActivityTab = "today" | "people" | "trends" | "apps";

interface ActivityOverview {
  windowDays: number;
  departments: string[];
  workHours: { workStartTime: string; workEndTime: string; workDays: string[] };
  today: {
    totalPeople: number;
    attentionCount: number;
    teamProductivityPercent: number;
    onlineWorkingCount: number;
    idleCount: number;
    noDataCount: number;
    liveUsers: { deviceId: string; username: string; hostname: string; currentApp: string; status: string }[];
    afterHoursUsers: { deviceId: string; username: string; hostname: string; startedAt: string; activeMinutes: number }[];
    attentionItems: { type: string; deviceId: string; username: string; hostname: string; productivityPercent: number; targetPercent: number }[];
    timelines: {
      deviceId: string;
      username: string;
      hostname: string;
      isOnline: boolean;
      startedLabel: string;
      endedLabel: string;
      productivityPercent: number;
      activeMinutes: number;
      idleMinutes: number;
      segments: { hour: number; state: string }[];
    }[];
    summary: {
      productivityPercent: number;
      targetPercent: number;
      activeMinutes: number;
      idleMinutes: number;
      activeSharePercent: number;
      idleSharePercent: number;
    };
  };
  people: {
    deviceId: string;
    username: string;
    hostname: string;
    companyName: string;
    department: string;
    isOnline: boolean;
    sessionType: string;
    activeMinutes: number;
    idleMinutes: number;
    workMinutes: number;
    inputDensity: number;
    productivityPercent: number;
    lastSeenUtc: string;
  }[];
  machines: {
    deviceId: string;
    hostname: string;
    userCount: number;
    department: string;
    activeMinutes: number;
    idleMinutes: number;
    productivityPercent: number;
    users: { username: string; activeMinutes: number; idleMinutes: number; productivityPercent: number }[];
  }[];
  trends: {
    pulseScore: number;
    totalActiveMinutes: number;
    totalIdleMinutes: number;
    activeUserCount: number;
    appCount: number;
    dailyDistribution: { dateLabel: string; productivePct: number; neutralPct: number; unproductivePct: number; activeHours: number }[];
    heatmap: { dateLabel: string; hours: number[] }[];
    topProductiveApps: AppEntry[];
    topUnproductiveApps: AppEntry[];
  };
  apps: AppEntry[];
}

interface AppEntry {
  processKey: string;
  displayName: string;
  category: string;
  productivityLabel: "Verimli" | "Nötr" | "Verimsiz";
  hasRule: boolean;
  ruleScope: "AllOrg" | "SelectedMachines";
  userCount: number;
  totalMinutes: number;
  activeMinutes: number;
  idleMinutes: number;
  topUsers: { username: string; minutes: number }[];
}

function fmtMin(minutes: number): string {
  const m = Math.max(0, Math.round(minutes || 0));
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}dk`;
  return `${h}sa ${rem}dk`;
}

function initials(name: string): string {
  const clean = (name || "U").trim();
  const parts = clean.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function formatRelTime(iso: string): string {
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec} sn önce`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} dk önce`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} saat önce`;
  return `${Math.floor(hr / 24)} gün önce`;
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
  const [tab, setTab] = useState<ActivityTab>("today");
  const [days, setDays] = useState<1 | 7 | 30>(7);
  const [dayOffset, setDayOffset] = useState(0);
  const [deptFilter, setDeptFilter] = useState("");
  const [data, setData] = useState<ActivityOverview | null>(null);
  const [toast, setToast] = useState("");

  // Tab 1 (Bugün) UI state
  const [showLiveDrawer, setShowLiveDrawer] = useState(false);
  const [liveFilter, setLiveFilter] = useState<"all" | "active" | "idle" | "nodata">("all");
  const [liveSearch, setLiveSearch] = useState("");
  const [expandAfterHours, setExpandAfterHours] = useState(false);

  // Tab 2 (Kişiler) UI state
  const [peopleMode, setPeopleMode] = useState<"people" | "machines">("people");
  const [peopleSearch, setPeopleSearch] = useState("");
  const [peopleSort, setPeopleSort] = useState<"active" | "productivity" | "name">("active");
  const [expandedMachineId, setExpandedMachineId] = useState<string | null>(null);

  // Tab 3 (Trendler) UI state
  const [distMode, setDistMode] = useState<"percent" | "hours">("percent");
  const [openAcc, setOpenAcc] = useState<Record<string, boolean>>({
    rhythm: false,
    focus: false,
    apps: false
  });

  // Tab 4 (Uygulamalar) UI state
  const [appSearch, setAppSearch] = useState("");
  const [showAppFilter, setShowAppFilter] = useState(false);
  const [appCatFilter, setAppCatFilter] = useState("all");
  const [appProdFilter, setAppProdFilter] = useState<"all" | "Verimli" | "Verimsiz" | "Nötr">("all");
  const [selectedAppKey, setSelectedAppKey] = useState<string | null>(null);
  const [checkedApps, setCheckedApps] = useState<string[]>([]);

  const scopeQs = isSuperAdmin && companyFilter ? `&customerToken=${encodeURIComponent(companyFilter)}` : "";
  const deptQs = deptFilter ? `&department=${encodeURIComponent(deptFilter)}` : "";

  const loadOverview = async () => {
    try {
      const res = await authFetch(`${apiBase}/api/employee-activity/overview?days=${days}${scopeQs}${deptQs}`);
      if (res.ok) setData(await res.json());
    } catch {
      // Ignore transient errors
    }
  };

  useEffect(() => {
    loadOverview();
    const t = setInterval(loadOverview, 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, days, scopeQs, deptQs]);

  const openDevice = (deviceId: string) => {
    const found = devices.find((d) => d.deviceId === deviceId);
    if (found) onSelectAgent(found);
  };

  const viewedDate = new Date(Date.now() - dayOffset * 86400000);
  const viewedDateLabel = viewedDate.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "long",
    weekday: "long"
  });

  const exportPeopleCsv = () => {
    if (!data) return;
    const rows = [
      ["Kullanıcı", "Makine", "Departman", "Durum", "Aktif (dk)", "Boşta (dk)", "Üretkenlik (%)", "Son Aktivite"],
      ...data.people.map((p) => [
        p.username,
        p.hostname,
        p.department,
        p.isOnline ? "Çevrimiçi" : "Çevrimdışı",
        String(p.activeMinutes),
        String(p.idleMinutes),
        String(p.productivityPercent),
        new Date(p.lastSeenUtc).toLocaleString("tr-TR")
      ])
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "personel-aktiviteleri.csv";
    a.click();
  };

  const saveAppRule = async (processKey: string, productivityLabel: "Verimli" | "Nötr" | "Verimsiz", ruleScope: "AllOrg" | "SelectedMachines") => {
    const res = await authFetch(`${apiBase}/api/employee-activity/app-rule${isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : ""}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ processKey, productivityLabel, ruleScope })
    });
    if (res.ok) {
      setToast(`Kural güncellendi: ${processKey} → ${productivityLabel}`);
      setTimeout(() => setToast(""), 2500);
      loadOverview();
    }
  };

  // Filtered People
  const filteredPeople = useMemo(() => {
    const list = [...(data?.people ?? [])].filter((p) => {
      if (!peopleSearch.trim()) return true;
      const q = peopleSearch.toLowerCase();
      return `${p.username} ${p.hostname} ${p.department}`.toLowerCase().includes(q);
    });
    list.sort((a, b) => {
      if (peopleSort === "name") return a.username.localeCompare(b.username);
      if (peopleSort === "productivity") return b.productivityPercent - a.productivityPercent;
      return b.activeMinutes - a.activeMinutes;
    });
    return list;
  }, [data, peopleSearch, peopleSort]);

  // Filtered Apps
  const filteredApps = useMemo(() => {
    return (data?.apps ?? []).filter((a) => {
      if (appCatFilter !== "all" && a.category !== appCatFilter) return false;
      if (appProdFilter !== "all" && a.productivityLabel !== appProdFilter) return false;
      if (appSearch.trim()) {
        const q = appSearch.toLowerCase();
        if (!`${a.displayName} ${a.processKey} ${a.category}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [data, appCatFilter, appProdFilter, appSearch]);

  const selectedApp = (data?.apps ?? []).find((a) => a.processKey === selectedAppKey) ?? null;
  const appCategories = [...new Set((data?.apps ?? []).map((a) => a.category))];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Global Page Header + Filters */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Personel Aktiviteleri</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2 }}>
            <h1 style={{ margin: 0, fontSize: 21, fontWeight: 700, color: "#fafafa" }}>📊 Personel Aktiviteleri</h1>
            <button
              onClick={onOpenSettings}
              title="Mesai saatlerini düzenle"
              style={{
                width: 22,
                height: 22,
                borderRadius: "50%",
                background: "#27272a",
                border: "none",
                color: "#a1a1aa",
                fontSize: 12,
                cursor: "pointer"
              }}
            >
              ?
            </button>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {toast && (
            <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "5px 10px", borderRadius: 7 }}>
              ✓ {toast}
            </span>
          )}
          <select value={deptFilter} onChange={(e) => setDeptFilter(e.target.value)} className="input-dark">
            <option value="">Tüm Departmanlar</option>
            {(data?.departments ?? []).map((dep) => (
              <option key={dep} value={dep}>{dep}</option>
            ))}
          </select>

          {tab === "today" ? (
            <div style={{ display: "flex", alignItems: "center", background: "#141417", border: "1px solid #27272a", borderRadius: 7, overflow: "hidden" }}>
              <button onClick={() => setDayOffset((d) => d + 1)} className="btn-dark" style={{ border: "none", borderRadius: 0 }}>‹</button>
              <span style={{ padding: "0 12px", fontSize: 12.5, color: "#e4e4e7", fontWeight: 500 }}>{viewedDateLabel}</span>
              <button
                onClick={() => setDayOffset((d) => Math.max(0, d - 1))}
                disabled={dayOffset === 0}
                className="btn-dark"
                style={{ border: "none", borderRadius: 0, opacity: dayOffset === 0 ? 0.4 : 1 }}
              >
                ›
              </button>
            </div>
          ) : (
            <div style={{ display: "flex", background: "#141417", border: "1px solid #27272a", borderRadius: 7, padding: 2 }}>
              {([
                { label: "24s", val: 1 },
                { label: "7g", val: 7 },
                { label: "30g", val: 30 }
              ] as const).map((tf) => (
                <button
                  key={tf.val}
                  onClick={() => setDays(tf.val)}
                  style={{
                    background: days === tf.val ? "#1d4ed8" : "transparent",
                    color: days === tf.val ? "#ffffff" : "#a1a1aa",
                    border: "none",
                    borderRadius: 5,
                    padding: "5px 11px",
                    fontSize: 12,
                    fontWeight: days === tf.val ? 600 : 400,
                    cursor: "pointer"
                  }}
                >
                  {tf.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 4-Tab Underline Navigation */}
      <div style={{ display: "flex", gap: 18, borderBottom: "1px solid #26262a" }}>
        {([
          { id: "today", label: "Bugün" },
          { id: "people", label: "Kişiler" },
          { id: "trends", label: "Trendler" },
          { id: "apps", label: "Uygulamalar" }
        ] as const).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              background: "transparent",
              border: "none",
              borderBottom: tab === t.id ? "2px solid #3b82f6" : "2px solid transparent",
              color: tab === t.id ? "#fafafa" : "#a1a1aa",
              padding: "8px 4px",
              fontSize: 13.5,
              fontWeight: tab === t.id ? 600 : 400,
              cursor: "pointer"
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ===================== TAB 1: BUGÜN ===================== */}
      {tab === "today" && data && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ fontSize: 13, color: "#a1a1aa" }}>
            <strong style={{ color: "#e4e4e7" }}>{data.today.totalPeople}</strong> kişiden{" "}
            <strong style={{ color: data.today.attentionCount > 0 ? "#fb923c" : "#4ade80" }}>{data.today.attentionCount}</strong> tanesi dikkat gerektiriyor · ekip verimliliği{" "}
            <strong style={{ color: "#fafafa" }}>%{data.today.teamProductivityPercent}</strong>
          </div>

          {/* Live Status Bar */}
          <div className="card" style={{ padding: "11px 16px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 16, fontSize: 12.5, flexWrap: "wrap" }}>
                <span><span style={{ color: "#22c55e" }}>●</span> <strong>{data.today.onlineWorkingCount}</strong> çalışıyor</span>
                <span style={{ color: "#a1a1aa" }}><span style={{ color: "#60a5fa" }}>●</span> 0 toplantıda / video izliyor</span>
                <span style={{ color: "#a1a1aa" }}><span style={{ color: "#71717a" }}>●</span> {data.today.idleCount} boşta</span>
                <span style={{ color: "#a1a1aa" }}><span style={{ color: "#52525b" }}>●</span> {data.today.noDataCount} veri göndermiyor</span>
                <span style={{ fontSize: 11, color: "#71717a" }}>30 sn&apos;de bir yenilenir</span>
              </div>
              <button onClick={() => setShowLiveDrawer((v) => !v)} className="btn-dark" style={{ fontSize: 12 }}>
                {showLiveDrawer ? "Daha az göster ▲" : "Canlı görünüm ▼"}
              </button>
            </div>

            {showLiveDrawer && (
              <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #26262a", display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {([
                      { id: "all", label: `Tümü (${data.today.liveUsers.length})` },
                      { id: "active", label: `${data.today.onlineWorkingCount} Aktif` },
                      { id: "idle", label: `${data.today.idleCount} Boşta` },
                      { id: "nodata", label: `${data.today.noDataCount} Veri göndermiyor` }
                    ] as const).map((pill) => (
                      <button
                        key={pill.id}
                        onClick={() => setLiveFilter(pill.id)}
                        className="btn-dark"
                        style={{ fontSize: 11.5, padding: "4px 9px", borderColor: liveFilter === pill.id ? "#3b82f6" : "#2e2e33" }}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>
                  <input value={liveSearch} onChange={(e) => setLiveSearch(e.target.value)} placeholder="Ara..." className="input-dark" style={{ width: 180 }} />
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  {data.today.liveUsers
                    .filter((u) => (liveFilter === "all" || u.status === liveFilter) && `${u.username} ${u.hostname} ${u.currentApp}`.toLowerCase().includes(liveSearch.toLowerCase()))
                    .map((u) => (
                      <button
                        key={u.deviceId}
                        onClick={() => openDevice(u.deviceId)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "7px 12px",
                          borderRadius: 8,
                          background: "#141417",
                          border: "1px solid #27272a",
                          color: "#e4e4e7",
                          fontSize: 12,
                          cursor: "pointer"
                        }}
                      >
                        <span style={{ color: u.status === "active" ? "#22c55e" : u.status === "idle" ? "#eab308" : "#71717a" }}>●</span>
                        <strong>{u.username}</strong>
                        <span style={{ color: "#71717a" }}>– {u.currentApp}</span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* 2-Column Asymmetric Grid (~70% / ~30%) */}
          <div style={{ display: "grid", gridTemplateColumns: "2.2fr 1fr", gap: 14, alignItems: "start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              {/* Card 1: Dikkat Gerektirenler */}
              <div className="card" style={{ padding: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
                  <h3 style={{ margin: 0, fontSize: 15 }}>Dikkat Gerektirenler</h3>
                  <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, background: data.today.attentionCount > 0 ? "#450a0a" : "#14532d", color: data.today.attentionCount > 0 ? "#f87171" : "#4ade80" }}>
                    {data.today.attentionCount}
                  </span>
                </div>

                {data.today.afterHoursUsers.length === 0 && data.today.attentionItems.length === 0 ? (
                  <div style={{ fontSize: 13, color: "#4ade80", padding: "6px 0" }}>✓ Bugün dikkat gerektiren istisna tespit edilmedi.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    {data.today.afterHoursUsers.length > 0 && (
                      <div style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: "10px 12px" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                          <span style={{ fontSize: 13, color: "#e4e4e7" }}>
                            🕒 <strong>{data.today.afterHoursUsers.length} kişi</strong> mesai saatleri dışında çalıştı
                          </span>
                          <button onClick={() => setExpandAfterHours((v) => !v)} className="btn-dark" style={{ fontSize: 11.5, padding: "4px 9px" }}>
                            {expandAfterHours ? "Daha az göster" : `Listele (${data.today.afterHoursUsers.length})`}
                          </button>
                        </div>
                        {expandAfterHours && (
                          <div style={{ marginTop: 10, paddingTop: 8, borderTop: "1px solid #26262a", display: "flex", flexDirection: "column", gap: 6 }}>
                            {data.today.afterHoursUsers.map((u) => (
                              <button
                                key={u.deviceId}
                                onClick={() => openDevice(u.deviceId)}
                                style={{ textAlign: "left", background: "transparent", border: "none", color: "#93c5fd", fontSize: 12.5, cursor: "pointer", padding: "2px 0" }}
                              >
                                {u.username} ({u.hostname}) — son görülme: {u.startedAt} · {fmtMin(u.activeMinutes)}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {data.today.attentionItems.map((it) => (
                      <div
                        key={it.deviceId}
                        style={{
                          background: "#141417",
                          border: "1px solid #27272a",
                          borderRadius: 8,
                          padding: "10px 12px",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center"
                        }}
                      >
                        <div>
                          <div style={{ fontSize: 13, color: "#fb923c", fontWeight: 600 }}>↘ {it.username} hedefin altında</div>
                          <div style={{ fontSize: 11.5, color: "#71717a" }}>%{it.productivityPercent} · hedef %{it.targetPercent} ({it.hostname})</div>
                        </div>
                        <button onClick={() => openDevice(it.deviceId)} className="btn-dark" style={{ fontSize: 11.5, padding: "4px 9px" }}>
                          Profili aç
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Card 2: Günün Akışı */}
              <div className="card" style={{ padding: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, flexWrap: "wrap", gap: 8 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 15 }}>Günün Akışı</h3>
                    <div style={{ fontSize: 11.5, color: "#71717a", marginTop: 2 }}>
                      Mesai: ({data.workHours.workStartTime}–{data.workHours.workEndTime}, {data.workHours.workDays.join(", ")})
                    </div>
                  </div>
                </div>

                {data.today.timelines.length === 0 ? (
                  <div style={{ color: "#71717a", fontSize: 13, padding: "16px 0" }}>Henüz cihaz verisi yok.</div>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    {data.today.timelines.map((tl) => {
                      const isGood = tl.productivityPercent >= 65;
                      return (
                        <div
                          key={tl.deviceId}
                          onClick={() => openDevice(tl.deviceId)}
                          style={{ display: "grid", gridTemplateColumns: "155px 1fr 145px", gap: 12, alignItems: "center", cursor: "pointer" }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                            <div style={{ width: 30, height: 30, borderRadius: "50%", background: "#1d4ed8", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
                              {initials(tl.username)}
                            </div>
                            <div style={{ overflow: "hidden" }}>
                              <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fafafa", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tl.username}</div>
                              <div style={{ fontSize: 11, color: "#71717a", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tl.hostname}</div>
                            </div>
                          </div>

                          <div>
                            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#71717a", marginBottom: 3 }}>
                              <span>{tl.startedLabel} başladı</span>
                              <span>{tl.endedLabel} son veri</span>
                            </div>
                            <div style={{ display: "grid", gridTemplateColumns: "repeat(14, 1fr)", gap: 2, height: 14, background: "#141417", borderRadius: 4, padding: 2 }}>
                              {tl.segments.map((seg) => (
                                <div
                                  key={seg.hour}
                                  title={`${String(seg.hour).padStart(2, "0")}:00 — ${seg.state}`}
                                  style={{
                                    borderRadius: 2,
                                    background:
                                      seg.state === "productive" ? "#22c55e" :
                                      seg.state === "unproductive" ? "#f97316" :
                                      seg.state === "neutral" ? "#71717a" :
                                      seg.state === "idle" ? "#3f3f46" : "transparent"
                                  }}
                                />
                              ))}
                            </div>
                          </div>

                          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8 }}>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                padding: "2px 7px",
                                borderRadius: 6,
                                background: isGood ? "rgba(20, 83, 45, 0.55)" : "rgba(194, 65, 12, 0.3)",
                                color: isGood ? "#4ade80" : "#fb923c"
                              }}
                            >
                              %{tl.productivityPercent} verim
                            </span>
                            <strong style={{ fontSize: 12, color: "#fafafa", minWidth: 54, textAlign: "right" }}>{fmtMin(tl.activeMinutes)}</strong>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "#71717a", marginTop: 12, paddingLeft: 167, paddingRight: 157 }}>
                  <span>06:00</span>
                  <span>13:00</span>
                  <span>20:00</span>
                </div>

                <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 11, color: "#a1a1aa", marginTop: 12, paddingTop: 10, borderTop: "1px solid #242429" }}>
                  <span><span style={{ color: "#22c55e" }}>■</span> Üretken</span>
                  <span><span style={{ color: "#71717a" }}>■</span> Nötr</span>
                  <span><span style={{ color: "#f97316" }}>■</span> Verimsiz</span>
                  <span><span style={{ color: "#818cf8" }}>■</span> Pasif</span>
                  <span><span style={{ color: "#3f3f46" }}>■</span> Boşta Süre</span>
                </div>
              </div>
            </div>

            {/* Right Column: Günün Özeti */}
            <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Günün Özeti</h3>
              <SummaryBar
                label="Üretkenlik"
                right={`%${data.today.summary.productivityPercent} · hedef %${data.today.summary.targetPercent}`}
                pct={data.today.summary.productivityPercent}
                color="#22c55e"
              />
              <SummaryBar
                label="Çalışma süresi"
                right={`${fmtMin(data.today.summary.activeMinutes)} · %${data.today.summary.activeSharePercent}`}
                pct={data.today.summary.activeSharePercent}
                color="#3b82f6"
              />
              <SummaryBar
                label="Aktif Süre"
                right={`${fmtMin(data.today.summary.activeMinutes)} · %${data.today.summary.activeSharePercent}`}
                pct={data.today.summary.activeSharePercent}
                color="#3b82f6"
              />
              <SummaryBar
                label="Boşta Süre"
                right={`${fmtMin(data.today.summary.idleMinutes)} · %${data.today.summary.idleSharePercent}`}
                pct={data.today.summary.idleSharePercent}
                color="#71717a"
              />
              <div style={{ paddingTop: 10, borderTop: "1px solid #26262a", fontSize: 12, color: "#a1a1aa" }}>
                Hedef verimlilik: <strong style={{ color: "#fafafa" }}>%{data.today.summary.targetPercent}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== TAB 2: KİŞİLER ===================== */}
      {tab === "people" && data && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <input value={peopleSearch} onChange={(e) => setPeopleSearch(e.target.value)} placeholder="Kullanıcı ara..." className="input-dark" style={{ width: 220 }} />
              <div style={{ display: "flex", background: "#141417", border: "1px solid #27272a", borderRadius: 7, padding: 2 }}>
                <button
                  onClick={() => setPeopleMode("people")}
                  style={{ background: peopleMode === "people" ? "#27272c" : "transparent", color: "#fafafa", border: "none", borderRadius: 5, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Kişiler
                </button>
                <button
                  onClick={() => setPeopleMode("machines")}
                  style={{ background: peopleMode === "machines" ? "#27272c" : "transparent", color: "#fafafa", border: "none", borderRadius: 5, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                >
                  Makineler
                </button>
              </div>
            </div>

            <button
              onClick={exportPeopleCsv}
              style={{ background: "#16a34a", border: "none", color: "#fff", padding: "7px 14px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
            >
              ⬇ Dışa Aktar
            </button>
          </div>

          {peopleMode === "people" ? (
            <div className="card" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
                    <th style={{ padding: 10, cursor: "pointer" }} onClick={() => setPeopleSort("name")}>Kullanıcı Adı ⇅</th>
                    <th style={{ padding: 10 }}>Durum</th>
                    <th style={{ padding: 10 }}>Makineler</th>
                    <th style={{ padding: 10 }}>Departman</th>
                    <th style={{ padding: 10 }}>Oturum</th>
                    <th style={{ padding: 10, cursor: "pointer", color: peopleSort === "active" ? "#60a5fa" : "#71717a" }} onClick={() => setPeopleSort("active")}>Aktif Süre ↓</th>
                    <th style={{ padding: 10 }}>Boşta Süre</th>
                    <th style={{ padding: 10 }}>Çalışma süresi</th>
                    <th style={{ padding: 10 }}>Girdi yoğunluğu</th>
                    <th style={{ padding: 10, cursor: "pointer", color: peopleSort === "productivity" ? "#60a5fa" : "#71717a" }} onClick={() => setPeopleSort("productivity")}>Üretkenlik ⇅</th>
                    <th style={{ padding: 10 }}>Son Aktivite</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPeople.map((p) => (
                    <tr key={p.deviceId} onClick={() => openDevice(p.deviceId)} style={{ borderBottom: "1px solid #242429", cursor: "pointer" }}>
                      <td style={{ padding: 10, fontWeight: 600, color: "#fafafa" }}>{p.username}</td>
                      <td style={{ padding: 10, whiteSpace: "nowrap" }}>
                        <span style={{ color: p.isOnline ? "#4ade80" : "#a1a1aa" }}>
                          {p.isOnline ? "● Çevrimiçi" : `● ${formatRelTime(p.lastSeenUtc)}`}
                        </span>
                      </td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>🖥 {p.hostname}</td>
                      <td style={{ padding: 10, color: "#a1a1aa" }}>{p.department}</td>
                      <td style={{ padding: 10 }}>
                        <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 999, background: "#27272a", color: "#d4d4d8" }}>{p.sessionType}</span>
                      </td>
                      <td style={{ padding: 10, fontWeight: 600, color: "#fafafa" }}>{fmtMin(p.activeMinutes)}</td>
                      <td style={{ padding: 10, color: "#71717a" }}>{fmtMin(p.idleMinutes)}</td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>{fmtMin(p.workMinutes)}</td>
                      <td style={{ padding: 10, fontFamily: "monospace", color: "#a1a1aa" }}>{p.inputDensity > 0 ? `%${p.inputDensity}` : "—"}</td>
                      <td style={{ padding: 10, fontWeight: 700, color: p.productivityPercent >= 65 ? "#4ade80" : "#f87171" }}>
                        {p.productivityPercent}%
                      </td>
                      <td style={{ padding: 10, fontSize: 11.5, color: "#a1a1aa", whiteSpace: "nowrap" }}>
                        {new Date(p.lastSeenUtc).toLocaleDateString("tr-TR", { day: "2-digit", month: "short" })}{" "}
                        {new Date(p.lastSeenUtc).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="card" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
                    <th style={{ padding: 10, width: 30 }} />
                    <th style={{ padding: 10 }}>Cihaz Adı</th>
                    <th style={{ padding: 10 }}>Kullanıcı</th>
                    <th style={{ padding: 10 }}>Departman</th>
                    <th style={{ padding: 10 }}>Aktif Süre</th>
                    <th style={{ padding: 10 }}>Boşta Süre</th>
                    <th style={{ padding: 10 }}>Üretkenlik</th>
                  </tr>
                </thead>
                <tbody>
                  {data.machines.map((m) => {
                    const expanded = expandedMachineId === m.deviceId;
                    return (
                      <React.Fragment key={m.deviceId}>
                        <tr onClick={() => setExpandedMachineId(expanded ? null : m.deviceId)} style={{ borderBottom: "1px solid #242429", cursor: "pointer" }}>
                          <td style={{ padding: 10, color: "#a1a1aa" }}>{expanded ? "⌄" : "›"}</td>
                          <td style={{ padding: 10, fontWeight: 600, color: "#60a5fa" }}>{m.hostname}</td>
                          <td style={{ padding: 10 }}>{m.userCount}</td>
                          <td style={{ padding: 10, color: "#a1a1aa" }}>{m.department}</td>
                          <td style={{ padding: 10, fontWeight: 600 }}>{fmtMin(m.activeMinutes)}</td>
                          <td style={{ padding: 10, color: "#71717a" }}>{fmtMin(m.idleMinutes)}</td>
                          <td style={{ padding: 10, fontWeight: 700, color: m.productivityPercent >= 65 ? "#4ade80" : "#f87171" }}>{m.productivityPercent}%</td>
                        </tr>
                        {expanded &&
                          m.users.map((u, idx) => (
                            <tr key={idx} style={{ background: "#141417", borderBottom: "1px solid #242429" }}>
                              <td />
                              <td style={{ padding: "8px 10px", color: "#d4d4d8" }}>👤 {u.username}</td>
                              <td colSpan={2} />
                              <td style={{ padding: "8px 10px" }}>{fmtMin(u.activeMinutes)}</td>
                              <td style={{ padding: "8px 10px", color: "#71717a" }}>{fmtMin(u.idleMinutes)}</td>
                              <td style={{ padding: "8px 10px", color: u.productivityPercent >= 65 ? "#4ade80" : "#f87171" }}>{u.productivityPercent}%</td>
                            </tr>
                          ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ===================== TAB 3: TRENDLER ===================== */}
      {tab === "trends" && data && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          {/* Hero Banner: Verimlilik Nabzı */}
          <div
            style={{
              background: "linear-gradient(135deg, #1d4ed8 0%, #2563eb 55%, #0284c7 100%)",
              borderRadius: 12,
              padding: "20px 24px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 18
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
              <div>
                <div style={{ fontSize: 12, color: "rgba(255,255,255,0.85)", fontWeight: 600 }}>Verimlilik Nabzı</div>
                <div style={{ display: "flex", alignItems: "baseline", gap: 10, marginTop: 4 }}>
                  <span style={{ fontSize: 38, fontWeight: 800, color: "#ffffff", lineHeight: 1 }}>{data.trends.pulseScore}%</span>
                  <span style={{ fontSize: 12, fontWeight: 600, padding: "3px 9px", borderRadius: 999, background: "rgba(255,255,255,0.2)", color: "#fff" }}>
                    Hedef %65
                  </span>
                </div>
              </div>
              {/* 7-bar mini sparkline */}
              <div style={{ display: "flex", alignItems: "flex-end", gap: 4, height: 38 }}>
                {data.trends.dailyDistribution.map((d, i) => (
                  <div
                    key={i}
                    style={{
                      width: 6,
                      height: `${Math.max(18, d.productivePct)}%`,
                      background: "rgba(255,255,255,0.75)",
                      borderRadius: 3
                    }}
                  />
                ))}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, auto)", gap: 24 }}>
              <HeroStat label="Aktif Süre" value={fmtMin(data.trends.totalActiveMinutes)} />
              <HeroStat label="Boşta Süre" value={fmtMin(data.trends.totalIdleMinutes)} />
              <HeroStat label="Aktif Kullanıcı" value={`${data.trends.activeUserCount}`} />
              <HeroStat label="Uygulama" value={`${data.trends.appCount}`} />
            </div>
          </div>

          {/* Zaman Dağılımı Chart */}
          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Zaman Dağılımı</h3>
              <div style={{ display: "flex", background: "#141417", border: "1px solid #27272a", borderRadius: 7, padding: 2 }}>
                <button onClick={() => setDistMode("percent")} style={{ background: distMode === "percent" ? "#27272c" : "transparent", color: "#fafafa", border: "none", borderRadius: 5, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}>Yüzde</button>
                <button onClick={() => setDistMode("hours")} style={{ background: distMode === "hours" ? "#27272c" : "transparent", color: "#fafafa", border: "none", borderRadius: 5, padding: "4px 10px", fontSize: 12, cursor: "pointer" }}>Saat</button>
              </div>
            </div>
            <DistributionSvg days={data.trends.dailyDistribution} mode={distMode} />
            <div style={{ display: "flex", justifyContent: "center", gap: 18, fontSize: 11.5, color: "#a1a1aa", marginTop: 8 }}>
              <span><span style={{ color: "#22c55e" }}>●</span> Üretken</span>
              <span><span style={{ color: "#a1a1aa" }}>●</span> Nötr</span>
              <span><span style={{ color: "#f97316" }}>●</span> Verimsiz</span>
            </div>
          </div>

          {/* 2-Column Row: Top Kullanıcılar & Uygulama Kırılımı */}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div className="card" style={{ padding: 16 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Top Kullanıcılar</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {[...data.people].sort((a, b) => b.productivityPercent - a.productivityPercent).slice(0, 6).map((p) => (
                  <div key={p.deviceId} onClick={() => openDevice(p.deviceId)} style={{ display: "grid", gridTemplateColumns: "140px 1fr 38px", gap: 10, alignItems: "center", cursor: "pointer" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ width: 24, height: 24, borderRadius: "50%", background: "#27272c", color: "#fafafa", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700 }}>{initials(p.username)}</span>
                      <span style={{ fontSize: 12.5, color: "#e4e4e7", fontWeight: 600 }}>{p.username}</span>
                    </div>
                    <div style={{ height: 6, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
                      <div style={{ width: `${p.productivityPercent}%`, height: "100%", background: p.productivityPercent >= 65 ? "#22c55e" : "#ef4444" }} />
                    </div>
                    <strong style={{ fontSize: 12, textAlign: "right", color: p.productivityPercent >= 65 ? "#4ade80" : "#f87171" }}>{p.productivityPercent}</strong>
                  </div>
                ))}
              </div>
            </div>

            <div className="card" style={{ padding: 16 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Top Üretken &amp; Verimsiz Uygulamalar</h3>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#4ade80", marginBottom: 8 }}>● Üretken</div>
                  {data.trends.topProductiveApps.length === 0 ? (
                    <div style={{ fontSize: 12, color: "#71717a" }}>Henüz veri yok</div>
                  ) : (
                    data.trends.topProductiveApps.map((a, i) => (
                      <div key={a.processKey} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "4px 0", borderBottom: "1px solid #242429" }}>
                        <span style={{ color: "#e4e4e7" }}>{i + 1}. {a.displayName}</span>
                        <span style={{ color: "#a1a1aa" }}>{fmtMin(a.totalMinutes)}</span>
                      </div>
                    ))
                  )}
                </div>
                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#f87171", marginBottom: 8 }}>● Riskli / Verimsiz</div>
                  {data.trends.topUnproductiveApps.length === 0 ? (
                    <div style={{ fontSize: 12, color: "#4ade80" }}>✓ Verimsiz uygulama yok</div>
                  ) : (
                    data.trends.topUnproductiveApps.map((a, i) => (
                      <div key={a.processKey} style={{ display: "flex", justifyContent: "space-between", fontSize: 12, padding: "4px 0", borderBottom: "1px solid #242429" }}>
                        <span style={{ color: "#e4e4e7" }}>{i + 1}. {a.displayName}</span>
                        <span style={{ color: "#f87171" }}>{fmtMin(a.totalMinutes)}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Expandable Accordion: Çalışma Ritmi (24h Heatmap) */}
          <div className="card" style={{ overflow: "hidden" }}>
            <button
              onClick={() => setOpenAcc((p) => ({ ...p, rhythm: !p.rhythm }))}
              style={{ width: "100%", padding: "14px 18px", background: "#18181b", border: "none", color: "#fafafa", fontWeight: 600, fontSize: 14, display: "flex", justifyContent: "space-between", cursor: "pointer" }}
            >
              <span>Çalışma Ritmi (Saatlik Aktivite Deseni · Son 7 gün)</span>
              <span style={{ color: "#71717a" }}>{openAcc.rhythm ? "⌄" : "›"}</span>
            </button>
            {openAcc.rhythm && (
              <div style={{ padding: 16, borderTop: "1px solid #26262a", overflowX: "auto" }}>
                <div style={{ display: "grid", gridTemplateColumns: "68px repeat(24, 1fr)", gap: 3, alignItems: "center", fontSize: 10 }}>
                  <div />
                  {Array.from({ length: 24 }, (_, h) => (
                    <div key={h} style={{ textAlign: "center", color: "#71717a" }}>{h % 2 === 0 ? h : ""}</div>
                  ))}
                  {data.trends.heatmap.map((row) => (
                    <React.Fragment key={row.dateLabel}>
                      <div style={{ color: "#a1a1aa", fontSize: 11 }}>{row.dateLabel}</div>
                      {row.hours.map((cnt, h) => (
                        <div
                          key={h}
                          title={`${row.dateLabel} ${String(h).padStart(2, "0")}:00 — ${cnt} örnek`}
                          style={{
                            height: 18,
                            borderRadius: 3,
                            background: cnt === 0 ? "#141417" : cnt < 3 ? "#1e3a8a" : cnt < 8 ? "#2563eb" : "#3b82f6"
                          }}
                        />
                      ))}
                    </React.Fragment>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== TAB 4: UYGULAMALAR ===================== */}
      {tab === "apps" && data && (
        <div className="card" style={{ display: "grid", gridTemplateColumns: "320px 1fr", minHeight: 520, overflow: "hidden" }}>
          {/* Left Pane: Search + Filter + App List */}
          <div style={{ borderRight: "1px solid #26262a", display: "flex", flexDirection: "column", maxHeight: 620 }}>
            <div style={{ padding: 12, borderBottom: "1px solid #26262a", display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", gap: 6 }}>
                <input value={appSearch} onChange={(e) => setAppSearch(e.target.value)} placeholder="Uygulama ara..." className="input-dark" style={{ flex: 1 }} />
                <button onClick={() => setShowAppFilter((v) => !v)} className="btn-dark" style={{ fontSize: 12, padding: "6px 10px" }}>
                  Filtre
                </button>
              </div>

              {showAppFilter && (
                <div style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 10, display: "grid", gap: 8 }}>
                  <select value={appCatFilter} onChange={(e) => setAppCatFilter(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                    <option value="all">Tüm Kategoriler</option>
                    {appCategories.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                    {(["all", "Verimli", "Verimsiz", "Nötr"] as const).map((lbl) => (
                      <button
                        key={lbl}
                        onClick={() => setAppProdFilter(lbl)}
                        className="btn-dark"
                        style={{ fontSize: 11, padding: "3px 7px", borderColor: appProdFilter === lbl ? "#3b82f6" : "#2e2e33" }}
                      >
                        {lbl === "all" ? `Tümü (${data.apps.length})` : lbl}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div style={{ overflowY: "auto", flex: 1 }}>
              {filteredApps.length === 0 ? (
                <div style={{ padding: 20, fontSize: 12.5, color: "#71717a", textAlign: "center" }}>Uygulama bulunamadı.</div>
              ) : (
                filteredApps.map((app) => {
                  const isSel = selectedAppKey === app.processKey;
                  const isChk = checkedApps.includes(app.processKey);
                  return (
                    <div
                      key={app.processKey}
                      onClick={() => setSelectedAppKey(app.processKey)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        padding: "10px 12px",
                        borderBottom: "1px solid #1f1f23",
                        cursor: "pointer",
                        background: isSel ? "rgba(37, 99, 235, 0.16)" : "transparent"
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: 8, overflow: "hidden" }}>
                        <input
                          type="checkbox"
                          checked={isChk}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() =>
                            setCheckedApps((prev) =>
                              prev.includes(app.processKey) ? prev.filter((x) => x !== app.processKey) : [...prev, app.processKey]
                            )
                          }
                        />
                        <div style={{ width: 26, height: 26, borderRadius: 6, background: "#27272c", color: "#fafafa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700, flexShrink: 0 }}>
                          {initials(app.displayName)}
                        </div>
                        <div style={{ overflow: "hidden" }}>
                          <div style={{ fontSize: 12.5, fontWeight: 600, color: "#fafafa", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                            {app.displayName}
                          </div>
                          <div style={{ fontSize: 11, color: "#71717a" }}>
                            {app.processKey} · <span style={{ color: app.productivityLabel === "Verimli" ? "#4ade80" : app.productivityLabel === "Verimsiz" ? "#f87171" : "#a1a1aa" }}>{app.productivityLabel}</span>
                          </div>
                        </div>
                      </div>
                      <span style={{ fontSize: 11.5, color: "#a1a1aa", whiteSpace: "nowrap", fontFamily: "monospace" }}>
                        {fmtMin(app.totalMinutes)}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Pane: Selected App Detail & Rule Editor */}
          <div style={{ padding: 22 }}>
            {!selectedApp ? (
              <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "#71717a", gap: 8 }}>
                <div style={{ fontSize: 28 }}>⊞</div>
                <div style={{ fontSize: 13.5 }}>Detaylarını görmek için soldan bir uygulama seçin</div>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                {/* Header */}
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div style={{ width: 42, height: 42, borderRadius: 10, background: "#27272c", color: "#fafafa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700 }}>
                    {initials(selectedApp.displayName)}
                  </div>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 18, color: "#fafafa" }}>{selectedApp.displayName}</h2>
                    <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
                      <code>{selectedApp.processKey}</code> · <span style={{ color: "#4ade80" }}>● {selectedApp.category}</span>
                    </div>
                  </div>
                </div>

                {/* Usage Summary & Stacked Bar */}
                <div>
                  <div style={{ fontSize: 15, fontWeight: 700, color: "#fafafa", marginBottom: 8 }}>
                    {fmtMin(selectedApp.totalMinutes)}{" "}
                    <span style={{ fontSize: 12, fontWeight: 400, color: "#a1a1aa" }}>toplam · {selectedApp.userCount} kullanıcı</span>
                  </div>
                  <div style={{ height: 8, background: "#27272a", borderRadius: 999, overflow: "hidden", display: "flex" }}>
                    <div
                      style={{
                        width: `${selectedApp.totalMinutes > 0 ? (selectedApp.activeMinutes / selectedApp.totalMinutes) * 100 : 100}%`,
                        background: "#22c55e"
                      }}
                    />
                    <div style={{ flex: 1, background: "#52525b" }} />
                  </div>
                  <div style={{ display: "flex", gap: 16, fontSize: 11.5, color: "#a1a1aa", marginTop: 6 }}>
                    <span><span style={{ color: "#22c55e" }}>●</span> Aktif {fmtMin(selectedApp.activeMinutes)}</span>
                    <span><span style={{ color: "#71717a" }}>●</span> Boşta {fmtMin(selectedApp.idleMinutes)}</span>
                  </div>
                </div>

                {/* Rule Configuration */}
                <div style={{ padding: 14, background: "#141417", border: "1px solid #27272a", borderRadius: 10, display: "grid", gap: 14 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
                    <div>
                      <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Verimlilik etiketi</div>
                      <div style={{ display: "flex", gap: 6 }}>
                        {(["Verimli", "Nötr", "Verimsiz"] as const).map((lbl) => {
                          const active = selectedApp.productivityLabel === lbl;
                          const color = lbl === "Verimli" ? "#16a34a" : lbl === "Verimsiz" ? "#dc2626" : "#52525b";
                          return (
                            <button
                              key={lbl}
                              onClick={() => saveAppRule(selectedApp.processKey, lbl, selectedApp.ruleScope)}
                              style={{
                                flex: 1,
                                padding: "7px 10px",
                                borderRadius: 7,
                                border: active ? `1px solid ${color}` : "1px solid #2e2e33",
                                background: active ? color : "#18181b",
                                color: "#ffffff",
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: "pointer"
                              }}
                            >
                              {lbl}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Kural yazılacak kapsam:</div>
                      <div style={{ display: "flex", gap: 6 }}>
                        {([
                          { id: "AllOrg", label: "Tüm organizasyon" },
                          { id: "SelectedMachines", label: "Seçili makineler" }
                        ] as const).map((sc) => {
                          const active = selectedApp.ruleScope === sc.id;
                          return (
                            <button
                              key={sc.id}
                              onClick={() => saveAppRule(selectedApp.processKey, selectedApp.productivityLabel, sc.id)}
                              style={{
                                flex: 1,
                                padding: "7px 10px",
                                borderRadius: 7,
                                border: active ? "1px solid #3b82f6" : "1px solid #2e2e33",
                                background: active ? "rgba(37, 99, 235, 0.25)" : "#18181b",
                                color: active ? "#93c5fd" : "#a1a1aa",
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: "pointer"
                              }}
                            >
                              {sc.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <div style={{ fontSize: 11, color: "#71717a", lineHeight: 1.5 }}>
                    {selectedApp.hasRule
                      ? "✓ Bu uygulama için özel verimlilik kuralı kayıtlı ve tüm raporlara uygulanıyor."
                      : "Bu kapsamda henüz özel kural yok; gösterilen değer kategori varsayılanıdır."}
                  </div>
                </div>

                {/* En Çok Kullananlar */}
                <div>
                  <h3 style={{ margin: "0 0 10px", fontSize: 14, color: "#fafafa" }}>👥 En Çok Kullananlar</h3>
                  {selectedApp.topUsers.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: "#71717a" }}>Bu uygulamayı kullanan aktif kullanıcı kaydı yok.</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                      {selectedApp.topUsers.map((u) => (
                        <div key={u.username} style={{ display: "flex", justifyContent: "space-between", padding: "8px 10px", background: "#141417", borderRadius: 7, fontSize: 12.5 }}>
                          <span style={{ color: "#e4e4e7", fontWeight: 600 }}>👤 {u.username}</span>
                          <span style={{ color: "#a1a1aa", fontFamily: "monospace" }}>{fmtMin(u.minutes)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryBar({ label, right, pct, color }: { label: string; right: string; pct: number; color: string }) {
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 5 }}>
        <span style={{ color: "#d4d4d8", fontWeight: 500 }}>{label}</span>
        <span style={{ color: "#a1a1aa" }}>{right}</span>
      </div>
      <div style={{ height: 6, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
        <div style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: "100%", background: color }} />
      </div>
    </div>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: "rgba(255,255,255,0.75)" }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, color: "#ffffff", marginTop: 2 }}>{value}</div>
    </div>
  );
}

function DistributionSvg({
  days,
  mode
}: {
  days: { dateLabel: string; productivePct: number; neutralPct: number; unproductivePct: number; activeHours: number }[];
  mode: "percent" | "hours";
}) {
  const w = 860;
  const h = 150;
  const padL = 32;
  const padR = 14;
  const padT = 12;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxY = mode === "percent" ? 100 : Math.max(8, ...days.map((d) => d.activeHours));

  const pathFor = (vals: number[]) =>
    vals
      .map((v, i) => {
        const x = padL + (i / Math.max(1, vals.length - 1)) * plotW;
        const y = padT + plotH * (1 - Math.min(maxY, Math.max(0, v)) / maxY);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 165, display: "block" }}>
      {[0, 0.5, 1].map((f, i) => {
        const y = padT + plotH * (1 - f);
        return (
          <g key={i}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#26262a" strokeDasharray="3 3" />
            <text x={padL - 6} y={y + 3} textAnchor="end" fill="#71717a" fontSize="9">
              {Math.round(maxY * f)}{mode === "percent" ? "%" : "s"}
            </text>
          </g>
        );
      })}
      {mode === "percent" ? (
        <>
          <path d={pathFor(days.map((d) => d.productivePct))} fill="none" stroke="#22c55e" strokeWidth="2.2" />
          <path d={pathFor(days.map((d) => d.neutralPct))} fill="none" stroke="#a1a1aa" strokeWidth="1.8" />
          <path d={pathFor(days.map((d) => d.unproductivePct))} fill="none" stroke="#f97316" strokeWidth="1.8" />
        </>
      ) : (
        <path d={pathFor(days.map((d) => d.activeHours))} fill="none" stroke="#3b82f6" strokeWidth="2.2" />
      )}
      {days.map((d, i) => {
        const x = padL + (i / Math.max(1, days.length - 1)) * plotW;
        return (
          <text key={d.dateLabel} x={x} y={h - 6} textAnchor="middle" fill="#71717a" fontSize="9">
            {d.dateLabel}
          </text>
        );
      })}
    </svg>
  );
}
