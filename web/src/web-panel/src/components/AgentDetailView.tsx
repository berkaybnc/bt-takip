"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import {
  AdvancedMonitoringSnapshot,
  AlertEvent,
  ComplianceReport,
  DeviceSummary,
  DeviceTelemetryPoint,
  Organization
} from "../types/api";

type AgentTab = "overview" | "system" | "performance" | "network" | "software" | "security" | "assets";

const TABS: { id: AgentTab; label: string; icon: string }[] = [
  { id: "overview", label: "Genel Bakış", icon: "⊞" },
  { id: "system", label: "Sistem & Donanım", icon: "⚙" },
  { id: "performance", label: "Performans & Süreçler", icon: "〰" },
  { id: "network", label: "Ağ & Portlar", icon: "🌐" },
  { id: "software", label: "Yazılımlar", icon: "📦" },
  { id: "security", label: "Güvenlik & CVE", icon: "🛡" },
  { id: "assets", label: "Güncelleme & Varlık", icon: "↻" }
];

function formatUptime(seconds: number): string {
  if (!seconds || seconds <= 0) return "-";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}g ${h}s ${m}dk` : `${h}s ${m}dk`;
}

export function AgentDetailView({
  apiBase,
  device,
  alerts,
  isSuperAdmin,
  orgs,
  onBack,
  onRemoteConnect,
  onRefreshInventory,
  onReload
}: {
  apiBase: string;
  device: DeviceSummary;
  alerts: AlertEvent[];
  isSuperAdmin?: boolean;
  orgs?: Organization[];
  onBack: () => void;
  onRemoteConnect: (remoteId: string, hostname: string, password?: string | null) => void;
  onRefreshInventory: (deviceId: string) => void;
  onReload?: () => void;
}) {
  const [tab, setTab] = useState<AgentTab>("overview");
  const [assignedLicenses, setAssignedLicenses] = useState<{ id: string; softwareName: string; licenseKey: string; vendor?: string; expiresAtUtc?: string; assignedDeviceIds?: string[] }[]>([]);
  const [speedTests, setSpeedTests] = useState<{ id: string; downloadMbps: number; uploadMbps: number; pingMs: number; source: string; testedAtUtc: string }[]>([]);
  const [speedTesting, setSpeedTesting] = useState<null | "agent" | "browser">(null);
  const [speedStatus, setSpeedStatus] = useState("");

  useEffect(() => {
    let active = true;
    const qs = device.customerToken ? `?customerToken=${encodeURIComponent(device.customerToken)}` : "";
    authFetch(`${apiBase}/api/licenses${qs}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((rows) => {
        if (!active || !Array.isArray(rows)) return;
        setAssignedLicenses(
          rows.filter((l: { assignedDeviceIds?: string[] }) =>
            Array.isArray(l.assignedDeviceIds) && l.assignedDeviceIds.includes(device.deviceId)
          )
        );
      })
      .catch(() => {});
    return () => { active = false; };
  }, [apiBase, device.deviceId, device.customerToken]);

  const officeLicenseDisplay = useMemo(() => {
    const manualOffice = assignedLicenses.find((l) =>
      /office|microsoft\s*365|m365|word|excel/i.test(l.softwareName || "")
    );
    const autoOffice =
      device.latestInventory?.officeLicenseInfo && device.latestInventory.officeLicenseInfo !== "-"
        ? device.latestInventory.officeLicenseInfo
        : "";
    if (manualOffice) {
      const keyPart = manualOffice.licenseKey && manualOffice.licenseKey !== "-" ? ` | Key: ${manualOffice.licenseKey}` : "";
      const manualText = `${manualOffice.softwareName}${keyPart} (Manuel)`;
      return autoOffice ? `${manualText} • ${autoOffice}` : manualText;
    }
    return autoOffice || "-";
  }, [assignedLicenses, device.latestInventory?.officeLicenseInfo]);

  const otherAssignedLicensesDisplay = useMemo(() => {
    const others = assignedLicenses.filter((l) => !/office|microsoft\s*365|m365|word|excel/i.test(l.softwareName || ""));
    if (others.length === 0) return "";
    return others
      .map((l) => (l.licenseKey && l.licenseKey !== "-" ? `${l.softwareName} (${l.licenseKey})` : l.softwareName))
      .join(", ");
  }, [assignedLicenses]);

  const loadSpeedTests = async () => {
    const r = await authFetch(`${apiBase}/api/devices/${device.deviceId}/speedtest`);
    if (r.ok) setSpeedTests(await r.json());
  };

  useEffect(() => {
    if (tab === "network") loadSpeedTests();
  }, [tab, device.deviceId]);

  const [rdBusy, setRdBusy] = useState(false);
  const [rdNotice, setRdNotice] = useState("");
  const [rdShowPwd, setRdShowPwd] = useState(false);

  const setupRustDesk = async () => {
    setRdBusy(true);
    setRdNotice("Ajan üzerinden RustDesk kurulumu ve katılımsız şifre yapılandırması başlatıldı...");
    try {
      const r = await authFetch(`${apiBase}/api/devices/${encodeURIComponent(device.deviceId)}/rustdesk/setup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({})
      });
      if (!r.ok) {
        const err = await r.json().catch(() => ({}));
        setRdNotice(err.error || "RustDesk kurulumu başlatılamadı.");
      } else {
        setRdNotice("Komut ajana iletildi. Kurulum ve şifre tanımlaması arka planda sürüyor (15–45 sn)...");
        setTimeout(() => onReload?.(), 5000);
        setTimeout(() => onReload?.(), 15000);
        setTimeout(() => onReload?.(), 30000);
      }
    } finally {
      setRdBusy(false);
    }
  };

  const runAgentSpeedTest = async () => {
    setSpeedTesting("agent");
    setSpeedStatus("Ajan üzerinden hız testi başlatılıyor...");
    try {
      const r = await authFetch(`${apiBase}/api/devices/${device.deviceId}/speedtest`, { method: "POST" });
      if (!r.ok) {
        const d = await r.json().catch(() => null);
        setSpeedStatus(d?.error || "Hız testi başlatılamadı.");
        setSpeedTesting(null);
        return;
      }
      setSpeedStatus("Ajan ölçümü yapıyor (yaklaşık 5–10 sn)...");
      const prevId = speedTests[0]?.id;
      for (let i = 0; i < 10; i++) {
        await new Promise((res) => setTimeout(res, 2000));
        const res = await authFetch(`${apiBase}/api/devices/${device.deviceId}/speedtest`);
        if (res.ok) {
          const list = await res.json();
          setSpeedTests(list);
          if (list[0]?.id && list[0].id !== prevId) {
            setSpeedStatus("Ajan hız testi tamamlandı!");
            setSpeedTesting(null);
            return;
          }
        }
      }
      setSpeedStatus("Ajan v1.2.0 değilse yanıt dönmeyebilir; 'Tarayıcıdan Ölç' ile anlık test yapabilirsiniz.");
    } finally {
      setSpeedTesting(null);
    }
  };

  const runBrowserSpeedTest = async () => {
    setSpeedTesting("browser");
    setSpeedStatus("Ping, indirme ve yükleme ölçülüyor...");
    try {
      const t0 = performance.now();
      await fetch(`${apiBase}/api/speedtest/ping`, { cache: "no-store" });
      const pingMs = Math.round((performance.now() - t0) * 10) / 10;

      const d0 = performance.now();
      const dlRes = await fetch(`${apiBase}/api/speedtest/download?mb=4`, { cache: "no-store" });
      const dlBuf = await dlRes.arrayBuffer();
      const dlSec = Math.max(0.05, (performance.now() - d0) / 1000);
      const downloadMbps = Math.round(((dlBuf.byteLength * 8) / (dlSec * 1_000_000)) * 100) / 100;

      const upPayload = new Uint8Array(2 * 1024 * 1024);
      const u0 = performance.now();
      await fetch(`${apiBase}/api/speedtest/upload`, { method: "POST", body: upPayload });
      const upSec = Math.max(0.05, (performance.now() - u0) / 1000);
      const uploadMbps = Math.round(((upPayload.byteLength * 8) / (upSec * 1_000_000)) * 100) / 100;

      await authFetch(`${apiBase}/api/devices/${device.deviceId}/speedtest/record`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ downloadMbps, uploadMbps, pingMs, source: "Tarayıcı" })
      });
      await loadSpeedTests();
      setSpeedStatus(`Ölçüm tamamlandı: ↓ ${downloadMbps} Mbps · ↑ ${uploadMbps} Mbps · ${pingMs} ms`);
    } catch {
      setSpeedStatus("Hız testi sırasında bağlantı hatası oluştu.");
    } finally {
      setSpeedTesting(null);
    }
  };
  const [monitoring, setMonitoring] = useState<AdvancedMonitoringSnapshot | null>(null);
  const [compliance, setCompliance] = useState<ComplianceReport | null>(null);
  const [history, setHistory] = useState<DeviceTelemetryPoint[]>([]);
  const [swQuery, setSwQuery] = useState("");
  const [procQuery, setProcQuery] = useState("");

  // Editable device metadata (Tag, Department, Notes, Zimmet/Kurumsal alanlar)
  const [tag, setTag] = useState(device.tag ?? "");
  const [department, setDepartment] = useState(device.department ?? "");
  const [notes, setNotes] = useState(device.notes ?? "");
  const [assignedUser, setAssignedUser] = useState(device.assignedUser ?? "");
  const [previousUser, setPreviousUser] = useState(device.previousUser ?? "");
  const [userEmail, setUserEmail] = useState(device.userEmail ?? "");
  const [accountType, setAccountType] = useState(device.accountType ?? "");
  const [physicalLocation, setPhysicalLocation] = useState(device.physicalLocation ?? "");
  const [microsoftAccount, setMicrosoftAccount] = useState(device.microsoftAccount ?? "");
  const [microsoftPassword, setMicrosoftPassword] = useState(device.microsoftPassword ?? "");
  const [metaSaved, setMetaSaved] = useState("");
  const [assignedToken, setAssignedToken] = useState(device.customerToken ?? "");
  const [companySaved, setCompanySaved] = useState("");

  useEffect(() => {
    setAssignedToken(device.customerToken ?? "");
    setTag(device.tag ?? "");
    setDepartment(device.department ?? "");
    setNotes(device.notes ?? "");
    setAssignedUser(device.assignedUser ?? "");
    setPreviousUser(device.previousUser ?? "");
    setUserEmail(device.userEmail ?? "");
    setAccountType(device.accountType ?? "");
    setPhysicalLocation(device.physicalLocation ?? "");
    setMicrosoftAccount(device.microsoftAccount ?? "");
    setMicrosoftPassword(device.microsoftPassword ?? "");
  }, [device.deviceId, device.customerToken]);

  const saveCompany = async () => {
    const res = await authFetch(`${apiBase}/api/devices/${device.deviceId}/company`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ customerToken: assignedToken })
    });
    if (res.ok) {
      setCompanySaved("Firma atandı");
      onReload?.();
      setTimeout(() => setCompanySaved(""), 2500);
    }
  };

  // Collapsible accordions under System tab
  const [openAcc, setOpenAcc] = useState<Record<string, boolean>>({
    hardware: true,
    system: true,
    storage: true,
    security: true
  });

  useEffect(() => {
    setTag(device.tag ?? "");
    setDepartment(device.department ?? "");
    setNotes(device.notes ?? "");
  }, [device.deviceId, device.tag, device.department, device.notes]);

  useEffect(() => {
    let active = true;
    const loadDetails = async () => {
      try {
        const [monRes, compRes, histRes] = await Promise.all([
          authFetch(`${apiBase}/api/devices/${device.deviceId}/monitoring`),
          authFetch(`${apiBase}/api/compliance/cve/${device.deviceId}`),
          authFetch(`${apiBase}/api/devices/${device.deviceId}/history`)
        ]);
        if (!active) return;
        if (monRes.ok) setMonitoring(await monRes.json());
        if (compRes.ok) setCompliance(await compRes.json());
        if (histRes.ok) setHistory(await histRes.json());
      } catch {
        // Ignore transient network errors
      }
    };
    loadDetails();
    const timer = setInterval(loadDetails, 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [apiBase, device.deviceId]);

  const saveMeta = async () => {
    const res = await authFetch(`${apiBase}/api/devices/${device.deviceId}/meta`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tag,
        department,
        notes,
        assignedUser,
        previousUser,
        userEmail,
        accountType,
        physicalLocation,
        microsoftAccount,
        microsoftPassword
      })
    });
    if (res.ok) {
      setMetaSaved("Kaydedildi");
      onReload?.();
      setTimeout(() => setMetaSaved(""), 2500);
    }
  };

  const inv = device.latestInventory;
  const sortedNics = useMemo(() => {
    const list = [...(inv?.networkInterfaces ?? [])];
    return list.sort((a, b) => {
      const aUp = a.status.toLowerCase() === "up" && !a.ipAddress.startsWith("169.254.") ? 1 : 0;
      const bUp = b.status.toLowerCase() === "up" && !b.ipAddress.startsWith("169.254.") ? 1 : 0;
      return bUp - aUp;
    });
  }, [inv]);
  const primaryNic =
    sortedNics.find((n) => n.status.toLowerCase() === "up" && !n.ipAddress.startsWith("169.254.")) ??
    sortedNics.find((n) => n.status.toLowerCase() === "up") ??
    sortedNics[0];
  const deviceAlerts = alerts.filter((a) => a.deviceId === device.deviceId || a.hostname === device.hostname);
  const softwareList = useMemo(
    () => (inv?.installedSoftware ?? []).filter((s) => s.name.toLowerCase().includes(swQuery.trim().toLowerCase())),
    [inv, swQuery]
  );
  const processList = useMemo(
    () => (monitoring?.topProcesses ?? []).filter((p) => p.name.toLowerCase().includes(procQuery.trim().toLowerCase())),
    [monitoring, procQuery]
  );

  const calcStats = (vals: number[]) => {
    if (vals.length === 0) return { min: 0, max: 0, avg: 0, curr: 0 };
    return {
      min: Math.min(...vals),
      max: Math.max(...vals),
      avg: vals.reduce((a, b) => a + b, 0) / vals.length,
      curr: vals[vals.length - 1]
    };
  };

  const cpuStats = calcStats(history.map((h) => h.cpuUsagePercent));
  const ramStats = calcStats(history.map((h) => h.ramUsagePercent));
  const diskStats = calcStats(history.map((h) => h.diskUsagePercent));

  return (
    <div>
      {/* Top Breadcrumb + Hero Header Card */}
      <div className="card" style={{ padding: "18px 20px", marginBottom: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 14 }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a", marginBottom: 6 }}>
              Kontrol Paneli / Ajanlar / <span style={{ color: "#e4e4e7" }}>{device.hostname}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>{device.hostname}</h1>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: device.isOnline ? "#14532d" : "#450a0a",
                  color: device.isOnline ? "#4ade80" : "#f87171"
                }}
              >
                {device.isOnline ? "● Çevrimiçi" : "● Çevrimdışı"}
              </span>
              {device.tag && (
                <span style={{ fontSize: 11, padding: "3px 9px", borderRadius: 6, background: "#27272c", color: "#f97316", fontWeight: 600 }}>
                  🏷 {device.tag}
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 18, marginTop: 8, fontSize: 12, color: "#a1a1aa", flexWrap: "wrap" }}>
              <span>💻 {inv?.manufacturer || "-"} {inv?.model || ""}</span>
              <span>🔑 SN: <code style={{ color: "#e4e4e7" }}>{inv?.serialNumber || "-"}</code></span>
              <span>🌐 IP: <code style={{ color: "#60a5fa" }}>{primaryNic?.ipAddress || "-"}</code></span>
              <span>⏱ Çalışma: <strong style={{ color: "#e4e4e7" }}>{formatUptime(device.uptimeSeconds)}</strong></span>
              <span>👤 {device.activeUser}</span>
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button onClick={onBack} className="btn-dark">← Listeye Dön</button>
            <button onClick={() => onRefreshInventory(device.deviceId)} className="btn-dark">↻ Envanteri Yenile</button>
            {device.rustDeskInstalled ? (
              <button onClick={() => onRemoteConnect(device.remoteId, device.hostname, device.rustDeskPassword)} className="btn-accent">
                📡 RustDesk Bağlan ({device.remoteId})
              </button>
            ) : (
              <button
                onClick={setupRustDesk}
                disabled={!device.isOnline || rdBusy}
                className="btn-accent"
                style={{ opacity: !device.isOnline || rdBusy ? 0.5 : 1 }}
              >
                {rdBusy ? "Kuruluyor..." : "⬇ RustDesk Kur & Hazırla"}
              </button>
            )}
          </div>
        </div>

        {/* Live Resource Mini Strip */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12, marginTop: 16, paddingTop: 14, borderTop: "1px solid #26262a" }}>
          <ResourceMeter label="CPU Kullanımı" value={Number.isFinite(device.cpuUsagePercent) ? device.cpuUsagePercent : 0} color="#3b82f6" sub={`${inv?.cpuCores ?? "-"} çekirdek`} />
          <ResourceMeter label="Bellek (RAM)" value={Number.isFinite(device.ramUsagePercent) ? device.ramUsagePercent : 0} color="#f59e0b" sub={inv && Number.isFinite(inv.totalRamMb) && inv.totalRamMb > 0 ? `${(inv.totalRamMb / 1024).toFixed(1)} GB toplam` : "-"} />
          <ResourceMeter label="Disk Doluluğu" value={Number.isFinite(device.diskUsagePercent) ? device.diskUsagePercent : 0} color="#22c55e" sub={`${inv?.disks?.length ?? 0} sabit disk`} />
          <ResourceMeter label="Uyumluluk Skoru" value={Number.isFinite(compliance?.complianceScore) ? compliance!.complianceScore : 0} color="#10b981" sub={`${compliance?.cveFindings?.length ?? 0} CVE bulgusu`} />
        </div>
        {!device.isOnline && (
          <div style={{ marginTop: 12, padding: "8px 12px", borderRadius: 8, background: "#1c1917", border: "1px solid #44403c", fontSize: 12, color: "#d6d3d1" }}>
            💾 Cihaz şu an çevrimdışı — en son kaydedilen donanım, lisans ve yazılım envanteri korunarak görüntüleniyor (Son görülme: <strong>{new Date(device.lastSeenUtc).toLocaleString("tr-TR")}</strong>).
          </div>
        )}
      </div>

      {/* 7 Tabs Navigation */}
      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #2a2a2e", marginBottom: 16, overflowX: "auto" }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              background: tab === t.id ? "#1c1c1f" : "transparent",
              border: "none",
              borderBottom: tab === t.id ? "2px solid #e87a1e" : "2px solid transparent",
              borderRadius: "6px 6px 0 0",
              color: tab === t.id ? "#ffffff" : "#a1a1aa",
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: tab === t.id ? 600 : 400,
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Genel Bakış */}
      {tab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: 14 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="card" style={{ padding: 18 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Cihaz Kimlik &amp; Özet Ayrıntıları</h3>
              <DetailRow label="Bilgisayar Adı" value={device.hostname} />
              <DetailRow label="Aktif Kullanıcı" value={device.activeUser} />
              <DetailRow label="Domain / Çalışma Grubu" value={inv?.domainName || "-"} />
              <DetailRow
                label="İşletim Sistemi"
                value={(() => {
                  const n = (device.osName || "").trim();
                  const v = (inv?.osVersion || "").trim();
                  if (n.toLowerCase() === "windows") {
                    const m = v.match(/10\.0\.(\d{5})/);
                    if (m) {
                      const b = parseInt(m[1], 10);
                      return b >= 22000 ? `Windows 11 (Build ${b})` : `Windows 10 (Build ${b})`;
                    }
                  }
                  if (n.toLowerCase() === "macos" && /darwin\s+(\d+)\.(\d+)/i.test(v)) {
                    const dm = v.match(/darwin\s+(\d+)\.(\d+)(?:\.(\d+))?/i);
                    if (dm) {
                      const darwinMajor = parseInt(dm[1], 10);
                      const darwinVer = `${dm[1]}.${dm[2]}${dm[3] ? `.${dm[3]}` : ""}`;
                      const macMap: Record<number, string> = {
                        25: "macOS 26 (Tahoe)",
                        24: "macOS 15 (Sequoia)",
                        23: "macOS 14 (Sonoma)",
                        22: "macOS 13 (Ventura)",
                        21: "macOS 12 (Monterey)",
                        20: "macOS 11 (Big Sur)"
                      };
                      const friendly = macMap[darwinMajor] ?? `macOS (Darwin ${darwinMajor})`;
                      return `${friendly} — Kernel ${darwinVer}`;
                    }
                  }
                  return v ? `${n} — ${v}` : n || "-";
                })()}
              />
              <DetailRow label="OS Ürün Anahtarı" value={inv?.osProductKey || "-"} mono />
              <DetailRow label="Windows Lisans Durumu" value={inv?.osLicenseStatus || "-"} mono />
              <DetailRow label="Office Lisansı" value={officeLicenseDisplay} mono />
              {otherAssignedLicensesDisplay && (
                <DetailRow label="Atanan Diğer Lisanslar" value={otherAssignedLicensesDisplay} mono />
              )}
              <DetailRow label="Üretici / Model" value={`${inv?.manufacturer || "-"} / ${inv?.model || "-"}`} />
              <DetailRow label="Donanım Seri Numarası" value={inv?.serialNumber || "-"} mono />
              <DetailRow label="Desk Remote ID" value={device.remoteId} mono />
              <DetailRow label="Ajan UUID" value={device.deviceId} mono />
              <DetailRow label="Antivirus / Firewall" value={`${device.antivirusStatus} / ${device.firewallStatus ?? "-"}`} />
              <DetailRow label="Son Görülme" value={new Date(device.lastSeenUtc).toLocaleString("tr-TR")} />
              {isSuperAdmin && orgs && orgs.length > 0 && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid #26262a" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                    <span style={{ fontSize: 12, color: "#a1a1aa" }}>Bağlı Firma (Süper Admin Ataması)</span>
                    {companySaved && <span style={{ fontSize: 12, color: "#4ade80" }}>✓ {companySaved}</span>}
                  </div>
                  <div style={{ display: "flex", gap: 8 }}>
                    <select
                      value={assignedToken}
                      onChange={(e) => setAssignedToken(e.target.value)}
                      className="input-dark"
                      style={{ flex: 1 }}
                    >
                      <option value="">Atanmamış</option>
                      {orgs.map((o) => (
                        <option key={o.id} value={o.customerToken}>
                          {o.name} ({o.customerToken})
                        </option>
                      ))}
                    </select>
                    <button onClick={saveCompany} className="btn-accent">Firmaya Ata</button>
                  </div>
                </div>
              )}
            </div>

            <div className="card" style={{ padding: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>Zimmet, Departman, Mail &amp; Notlar</h3>
                {metaSaved && <span style={{ fontSize: 12, color: "#4ade80" }}>✓ {metaSaved}</span>}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Kullanıcı (Ad Soyad — Manuel)</div>
                  <input value={assignedUser} onChange={(e) => setAssignedUser(e.target.value)} placeholder="Örn. Ahmet Demir" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Eski Kullanıcı</div>
                  <input value={previousUser} onChange={(e) => setPreviousUser(e.target.value)} placeholder="Örn. Mehmet Yılmaz" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Lokasyon (Fiziksel / Şube)</div>
                  <input value={physicalLocation} onChange={(e) => setPhysicalLocation(e.target.value)} placeholder="Örn. Merkez 2. Kat / Fabrika" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Departman</div>
                  <input value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Örn. AR-GE / Satış" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Kullanıcı Maili</div>
                  <input value={userEmail} onChange={(e) => setUserEmail(e.target.value)} placeholder="Örn. ahmet@firma.com" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Mail Hesap Türü (POP / IMAP)</div>
                  <select value={accountType} onChange={(e) => setAccountType(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                    <option value="">Seçiniz...</option>
                    <option value="IMAP">IMAP</option>
                    <option value="POP3">POP3</option>
                    <option value="Exchange / M365">Exchange / Microsoft 365</option>
                    <option value="Webmail">Webmail</option>
                    <option value="Diğer">Diğer</option>
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Microsoft Hesabı (Lisans)</div>
                  <input value={microsoftAccount} onChange={(e) => setMicrosoftAccount(e.target.value)} placeholder="Örn. office1@firma.com" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Microsoft Hesap Şifresi</div>
                  <input value={microsoftPassword} onChange={(e) => setMicrosoftPassword(e.target.value)} placeholder="Hesap şifresi" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Etiket ({tag.length}/30)</div>
                  <input maxLength={30} value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Örn. Muhasebe-PC" className="input-dark" style={{ width: "100%" }} />
                </div>
              </div>
              <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>Notlar</div>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} placeholder="Cihaz hakkında bakım veya zimmet notları..." className="input-dark" style={{ width: "100%", marginBottom: 10 }} />
              <button onClick={saveMeta} className="btn-accent">Kaydet</button>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div className="card" style={{ padding: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 12 }}>
                <h3 style={{ margin: 0, fontSize: 15 }}>📡 RustDesk Uzak Erişim</h3>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: "2px 9px",
                    borderRadius: 999,
                    background: device.rustDeskInstalled ? "rgba(20,83,45,0.6)" : "rgba(120,53,15,0.5)",
                    color: device.rustDeskInstalled ? "#4ade80" : "#fde68a"
                  }}
                >
                  {device.rustDeskInstalled ? "✓ Kurulu & Hazır" : "○ Kurulu Değil"}
                </span>
              </div>
              <DetailRow label="RustDesk ID" value={device.rustDeskInstalled ? device.remoteId : "Henüz kurulmadı"} mono />
              <DetailRow
                label="Katılımsız Şifre"
                value={
                  device.rustDeskPassword
                    ? rdShowPwd
                      ? device.rustDeskPassword
                      : "••••••••••"
                    : "Henüz atanmadı"
                }
                mono
              />
              {(rdNotice || device.rustDeskStatusMessage) && (
                <div style={{ marginTop: 8, padding: "7px 10px", borderRadius: 7, background: "rgba(59,130,246,0.1)", border: "1px solid rgba(59,130,246,0.3)", color: "#93c5fd", fontSize: 11.5 }}>
                  {rdNotice || device.rustDeskStatusMessage}
                </div>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
                {device.rustDeskInstalled && (
                  <button
                    onClick={() => onRemoteConnect(device.remoteId, device.hostname, device.rustDeskPassword)}
                    className="btn-accent"
                  >
                    ⚡ RustDesk Bağlan
                  </button>
                )}
                <button
                  onClick={setupRustDesk}
                  disabled={!device.isOnline || rdBusy}
                  className="btn-dark"
                  style={{ opacity: !device.isOnline || rdBusy ? 0.5 : 1 }}
                >
                  {rdBusy ? "İşleniyor..." : device.rustDeskInstalled ? "🔑 Yeni Şifre Ata" : "⬇ Uzaktan RustDesk Kur"}
                </button>
                {device.rustDeskPassword && (
                  <>
                    <button onClick={() => setRdShowPwd((v) => !v)} className="btn-dark">
                      {rdShowPwd ? "Gizle" : "👁 Göster"}
                    </button>
                    <button
                      onClick={() => {
                        navigator.clipboard?.writeText(device.rustDeskPassword || "");
                        setRdNotice("Katılımsız şifre panoya kopyalandı.");
                      }}
                      className="btn-dark"
                    >
                      📋 Şifreyi Kopyala
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="card" style={{ padding: 18 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Aktif Uyarılar ({deviceAlerts.length})</h3>
              {deviceAlerts.length === 0 ? (
                <div style={{ padding: "18px 0", color: "#4ade80", fontSize: 13 }}>✓ Bu cihazda çözülmemiş uyarı bulunmuyor.</div>
              ) : (
                deviceAlerts.map((a) => (
                  <div key={a.id} style={{ padding: "9px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong style={{ color: a.severity === "Critical" ? "#f87171" : "#facc15" }}>[{a.severity}] {a.ruleName}</strong>
                      <span style={{ fontSize: 11, color: "#71717a" }}>{new Date(a.createdAtUtc).toLocaleTimeString("tr-TR")}</span>
                    </div>
                    <div style={{ color: "#a1a1aa", fontSize: 12, marginTop: 2 }}>{a.message}</div>
                  </div>
                ))
              )}
            </div>

            <div className="card" style={{ padding: 18 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Açık TCP Portları ({device.openPorts?.length ?? 0})</h3>
              {!device.openPorts || device.openPorts.length === 0 ? (
                <div style={{ color: "#71717a", fontSize: 13 }}>Dinleyen port verisi yok.</div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {device.openPorts.map((port) => (
                    <span key={port} style={{ background: "#141417", border: "1px solid #2e2e33", color: "#60a5fa", padding: "4px 9px", borderRadius: 6, fontSize: 12, fontFamily: "monospace" }}>
                      :{port}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Sistem & Donanım (4 Collapsible Accordions) */}
      {tab === "system" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <AccordionCard
            title="Donanım (CPU, Bellek, Ekran Kartı, İşletim Sistemi)"
            isOpen={openAcc.hardware}
            onToggle={() => setOpenAcc((p) => ({ ...p, hardware: !p.hardware }))}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <DetailRow label="İşlemci (CPU)" value={inv?.cpuModel || "-"} />
                <DetailRow label="Çekirdek Sayısı" value={inv ? `${inv.cpuCores} Çekirdek` : "-"} />
                <DetailRow label="Ekran Kartı (GPU)" value={inv?.gpuModel || "-"} />
              </div>
              <div>
                <DetailRow label="Toplam Bellek (RAM)" value={inv ? `${(inv.totalRamMb / 1024).toFixed(1)} GB (${inv.totalRamMb.toLocaleString("tr-TR")} MB)` : "-"} />
                <DetailRow label="Mimari" value={inv?.architecture || "-"} />
                <DetailRow label="OS Ürün Anahtarı" value={inv?.osProductKey || "-"} mono />
              <DetailRow label="Windows Lisans Durumu" value={inv?.osLicenseStatus || "-"} mono />
              <DetailRow label="Office Lisansı" value={officeLicenseDisplay} mono />
              {otherAssignedLicensesDisplay && (
                <DetailRow label="Atanan Diğer Lisanslar" value={otherAssignedLicensesDisplay} mono />
              )}
              </div>
            </div>
          </AccordionCard>

          <AccordionCard
            title="Sistem Detayları & Sanallaştırma"
            isOpen={openAcc.system}
            onToggle={() => setOpenAcc((p) => ({ ...p, system: !p.system }))}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <DetailRow label="Üretici" value={inv?.manufacturer || "-"} />
                <DetailRow label="Model" value={inv?.model || "-"} />
                <DetailRow label="Seri Numarası" value={inv?.serialNumber || "-"} mono />
              </div>
              <div>
                <DetailRow label="BIOS / Firmware" value={inv?.biosVersion || "-"} />
                <DetailRow label="Sanallaştırma" value={inv?.virtualizationType || "Fiziksel"} />
                <DetailRow label="Domain / Çalışma Grubu" value={inv?.domainName || "-"} />
              </div>
            </div>
          </AccordionCard>

          <AccordionCard
            title={`Depolama & S.M.A.R.T. Disk Sağlığı (${inv?.disks.length ?? 0} Disk)`}
            isOpen={openAcc.storage}
            onToggle={() => setOpenAcc((p) => ({ ...p, storage: !p.storage }))}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              {(inv?.disks ?? []).map((d) => {
                const smart = monitoring?.smartDisks.find((s) => s.driveName === d.name);
                return (
                  <div key={d.name} style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 14 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <strong>{d.name} ({d.fileSystem})</strong>
                      <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 6, background: "#14532d", color: "#4ade80", fontWeight: 600 }}>
                        {smart?.status ?? "PASS"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 8 }}>
                      {d.freeGb.toFixed(1)} GB boş / {d.totalGb.toFixed(1)} GB toplam (%{d.usedPercent.toFixed(1)} dolu)
                    </div>
                    <div style={{ height: 6, background: "#27272a", borderRadius: 999, overflow: "hidden", marginBottom: 8 }}>
                      <div style={{ width: `${d.usedPercent}%`, height: "100%", background: d.usedPercent > 85 ? "#ef4444" : "#22c55e" }} />
                    </div>
                    {smart && (
                      <div style={{ fontSize: 11, color: "#71717a" }}>
                        Kalan Ömür: %{smart.healthPercent} • Hatalı Sektör: {smart.badSectors} • Çalışma: {smart.powerOnDays} gün
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </AccordionCard>

          <AccordionCard
            title="Sıcaklık Sensörleri & Güvenlik Durumu"
            isOpen={openAcc.security}
            onToggle={() => setOpenAcc((p) => ({ ...p, security: !p.security }))}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <DetailRow label="CPU Sıcaklığı" value={monitoring?.thermal.cpuTempCelsius ? `${monitoring.thermal.cpuTempCelsius} °C` : "Sensör erişimi yok"} />
              <DetailRow label="Antivirus / Firewall" value={`${device.antivirusStatus} / ${device.firewallStatus ?? "-"}`} />
            </div>
          </AccordionCard>
        </div>
      )}

      {/* TAB 3: Performans & Süreçler */}
      {tab === "performance" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 14 }}>
            <TelemetryLineCard title="CPU Kullanım Geçmişi" color="#3b82f6" points={history.map((h) => h.cpuUsagePercent)} stats={cpuStats} />
            <TelemetryLineCard title="RAM Kullanım Geçmişi" color="#f59e0b" points={history.map((h) => h.ramUsagePercent)} stats={ramStats} />
            <TelemetryLineCard title="Disk Kullanım Geçmişi" color="#22c55e" points={history.map((h) => h.diskUsagePercent)} stats={diskStats} />
          </div>

          <div className="card" style={{ padding: 18 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15 }}>Çalışan Süreçler ({processList.length})</h3>
              <input value={procQuery} onChange={(e) => setProcQuery(e.target.value)} placeholder="Süreç ara..." className="input-dark" style={{ width: 220 }} />
            </div>
            {processList.length === 0 ? (
              <p style={{ color: "#71717a", fontSize: 13 }}>Süreç verisi bekleniyor (ajan 60 saniyede bir günceller).</p>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                    <th style={{ padding: 8 }}>PID</th>
                    <th style={{ padding: 8 }}>Süreç Adı</th>
                    <th style={{ padding: 8 }}>Bellek (MB)</th>
                    <th style={{ padding: 8 }}>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {processList.map((p) => {
                    const maxMem = Math.max(1, processList[0]?.memoryMb ?? 100);
                    return (
                      <tr key={p.pid} style={{ borderBottom: "1px solid #242429" }}>
                        <td style={{ padding: 8, fontFamily: "monospace", color: "#71717a" }}>{p.pid}</td>
                        <td style={{ padding: 8, fontWeight: 600 }}>{p.name}</td>
                        <td style={{ padding: 8, width: 260 }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ minWidth: 72 }}>{p.memoryMb.toFixed(1)} MB</span>
                            <div style={{ flex: 1, height: 5, background: "#141417", borderRadius: 999 }}>
                              <div style={{ width: `${Math.min(100, (p.memoryMb / maxMem) * 100)}%`, height: "100%", background: "#f59e0b", borderRadius: 999 }} />
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: 8, color: "#4ade80" }}>{p.status}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: Ağ & Portlar */}
      {tab === "network" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
            <MiniStat label="Birincil IPv4" value={primaryNic?.ipAddress || "-"} color="#60a5fa" />
            <MiniStat label="Ağ Geçidi (Gateway)" value={primaryNic?.gatewayIp || "-"} />
            <MiniStat
              label={speedTests.length > 0 ? `Bağlantı Hızı (Ping: ${speedTests[0].pingMs} ms • Link: ${primaryNic?.linkSpeedMbps ?? 0} Mbps)` : "Bağlantı Hızı (Otomatik Ölçülüyor)"}
              value={
                speedTests.length > 0
                  ? `↓ ${speedTests[0].downloadMbps} / ↑ ${speedTests[0].uploadMbps} Mbps`
                  : primaryNic?.linkSpeedMbps
                    ? `${primaryNic.linkSpeedMbps} Mbps (Yerel Link)`
                    : "-"
              }
              color="#4ade80"
            />
            <MiniStat label="Toplam Trafik (↑ / ↓)" value={primaryNic ? `${primaryNic.bytesSentMb ?? 0} / ${primaryNic.bytesReceivedMb ?? 0} MB` : "-"} />
          </div>

          {/* İnternet Hız Testi Card */}
          <div className="card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 15 }}>⚡ İnternet Hız Testi</h3>
                <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
                  Sunucu ile gerçek indirme (Download), yükleme (Upload) ve gecikme (Ping) ölçümü
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={runAgentSpeedTest}
                  disabled={!device.isOnline || speedTesting !== null}
                  className="btn-accent"
                  style={{ opacity: !device.isOnline || speedTesting !== null ? 0.5 : 1 }}
                >
                  {speedTesting === "agent" ? "Ölçülüyor..." : "🖥 Ajan Üzerinden Başlat"}
                </button>
                <button
                  onClick={runBrowserSpeedTest}
                  disabled={speedTesting !== null}
                  className="btn-dark"
                  style={{ opacity: speedTesting !== null ? 0.5 : 1 }}
                >
                  {speedTesting === "browser" ? "Ölçülüyor..." : "🌐 Tarayıcıdan Ölç"}
                </button>
              </div>
            </div>

            {speedStatus && (
              <div style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(59,130,246,0.1)", border: "1px solid rgba(59,130,246,0.3)", color: "#93c5fd", fontSize: 12 }}>
                {speedStatus}
              </div>
            )}

            {speedTests.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
                <MiniStat label="Son İndirme (Download)" value={`${speedTests[0].downloadMbps} Mbps`} color="#4ade80" />
                <MiniStat label="Son Yükleme (Upload)" value={`${speedTests[0].uploadMbps} Mbps`} color="#60a5fa" />
                <MiniStat label="Gecikme (Ping)" value={`${speedTests[0].pingMs} ms`} color="#facc15" />
              </div>
            )}

            {speedTests.length > 0 && (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                    <th style={{ padding: 7 }}>Tarih</th>
                    <th style={{ padding: 7 }}>Kaynak</th>
                    <th style={{ padding: 7 }}>İndirme</th>
                    <th style={{ padding: 7 }}>Yükleme</th>
                    <th style={{ padding: 7 }}>Ping</th>
                  </tr>
                </thead>
                <tbody>
                  {speedTests.slice(0, 5).map((st) => (
                    <tr key={st.id} style={{ borderBottom: "1px solid #242429" }}>
                      <td style={{ padding: 7, color: "#a1a1aa" }}>{new Date(st.testedAtUtc).toLocaleString("tr-TR")}</td>
                      <td style={{ padding: 7 }}>{st.source}</td>
                      <td style={{ padding: 7, color: "#4ade80", fontWeight: 600 }}>{st.downloadMbps} Mbps</td>
                      <td style={{ padding: 7, color: "#60a5fa", fontWeight: 600 }}>{st.uploadMbps} Mbps</td>
                      <td style={{ padding: 7, color: "#facc15" }}>{st.pingMs} ms</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Ağ Adaptörleri ({inv?.networkInterfaces.length ?? 0})</h3>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 8 }}>Arayüz</th>
                  <th style={{ padding: 8 }}>IPv4</th>
                  <th style={{ padding: 8 }}>MAC</th>
                  <th style={{ padding: 8 }}>Gateway</th>
                  <th style={{ padding: 8 }}>DNS</th>
                  <th style={{ padding: 8 }}>Trafik (↑ / ↓ MB)</th>
                  <th style={{ padding: 8 }}>Durum</th>
                </tr>
              </thead>
              <tbody>
                {sortedNics.map((n, idx) => {
                  const isUp = n.status.toLowerCase() === "up";
                  return (
                    <tr key={idx} style={{ borderBottom: "1px solid #242429", opacity: isUp ? 1 : 0.6 }}>
                      <td style={{ padding: 8, fontWeight: 600 }}>{n.name}</td>
                      <td style={{ padding: 8, fontFamily: "monospace", color: isUp ? "#60a5fa" : "#71717a" }}>{n.ipAddress}</td>
                      <td style={{ padding: 8, fontFamily: "monospace", color: "#a1a1aa" }}>{n.macAddress}</td>
                      <td style={{ padding: 8, fontFamily: "monospace" }}>{isUp ? (n.gatewayIp || "-") : "-"}</td>
                      <td style={{ padding: 8, fontFamily: "monospace", fontSize: 12 }}>{isUp ? (n.dnsServers || "-") : "-"}</td>
                      <td style={{ padding: 8 }}>{n.bytesSentMb ?? 0} / {n.bytesReceivedMb ?? 0}</td>
                      <td style={{ padding: 8, fontWeight: 600, color: isUp ? "#4ade80" : "#71717a" }}>
                        {isUp ? "● Aktif" : "○ Bağlı Değil"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 5: Yazılımlar */}
      {tab === "software" && (
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Yüklü Yazılımlar ({softwareList.length})</h3>
            <input value={swQuery} onChange={(e) => setSwQuery(e.target.value)} placeholder="Yazılım ara..." className="input-dark" style={{ width: 260 }} />
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 8 }}>Yazılım Adı</th>
                <th style={{ padding: 8 }}>Sürüm</th>
                <th style={{ padding: 8 }}>Yayıncı</th>
              </tr>
            </thead>
            <tbody>
              {softwareList.map((sw, i) => (
                <tr key={i} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 8, fontWeight: 500 }}>{sw.name}</td>
                  <td style={{ padding: 8, color: "#a1a1aa" }}>{sw.version}</td>
                  <td style={{ padding: 8, color: "#71717a" }}>{sw.publisher}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 6: Güvenlik & CVE */}
      {tab === "security" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: 14 }}>
          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Uyumluluk Skoru</h3>
            <div style={{ fontSize: 34, fontWeight: 800, color: (compliance?.complianceScore ?? 0) >= 75 ? "#4ade80" : "#f59e0b", marginBottom: 12 }}>
              {compliance ? `${compliance.complianceScore} / 100` : "-"}
            </div>
            <DetailRow label="Antivirus" value={`${device.antivirusStatus} (${compliance?.antivirusCompliant ? "✓ Uyumlu" : "✗ Risk"})`} />
            <DetailRow label="Firewall" value={`${device.firewallStatus ?? "-"} (${compliance?.firewallCompliant ? "✓ Uyumlu" : "✗ Risk"})`} />
            <DetailRow label="Tespit Edilen CVE" value={`${compliance?.cveFindings.length ?? 0} adet`} />
          </div>

          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>CVSS / CVE Güvenlik Açıkları ({compliance?.cveFindings.length ?? 0})</h3>
            {!compliance || compliance.cveFindings.length === 0 ? (
              <p style={{ color: "#4ade80", fontSize: 13 }}>✓ Bu cihazda bilinen CVE bulgusu tespit edilmedi.</p>
            ) : (
              compliance.cveFindings.map((c, idx) => (
                <div key={idx} style={{ padding: "10px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <span style={{ background: "#450a0a", color: "#f87171", padding: "2px 7px", borderRadius: 6, fontSize: 11, fontWeight: 700 }}>{c.severity}</span>
                    <strong>{c.cveId}</strong>
                    <span style={{ color: "#a1a1aa" }}>— {c.softwareName} ({c.installedVersion})</span>
                  </div>
                  <div style={{ color: "#d4d4d8", fontSize: 12, marginTop: 4 }}>{c.summary}</div>
                  <div style={{ color: "#60a5fa", fontSize: 12, marginTop: 2 }}>Çözüm: {c.remediation}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 7: Güncelleme & Varlık */}
      {tab === "assets" && (
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>İşletim Sistemi Güncelleme Durumu</h3>
          <DetailRow label="Güncelleme Servisi" value={monitoring?.updateStatus.serviceStatus ?? "-"} />
          <DetailRow label="Yüklü / Bekleyen" value={monitoring ? `${monitoring.updateStatus.installedCount} yüklü / ${monitoring.updateStatus.pendingCount} bekleyen` : "-"} />
          <DetailRow label="Yeniden Başlatma Gerekli" value={monitoring?.updateStatus.rebootRequired ? "Evet" : "Hayır"} />
          <DetailRow label="Son Kontrol Tarihi" value={monitoring?.updateStatus.lastUpdateDate ?? "-"} />
          <DetailRow label="Son Güncellemeler" value={monitoring?.updateStatus.recentUpdates.join(", ") || "-"} />
        </div>
      )}
    </div>
  );
}

function AccordionCard({
  title,
  isOpen,
  onToggle,
  children
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="card" style={{ overflow: "hidden" }}>
      <button
        onClick={onToggle}
        style={{
          width: "100%",
          background: "#18181b",
          border: "none",
          borderBottom: isOpen ? "1px solid #26262a" : "none",
          padding: "13px 18px",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          color: "#fafafa",
          fontWeight: 600,
          fontSize: 14,
          cursor: "pointer"
        }}
      >
        <span>{title}</span>
        <span style={{ color: "#71717a" }}>{isOpen ? "⌄" : "›"}</span>
      </button>
      {isOpen && <div style={{ padding: 18 }}>{children}</div>}
    </div>
  );
}

function ResourceMeter({ label, value, color, sub }: { label: string; value: number; color: string; sub: string }) {
  const safeVal = Number.isFinite(value) ? value : 0;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
        <span style={{ color: "#a1a1aa" }}>{label}</span>
        <strong style={{ color: "#fafafa" }}>{safeVal.toFixed(0)}%</strong>
      </div>
      <div style={{ height: 5, background: "#27272a", borderRadius: 999, overflow: "hidden", marginBottom: 4 }}>
        <div style={{ width: `${Math.min(100, Math.max(0, safeVal))}%`, height: "100%", background: color }} />
      </div>
      <div style={{ fontSize: 11, color: "#71717a" }}>{sub}</div>
    </div>
  );
}

function TelemetryLineCard({
  title,
  color,
  points,
  stats
}: {
  title: string;
  color: string;
  points: number[];
  stats: { min: number; max: number; avg: number; curr: number };
}) {
  const w = 320;
  const h = 90;
  const coords = points.map((v, i) => ({
    x: points.length <= 1 ? w / 2 : (i / (points.length - 1)) * w,
    y: h - 8 - (Math.min(100, Math.max(0, v)) / 100) * (h - 16)
  }));
  const path = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");

  return (
    <div className="card" style={{ padding: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 10 }}>{title}</div>
      {points.length === 0 ? (
        <div style={{ height: h, display: "flex", alignItems: "center", justifyContent: "center", color: "#71717a", fontSize: 12 }}>
          Veri toplanıyor...
        </div>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: h, display: "block" }}>
          <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="#27272a" strokeDasharray="3 3" />
          {coords.length > 1 ? (
            <path d={path} fill="none" stroke={color} strokeWidth="2.2" />
          ) : (
            <circle cx={coords[0].x} cy={coords[0].y} r={4} fill={color} />
          )}
        </svg>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 10, paddingTop: 8, borderTop: "1px solid #26262a", fontSize: 11, textAlign: "center" }}>
        <div><div style={{ color: "#71717a" }}>Min</div><strong>{stats.min.toFixed(1)}%</strong></div>
        <div><div style={{ color: "#71717a" }}>Max</div><strong>{stats.max.toFixed(1)}%</strong></div>
        <div><div style={{ color: "#71717a" }}>Ort</div><strong>{stats.avg.toFixed(1)}%</strong></div>
        <div><div style={{ color: "#71717a" }}>Mevcut</div><strong style={{ color }}>{stats.curr.toFixed(1)}%</strong></div>
      </div>
    </div>
  );
}

function MiniStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11, color: "#71717a" }}>{label}</div>
      <div style={{ fontSize: 15, fontWeight: 700, fontFamily: "monospace", color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #242429", fontSize: 13, gap: 12 }}>
      <span style={{ color: "#71717a" }}>{label}</span>
      <span style={{ color: "#e4e4e7", fontFamily: mono ? "monospace" : "inherit", textAlign: "right" }}>{value}</span>
    </div>
  );
}
