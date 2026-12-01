"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Sidebar, NavView } from "../components/Sidebar";
import { ActivityPoint, AgentActivityChart, DonutChart, HorizontalBarList } from "../components/DashboardCharts";
import { AgentDetailView } from "../components/AgentDetailView";
import { AgentSettingsView } from "../components/AgentSettingsView";
import { AgentsMapView } from "../components/AgentsMapView";
import { PerformanceView } from "../components/PerformanceView";
import { EmployeeActivityView } from "../components/EmployeeActivityView";
import { DeskDevicesView } from "../components/DeskDevicesView";
import { UsersManagementView } from "../components/UsersManagementView";
import { AlarmsModuleView } from "../components/AlarmsModuleView";
import { AgentInstallerView } from "../components/AgentInstallerView";
import { TicketsModuleView } from "../components/TicketsModuleView";
import { SecurityModuleView } from "../components/SecurityModuleView";
import { NetworkModuleView } from "../components/NetworkModuleView";
import { SoftwareDeploymentView } from "../components/SoftwareDeploymentView";
import { NotificationsView } from "../components/NotificationsView";
import { AssetsModuleView } from "../components/AssetsModuleView";
import { OrganizationModuleView } from "../components/OrganizationModuleView";
import { ReportsAndBillingView } from "../components/ReportsAndBillingView";
import { SystemManagementView } from "../components/SystemManagementView";
import { HelpAndToolsView } from "../components/HelpAndToolsView";
import { Security2FAModal, FeedbackModal } from "../components/ProfileAndFeedbackModals";
import { DownloadAgentModal } from "../components/DownloadAgentModal";
import { LoginView } from "../components/LoginView";
import { authFetch, getStoredToken, setStoredToken } from "../lib/authFetch";
import { AppLang, getStoredLang, setStoredLang, trLabel } from "../lib/i18n";
import {
  AgentsListView,
  OrganizationsAndLicensesView
} from "../components/ManagementViews";
import {
  AlertEvent,
  AlertRule,
  AuthUser,
  CredentialSummary,
  DeviceSummary,
  ManualAsset,
  Organization,
  RemoteSession,
  SecurityEvent,
  SoftwareLicense,
  Ticket,
  WarrantyRecord
} from "../types/api";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "";

export default function ControlPanelPage() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [companyFilter, setCompanyFilter] = useState<string>("");

  const [activeView, setActiveView] = useState<NavView>("dashboard");
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [showBanner, setShowBanner] = useState(true);
  const [showDownloadModal, setShowDownloadModal] = useState(false);
  const [show2FAModal, setShow2FAModal] = useState(false);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [lang, setLang] = useState<AppLang>("tr");
  const [planStatus, setPlanStatus] = useState<{ planTier: string; usedSeats: number; maxSeats: number; overLimit: boolean; trialDaysRemaining: number } | null>(null);
  const [searchText, setSearchText] = useState("");
  const [toast, setToast] = useState("");
  const [lastUpdated, setLastUpdated] = useState("-");

  const [devices, setDevices] = useState<DeviceSummary[]>([]);
  const [alerts, setAlerts] = useState<AlertEvent[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [sessions, setSessions] = useState<RemoteSession[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEvent[]>([]);
  const [alertRules, setAlertRules] = useState<AlertRule[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [assets, setAssets] = useState<ManualAsset[]>([]);
  const [deletedAssets, setDeletedAssets] = useState<ManualAsset[]>([]);
  const [vaultItems, setVaultItems] = useState<CredentialSummary[]>([]);
  const [warranties, setWarranties] = useState<WarrantyRecord[]>([]);
  const [licenses, setLicenses] = useState<SoftwareLicense[]>([]);
  const [activityHistory, setActivityHistory] = useState<ActivityPoint[]>([]);

  useEffect(() => {
    setLang(getStoredLang());
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    authFetch(`${API_BASE}/api/auth/me`)
      .then((r) => (r.ok ? r.json() : null))
      .then((u) => {
        setUser(u);
        if (!u) setStoredToken(null);
      })
      .finally(() => setAuthChecked(true));
  }, []);

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setCompanyFilter("");
    setActiveView("dashboard");
  };

  const loadAll = async () => {
    if (!user) return;
    const scopeQs = user.role === "SuperAdmin" && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
    try {
      const [devR, alertR, ticketR, sessR, secR, ruleR, orgR, assetR, trashR, vaultR, actR, warR, licR, planR] =
        await Promise.all([
          authFetch(`${API_BASE}/api/devices${scopeQs}`),
          authFetch(`${API_BASE}/api/alerts${scopeQs}`),
          authFetch(`${API_BASE}/api/tickets${scopeQs}`),
          authFetch(`${API_BASE}/api/remote/sessions`),
          authFetch(`${API_BASE}/api/security/events${scopeQs}`),
          authFetch(`${API_BASE}/api/alert-rules`),
          authFetch(`${API_BASE}/api/organizations`),
          authFetch(`${API_BASE}/api/assets`),
          authFetch(`${API_BASE}/api/assets?deleted=true`),
          authFetch(`${API_BASE}/api/vault`),
          authFetch(`${API_BASE}/api/activity`),
          authFetch(`${API_BASE}/api/warranties`),
          authFetch(`${API_BASE}/api/licenses`),
          authFetch(`${API_BASE}/api/plan/status${scopeQs}`)
        ]);

      if (devR.status === 401) {
        handleLogout();
        return;
      }

      if (devR.ok) setDevices(await devR.json());
      if (alertR.ok) setAlerts(await alertR.json());
      if (ticketR.ok) setTickets(await ticketR.json());
      if (sessR.ok) setSessions(await sessR.json());
      if (secR.ok) setSecurityEvents(await secR.json());
      if (ruleR.ok) setAlertRules(await ruleR.json());
      if (orgR.ok) setOrgs(await orgR.json());
      if (assetR.ok) setAssets(await assetR.json());
      if (trashR.ok) setDeletedAssets(await trashR.json());
      if (vaultR.ok) setVaultItems(await vaultR.json());
      if (actR.ok) setActivityHistory(await actR.json());
      if (warR.ok) setWarranties(await warR.json());
      if (licR.ok) setLicenses(await licR.json());
      if (planR.ok) setPlanStatus(await planR.json());
      setLastUpdated(new Date().toLocaleTimeString("tr-TR"));
    } catch {
      setToast("Backend API (http://localhost:5100) çalışmıyor.");
    }
  };

  useEffect(() => {
    if (!user) return;
    loadAll();
    const t = setInterval(loadAll, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, companyFilter]);

  const triggerRemoteConnect = async (remoteId: string, hostname: string) => {
    const cleanId = remoteId.replace(/\s+/g, "").trim();
    if (!cleanId) {
      setToast(`${hostname} için RustDesk ID bulunamadı.`);
      return;
    }

    try {
      await navigator.clipboard?.writeText(cleanId);
    } catch {
      // Ignore clipboard permission errors
    }

    // Launch local RustDesk client directly via URI protocol
    window.location.href = `rustdesk://${cleanId}`;
    setToast(`RustDesk başlatılıyor: ${hostname} (ID: ${cleanId} panoya kopyalandı).`);
  };

  const triggerInventoryRefresh = async (deviceId: string) => {
    const res = await authFetch(`${API_BASE}/api/devices/${deviceId}/refresh`, { method: "POST" });
    setToast(res.ok ? "Envanter yenileme komutu ajana gönderildi." : "Cihaz çevrimdışı.");
    setTimeout(loadAll, 1500);
  };

  const openAgentDetail = (d: DeviceSummary) => {
    setSelectedDeviceId(d.deviceId);
    setActiveView("agent-detail");
  };

  const selectedDevice = devices.find((d) => d.deviceId === selectedDeviceId) ?? devices[0] ?? null;

  const onlineDevices = devices.filter((d) => d.isOnline);
  const avgCpu = onlineDevices.length ? Math.round(onlineDevices.reduce((s, d) => s + d.cpuUsagePercent, 0) / onlineDevices.length) : 0;
  const avgRam = onlineDevices.length ? Math.round(onlineDevices.reduce((s, d) => s + d.ramUsagePercent, 0) / onlineDevices.length) : 0;
  const avgDisk = onlineDevices.length ? Math.round(onlineDevices.reduce((s, d) => s + d.diskUsagePercent, 0) / onlineDevices.length) : 0;
  const openTickets = tickets.filter((t) => t.status !== "Kapandı" && t.status !== "Çözüldü").length;
  const totalSeats = orgs.reduce((s, o) => s + o.maxDevices, 0);
  const healthScore = devices.length === 0 ? 0 : Math.max(0, Math.round((onlineDevices.length / devices.length) * 100 - Math.min(30, alerts.length * 3)));

  const topApps = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of devices) {
      for (const sw of d.latestInventory?.installedSoftware ?? []) {
        counts.set(sw.name, (counts.get(sw.name) ?? 0) + 1);
      }
    }
    const colors = ["#2563eb", "#0ea5e9", "#14b8a6", "#8b5cf6", "#f97316", "#22c55e"];
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, count], idx) => ({ name, count, color: colors[idx % colors.length] }));
  }, [devices]);

  const severityCounts = useMemo(() => {
    const critical = alerts.filter((a) => a.severity === "Critical").length;
    const warning = alerts.filter((a) => a.severity === "Warning").length;
    const info = alerts.filter((a) => a.severity === "Info").length;
    return [
      { label: "Yüksek / Kritik", value: critical, color: "#ea580c" },
      { label: "Uyarı", value: warning, color: "#f59e0b" },
      ...(info > 0 ? [{ label: "Bilgi", value: info, color: "#3b82f6" }] : [])
    ];
  }, [alerts]);

  const alertByType = useMemo(() => {
    const count = (key: string) => alerts.filter((a) => a.ruleName.toLowerCase().includes(key)).length;
    return [
      { label: "Bellek", value: count("bellek") || count("ram") },
      { label: "İşlemci", value: count("cpu") || count("işlemci") },
      { label: "Disk", value: count("disk") },
      { label: "Ağ", value: count("ip") || count("ağ") },
      { label: "Güvenlik", value: count("güvenlik") || count("antivirus") }
    ];
  }, [alerts]);

  const antivirusSegments = useMemo(() => {
    const map = new Map<string, number>();
    for (const d of devices) {
      const av = d.antivirusStatus || "Tespit Edilemedi";
      map.set(av, (map.get(av) ?? 0) + 1);
    }
    const palette = ["#ef4444", "#22c55e", "#3b82f6", "#f59e0b"];
    return [...map.entries()].map(([label, value], i) => ({ label, value, color: palette[i % palette.length] }));
  }, [devices]);

  if (!authChecked) {
    return (
      <div style={{ minHeight: "100vh", background: "#121214", display: "flex", alignItems: "center", justifyContent: "center", color: "#a1a1aa" }}>
        Oturum kontrol ediliyor...
      </div>
    );
  }

  if (!user) {
    return <LoginView apiBase={API_BASE} onLoginSuccess={(u) => setUser(u)} />;
  }

  const isSuperAdmin = user.role === "SuperAdmin";
  const authTokenParam = getStoredToken() ? `authToken=${encodeURIComponent(getStoredToken()!)}` : "";

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "#121214" }}>
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        onLogout={handleLogout}
        onOpenFeedback={() => setShowFeedbackModal(true)}
        lang={lang}
      />

      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
        {/* Top Navbar */}
        <header
          style={{
            height: 56,
            background: "#161618",
            borderBottom: "1px solid #26262a",
            padding: "0 22px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            position: "sticky",
            top: 0,
            zIndex: 20,
            gap: 12
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Ara... (Ctrl+K)"
              className="input-dark"
              style={{ width: 260, padding: "6px 12px" }}
            />

            {isSuperAdmin ? (
              <select
                value={companyFilter}
                onChange={(e) => setCompanyFilter(e.target.value)}
                className="input-dark"
                style={{ padding: "6px 10px", borderColor: "#ea580c" }}
              >
                <option value="">🏢 Tüm Firmalar ({orgs.length})</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.customerToken}>
                    {o.name}
                  </option>
                ))}
              </select>
            ) : (
              <span style={{ fontSize: 12, padding: "5px 10px", borderRadius: 7, background: "#27272c", color: "#f97316", fontWeight: 600 }}>
                🏢 {user.orgName || "Firmanız"}
              </span>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              onClick={() => {
                const next: AppLang = lang === "tr" ? "en" : "tr";
                setLang(next);
                setStoredLang(next);
              }}
              className="btn-dark"
              title="Dil / Language"
              style={{ padding: "6px 9px", fontSize: 11, fontWeight: 700 }}
            >
              {lang.toUpperCase()}
            </button>
            <button onClick={() => setShowDownloadModal(true)} className="btn-accent">
              ⬇ {trLabel("Ajan İndir", lang)}
            </button>
            <a
              href={`${API_BASE}/api/reports/devices.csv?${authTokenParam}${companyFilter ? `&customerToken=${encodeURIComponent(companyFilter)}` : ""}`}
              className="btn-dark"
              style={{ textDecoration: "none", borderColor: "#2563eb", color: "#60a5fa" }}
            >
              ⬇ CSV
            </a>
            <button onClick={() => setActiveView("alarms")} className="btn-dark" style={{ position: "relative", padding: "6px 10px" }}>
              🔔
              {alerts.length > 0 && (
                <span style={{ position: "absolute", top: -4, right: -4, background: "#ef4444", color: "#fff", borderRadius: 999, fontSize: 10, padding: "1px 5px", fontWeight: 700 }}>
                  {alerts.length}
                </span>
              )}
            </button>
            <div
              onClick={() => setShow2FAModal(true)}
              title="Profil & 2FA Güvenlik Ayarları"
              style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", padding: "3px 6px", borderRadius: 8 }}
            >
              <div style={{ width: 30, height: 30, borderRadius: "50%", background: isSuperAdmin ? "#ea580c" : "#2563eb", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700 }}>
                {isSuperAdmin ? "SA" : "FY"}
              </div>
              <div style={{ fontSize: 12, lineHeight: 1.2 }}>
                <div style={{ color: "#fafafa", fontWeight: 600 }}>
                  {user.fullName} {user.twoFactorEnabled ? "🔐" : ""}
                </div>
                <div style={{ color: "#71717a", fontSize: 10.5 }}>{isSuperAdmin ? "Süper Admin" : "Firma Yöneticisi"}</div>
              </div>
            </div>
          </div>
        </header>

        <main style={{ padding: "18px 24px 40px", flex: 1 }}>
          {planStatus?.overLimit && (
            <div style={{ background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.4)", borderRadius: 10, padding: "10px 16px", marginBottom: 14, display: "flex", alignItems: "center", justifyContent: "space-between", color: "#fca5a5", fontSize: 13 }}>
              <span>
                ⚠ Lisans limiti aşıldı: <strong>{planStatus.usedSeats} / {planStatus.maxSeats}</strong> cihaz ({planStatus.planTier}).
              </span>
              <button onClick={() => setActiveView("purchase")} className="btn-accent" style={{ padding: "5px 10px", fontSize: 12 }}>
                Koltuk Ekle
              </button>
            </div>
          )}
          {showBanner && (
            <div style={{ background: "linear-gradient(90deg, #d97706, #ea580c)", borderRadius: 10, padding: "11px 16px", marginBottom: 18, display: "flex", alignItems: "center", justifyContent: "space-between", color: "#fff", fontSize: 13 }}>
              <span>
                🎁 <strong>IT Platform Desk artık Windows, macOS ve Linux&apos;ta!</strong> Panelden tek tıkla uzaktan bağlanabilir ve dosya transferi yapabilirsiniz.
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <button onClick={() => setActiveView("desk")} style={{ background: "transparent", border: "none", color: "#fff", fontWeight: 600, cursor: "pointer" }}>
                  Detaylar →
                </button>
                <button onClick={() => setShowBanner(false)} style={{ background: "transparent", border: "none", color: "#fff", cursor: "pointer", fontSize: 16 }}>
                  ×
                </button>
              </div>
            </div>
          )}

          {toast && (
            <div style={{ background: "#1e293b", border: "1px solid #3b82f6", color: "#bfdbfe", borderRadius: 8, padding: "10px 14px", marginBottom: 16, fontSize: 13, display: "flex", justifyContent: "space-between" }}>
              <span>{toast}</span>
              <button onClick={() => setToast("")} style={{ background: "none", border: "none", color: "#93c5fd", cursor: "pointer" }}>×</button>
            </div>
          )}

          {activeView === "dashboard" && (
            <>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Kontrol Paneli</div>
                  <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>Kontrol Paneli</h1>
                  <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>Son güncelleme: {lastUpdated}</div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={loadAll} className="btn-dark">↻ Yenile</button>
                  <button onClick={() => setActiveView("agents")} className="btn-accent">Ajanları Gör</button>
                </div>
              </div>

              <div style={{ background: "linear-gradient(90deg, #131c2e, #152238)", border: "1px solid #1e3a5f", borderRadius: 10, padding: "14px 18px", marginBottom: 16 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 10 }}>
                  <span style={{ color: "#60a5fa", fontWeight: 600, fontSize: 13 }}>
                    〰 Sistem Sağlığı: {devices.length === 0 ? "Ajan Bekleniyor" : healthScore >= 70 ? "İyi" : healthScore >= 40 ? "Orta" : "Kritik"}
                  </span>
                  <div style={{ width: 140, height: 6, background: "#1e293b", borderRadius: 999, overflow: "hidden" }}>
                    <div style={{ width: `${healthScore}%`, height: "100%", background: "#3b82f6" }} />
                  </div>
                  <span style={{ fontSize: 12, color: "#cbd5e1", fontWeight: 600 }}>{healthScore}%</span>
                </div>
                <div style={{ display: "flex", gap: 24, fontSize: 12, color: "#a1a1aa", flexWrap: "wrap" }}>
                  <span>📡 Çevrimiçi <strong style={{ color: "#f59e0b" }}>{onlineDevices.length}/{devices.length}</strong></span>
                  <span>🔔 Alarmlar <strong style={{ color: "#f59e0b" }}>{alerts.length} Çözülmemiş</strong></span>
                  <span>🛡 Kayıtlı <strong style={{ color: "#22c55e" }}>{devices.length}/{totalSeats > 0 ? totalSeats : devices.length}</strong></span>
                </div>
              </div>

              <section style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 14, marginBottom: 16 }}>
                <KpiCard title="Toplam Ajan" value={`${devices.length}`} sub={`${devices.length - onlineDevices.length} inaktif ajan`} icon="🖥" iconBg="#172554" iconColor="#60a5fa" onClick={() => setActiveView("agents")} />
                <KpiCard title="Çevrimiçi" value={`${onlineDevices.length}`} sub={`${onlineDevices.length}/${devices.length} ajan`} icon="📡" iconBg="#14532d" iconColor="#4ade80" onClick={() => setActiveView("agents")} />
                <KpiCard title="Aktif Uyarılar" value={`${alerts.length}`} sub="Anlık alarm motoru" icon="🔔" iconBg="#450a0a" iconColor="#f87171" onClick={() => setActiveView("alarms")} />
                <KpiCard title="Açık Talepler" value={`${openTickets}`} sub="Çözülmemiş destek talepleri" icon="🎫" iconBg="#422006" iconColor="#facc15" onClick={() => setActiveView("tickets")} />

                <KpiCard title="Ort. CPU" value={`${avgCpu}%`} sub="Çevrimiçi ajanlarda ortalama CPU" icon="⚙" iconBg="#172554" iconColor="#60a5fa" progress={avgCpu} progressColor="#3b82f6" onClick={() => setActiveView("performance")} />
                <KpiCard title="Ort. Bellek" value={`${avgRam}%`} sub="Çevrimiçi ajanlarda ortalama bellek" icon="▤" iconBg="#3b0764" iconColor="#c084fc" progress={avgRam} progressColor="#f59e0b" onClick={() => setActiveView("performance")} />
                <KpiCard title="Ort. Disk" value={`${avgDisk}%`} sub="Çevrimiçi ajanlarda ortalama disk" icon="⛁" iconBg="#431407" iconColor="#fb923c" progress={avgDisk} progressColor="#22c55e" onClick={() => setActiveView("performance")} />
                <KpiCard title="Aktif Ajan Oranı" value={devices.length > 0 ? `${Math.round((onlineDevices.length / devices.length) * 100)}%` : "0%"} sub="Çevrimiçi bağlı ajan oranı" icon="🛡" iconBg="#14532d" iconColor="#4ade80" progress={devices.length > 0 ? Math.round((onlineDevices.length / devices.length) * 100) : 0} progressColor="#22c55e" onClick={() => setActiveView("agents")} />
              </section>

              <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
                <div className="card" style={{ padding: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>Önem Derecesine Göre Uyarılar</h3>
                    <span style={{ fontSize: 12, color: "#71717a" }}>{alerts.length} uyarı</span>
                  </div>
                  <DonutChart segments={severityCounts} emptyLabel="Aktif uyarı yok" />
                </div>

                <div className="card" style={{ padding: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>Türüne Göre Uyarılar</h3>
                    <span style={{ fontSize: 12, color: "#71717a" }}>En İyi 5</span>
                  </div>
                  <HorizontalBarList items={alertByType} maxVal={Math.max(1, alerts.length)} barColor="#1d6fd8" />
                </div>
              </section>

              <section className="card" style={{ padding: 18, marginBottom: 16 }}>
                <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Ajan Aktivitesi (Canlı Kayıt)</h3>
                <AgentActivityChart history={activityHistory} />
              </section>

              <section style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 16 }}>
                <div className="card" style={{ padding: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>Son Uyarılar</h3>
                    <button onClick={() => setActiveView("alarms")} style={{ background: "none", border: "none", color: "#3b82f6", fontSize: 12, cursor: "pointer" }}>Tümünü Gör</button>
                  </div>
                  {alerts.length === 0 ? (
                    <div style={{ color: "#71717a", fontSize: 13, padding: "20px 0" }}>Henüz uyarı oluşmadı.</div>
                  ) : (
                    alerts.slice(0, 6).map((a) => (
                      <div key={a.id} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                        <div>
                          <strong>{a.hostname}</strong> — <span style={{ color: "#a1a1aa" }}>{a.message}</span>
                        </div>
                        <span style={{ fontSize: 11, color: "#71717a" }}>{new Date(a.createdAtUtc).toLocaleTimeString("tr-TR")}</span>
                      </div>
                    ))
                  )}
                </div>

                <div className="card" style={{ padding: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 15 }}>En Çok Kullanılan Uygulamalar</h3>
                    <button onClick={() => setActiveView("agents")} style={{ background: "none", border: "none", color: "#3b82f6", fontSize: 12, cursor: "pointer" }}>Tümünü Gör</button>
                  </div>
                  {topApps.length === 0 ? (
                    <div style={{ color: "#71717a", fontSize: 13, padding: "20px 0" }}>Cihaz bağlandığında yüklü yazılımlar burada görünür.</div>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                      {topApps.map((app) => (
                        <div key={app.name}>
                          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, marginBottom: 4 }}>
                            <span>{app.name}</span>
                            <strong style={{ color: "#a1a1aa" }}>{app.count}</strong>
                          </div>
                          <div style={{ height: 5, background: "#141417", borderRadius: 999 }}>
                            <div style={{ width: `${Math.min(100, (app.count / Math.max(1, devices.length)) * 100)}%`, height: "100%", background: app.color, borderRadius: 999 }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>

              <section style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 14, marginBottom: 16 }}>
                <div className="card" style={{ padding: 18 }}>
                  <h3 style={{ margin: "0 0 14px", fontSize: 14 }}>CPU&apos;ya Göre En Yüksek Ajanlar</h3>
                  <HorizontalBarList items={[...devices].sort((a, b) => b.cpuUsagePercent - a.cpuUsagePercent).slice(0, 5).map((d) => ({ label: d.hostname, value: d.cpuUsagePercent }))} maxVal={100} barColor="#16a34a" showPercentAxis />
                </div>
                <div className="card" style={{ padding: 18 }}>
                  <h3 style={{ margin: "0 0 14px", fontSize: 14 }}>Belleğe Göre En Yüksek Ajanlar</h3>
                  <HorizontalBarList items={[...devices].sort((a, b) => b.ramUsagePercent - a.ramUsagePercent).slice(0, 5).map((d) => ({ label: d.hostname, value: d.ramUsagePercent }))} maxVal={100} barColor="#f59e0b" showPercentAxis />
                </div>
                <div className="card" style={{ padding: 18 }}>
                  <h3 style={{ margin: "0 0 14px", fontSize: 14 }}>Diske Göre En Yüksek Ajanlar</h3>
                  <HorizontalBarList items={[...devices].sort((a, b) => b.diskUsagePercent - a.diskUsagePercent).slice(0, 5).map((d) => ({ label: d.hostname, value: d.diskUsagePercent }))} maxVal={100} barColor="#16a34a" showPercentAxis />
                </div>
              </section>

              <section style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 14 }}>
                <div className="card" style={{ padding: 18 }}>
                  <h3 style={{ margin: "0 0 14px", fontSize: 14 }}>Departman Dağılımı</h3>
                  <DonutChart segments={assets.length > 0 ? [{ label: "Kayıtlı Varlık", value: assets.length, color: "#3b82f6" }] : []} emptyLabel="Departman verisi yok" />
                </div>
                <div className="card" style={{ padding: 18 }}>
                  <h3 style={{ margin: "0 0 14px", fontSize: 14 }}>Lisans Durumu ({orgs.length} kuruluş • {totalSeats} koltuk)</h3>
                  <DonutChart segments={devices.length > 0 ? [{ label: "Aktif Ajan", value: devices.length, color: "#16a34a" }] : []} emptyLabel="Aktif ajan yok" />
                </div>
                <div className="card" style={{ padding: 18 }}>
                  <h3 style={{ margin: "0 0 14px", fontSize: 14 }}>Antivirus Dağılımı</h3>
                  <DonutChart segments={antivirusSegments} emptyLabel="Antivirus verisi bekleniyor" />
                </div>
              </section>
            </>
          )}

          {activeView === "agents" && (
            <AgentsListView
              devices={devices}
              searchText={searchText}
              onSelectAgent={openAgentDetail}
              onRemoteConnect={triggerRemoteConnect}
              onRefreshInventory={triggerInventoryRefresh}
              onOpenInstaller={() => setShowDownloadModal(true)}
            />
          )}

          {activeView === "agent-detail" && selectedDevice && (
            <AgentDetailView
              apiBase={API_BASE}
              device={selectedDevice}
              alerts={alerts}
              isSuperAdmin={isSuperAdmin}
              orgs={orgs}
              onBack={() => setActiveView("agents")}
              onRemoteConnect={triggerRemoteConnect}
              onRefreshInventory={triggerInventoryRefresh}
              onReload={loadAll}
            />
          )}

          {activeView === "performance" && (
            <PerformanceView
              apiBase={API_BASE}
              devices={devices}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              onSelectAgent={openAgentDetail}
            />
          )}

          {(activeView === "tickets" || activeView === "tickets-create" || activeView === "tickets-history" || activeView === "ticket-contacts") && (
            <TicketsModuleView
              apiBase={API_BASE}
              mode={
                activeView === "tickets-create"
                  ? "create"
                  : activeView === "tickets-history"
                    ? "history"
                    : activeView === "ticket-contacts"
                      ? "contacts"
                      : "list"
              }
              tickets={tickets}
              devices={devices}
              currentUserEmail={user.email}
              onNavigate={(next) =>
                setActiveView(
                  next === "create"
                    ? "tickets-create"
                    : next === "history"
                      ? "tickets-history"
                      : next === "contacts"
                        ? "ticket-contacts"
                        : "tickets"
                )
              }
              onReload={loadAll}
            />
          )}

          {(activeView === "alarms" || activeView === "alarms-list" || activeView === "alarms-create" || activeView === "alarm-rules") && (
            <AlarmsModuleView
              apiBase={API_BASE}
              mode={
                activeView === "alarms"
                  ? "dashboard"
                  : activeView === "alarms-create"
                    ? "create"
                    : activeView === "alarm-rules"
                      ? "rules"
                      : "list"
              }
              alerts={alerts}
              rules={alertRules}
              devices={devices}
              orgs={orgs}
              onNavigate={(next) =>
                setActiveView(
                  next === "dashboard"
                    ? "alarms"
                    : next === "create"
                      ? "alarms-create"
                      : next === "rules"
                        ? "alarm-rules"
                        : "alarms-list"
                )
              }
              onSelectAgent={openAgentDetail}
              onReload={loadAll}
            />
          )}

          {activeView === "notifications" && (
            <NotificationsView alerts={alerts} securityEvents={securityEvents} onReload={loadAll} />
          )}

          {(activeView === "security" || activeView === "compliance" || activeView === "cvss" || activeView === "cvss-preferences" || activeView === "ransomware") && (
            <SecurityModuleView
              apiBase={API_BASE}
              mode={
                activeView === "ransomware"
                  ? "ransomware"
                  : activeView === "compliance"
                    ? "compliance"
                    : activeView === "cvss"
                      ? "cvss"
                      : activeView === "cvss-preferences"
                        ? "cvss-preferences"
                        : "dashboard"
              }
              devices={devices}
              alerts={alerts}
              securityEvents={securityEvents}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              onSelectAgent={openAgentDetail}
              onReload={loadAll}
            />
          )}

          {(activeView === "inventory" || activeView === "licenses" || activeView === "warranties" || activeView === "vault") && (
            <AssetsModuleView
              apiBase={API_BASE}
              mode={activeView}
              devices={devices}
              assets={assets}
              deletedAssets={deletedAssets}
              licenses={licenses}
              warranties={warranties}
              vaultItems={vaultItems}
              onSelectAgent={openAgentDetail}
              onReload={loadAll}
            />
          )}

          {activeView === "users" && (
            <UsersManagementView
              apiBase={API_BASE}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              defaultCustomerToken={user.customerToken ?? undefined}
              orgs={orgs}
            />
          )}

          {(activeView === "departments" || activeView === "role-management" || activeView === "trash") && (
            <OrganizationModuleView
              apiBase={API_BASE}
              mode={activeView}
              devices={devices}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              onNavigate={setActiveView}
              onReload={loadAll}
            />
          )}

          {(activeView === "reports" || activeView === "my-license" || activeView === "purchase") && (
            <ReportsAndBillingView
              apiBase={API_BASE}
              mode={activeView}
              devices={devices}
              licenses={licenses}
              warranties={warranties}
              securityEvents={securityEvents}
              alerts={alerts}
              sessions={sessions}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              onNavigate={setActiveView}
              onReload={loadAll}
            />
          )}

          {activeView === "agent-installer" && (
            <AgentInstallerView
              apiBase={API_BASE}
              isSuperAdmin={isSuperAdmin}
              defaultCustomerToken={user.customerToken ?? undefined}
              orgs={orgs}
              onOpenUploadModal={() => setShowDownloadModal(true)}
            />
          )}

          {activeView === "agent-settings" && (
            <AgentSettingsView
              apiBase={API_BASE}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              orgs={orgs}
              onNavigateDesk={() => setActiveView("desk")}
            />
          )}

          {activeView === "agents-map" && (
            <AgentsMapView
              devices={devices}
              onSelectAgent={openAgentDetail}
              onRemoteConnect={triggerRemoteConnect}
              onOpenSettings={() => setActiveView("agent-settings")}
            />
          )}

          {activeView === "employee-activity" && (
            <EmployeeActivityView
              apiBase={API_BASE}
              devices={devices}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              onSelectAgent={openAgentDetail}
              onOpenSettings={() => setActiveView("agent-settings")}
            />
          )}

          {(activeView === "desk" || activeView === "desk-recordings") && (
            <DeskDevicesView
              apiBase={API_BASE}
              initialTab={activeView === "desk-recordings" ? "recordings" : "devices"}
              devices={devices}
              sessions={sessions}
              onSelectAgent={openAgentDetail}
              onRemoteConnect={triggerRemoteConnect}
              onReload={loadAll}
            />
          )}

          {(activeView === "network-devices" || activeView === "network-credentials" || activeView === "network-profiles" || activeView === "network-blocking") && (
            <NetworkModuleView
              apiBase={API_BASE}
              mode={
                activeView === "network-credentials"
                  ? "credentials"
                  : activeView === "network-profiles"
                    ? "profiles"
                    : activeView === "network-blocking"
                      ? "blocking"
                      : "devices"
              }
              devices={devices}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              onReload={loadAll}
            />
          )}

          {(activeView === "packages" || activeView === "package-deployments" || activeView === "maintenance-windows" || activeView === "smart-groups" || activeView === "package-bundles" || activeView === "deployment-report") && (
            <SoftwareDeploymentView
              apiBase={API_BASE}
              mode={
                activeView === "package-deployments"
                  ? "deployments"
                  : activeView === "maintenance-windows"
                    ? "maintenance"
                    : activeView === "smart-groups"
                      ? "smart-groups"
                      : activeView === "package-bundles"
                        ? "bundles"
                        : activeView === "deployment-report"
                          ? "report"
                          : "packages"
              }
              devices={devices}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
            />
          )}

          {(activeView === "audit-logs" || activeView === "sessions" || activeView === "updates" || activeView === "update-operations") && (
            <SystemManagementView
              apiBase={API_BASE}
              mode={activeView}
              isSuperAdmin={isSuperAdmin}
              companyFilter={companyFilter}
              orgName={user.orgName || "Medicom Bilişim"}
              onSelectAgent={(id) => {
                const found = devices.find((x) => x.deviceId === id);
                if (found) openAgentDetail(found);
              }}
              onNavigate={setActiveView}
            />
          )}

          {(activeView === "help-center" || activeView === "release-notes" || activeView === "tools") && (
            <HelpAndToolsView
              apiBase={API_BASE}
              mode={activeView}
              onNavigate={setActiveView}
            />
          )}
        </main>
      </div>

      {showDownloadModal && (
        <DownloadAgentModal
          apiBase={API_BASE}
          isSuperAdmin={isSuperAdmin}
          defaultCustomerToken={user.customerToken ?? undefined}
          orgs={orgs}
          onClose={() => setShowDownloadModal(false)}
        />
      )}

      {show2FAModal && (
        <Security2FAModal
          apiBase={API_BASE}
          user={user}
          onUserUpdated={setUser}
          onClose={() => setShow2FAModal(false)}
        />
      )}

      {showFeedbackModal && (
        <FeedbackModal
          apiBase={API_BASE}
          isSuperAdmin={isSuperAdmin}
          onClose={() => setShowFeedbackModal(false)}
        />
      )}
    </div>
  );
}

function KpiCard({
  title,
  value,
  sub,
  icon,
  iconBg,
  iconColor,
  progress,
  progressColor,
  onClick
}: {
  title: string;
  value: string;
  sub: string;
  icon: string;
  iconBg: string;
  iconColor: string;
  progress?: number;
  progressColor?: string;
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      className="card"
      style={{ padding: "14px 16px", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10, cursor: onClick ? "pointer" : "default" }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 4 }}>{title}</div>
          <div style={{ fontSize: 24, fontWeight: 700, color: "#fafafa", lineHeight: 1.1 }}>{value}</div>
          <div style={{ fontSize: 11, color: "#71717a", marginTop: 6 }}>{sub}</div>
        </div>
        <div style={{ width: 34, height: 34, borderRadius: 8, background: iconBg, color: iconColor, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>
          {icon}
        </div>
      </div>

      {typeof progress === "number" && (
        <div style={{ height: 4, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
          <div style={{ width: `${Math.min(100, Math.max(0, progress))}%`, height: "100%", background: progressColor || "#3b82f6" }} />
        </div>
      )}
    </div>
  );
}
