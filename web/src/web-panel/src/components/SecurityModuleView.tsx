"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { AlertEvent, ComplianceReport, DeviceSummary, SecurityEvent } from "../types/api";
import { DonutChart, HorizontalBarList } from "./DashboardCharts";

export type SecurityPageMode = "dashboard" | "ransomware" | "compliance" | "cvss" | "cvss-preferences";

interface CvssPrefs {
  industryPreset: string;
  confidentialityReq: string;
  integrityReq: string;
  availabilityReq: string;
  criticalThreshold: number;
  highThreshold: number;
  mediumThreshold: number;
  lowThreshold: number;
  overrides: { id: string; cveId: string; vector: string; score: number; rationale: string }[];
  acceptedRisks: { id: string; cveId: string; rationale: string; expiresAt: string }[];
}

const INDUSTRY_PRESETS = [
  { id: "health", title: "Sağlık / Hastane", desc: "Hasta verisi ve kesintisiz erişim öncelikli", cia: "Y·Y·Y", c: "Yüksek", i: "Yüksek", a: "Yüksek" },
  { id: "finance", title: "Finans / Banka", desc: "İşlem bütünlüğü ve veri gizliliği kritik", cia: "Y·Y·Y", c: "Yüksek", i: "Yüksek", a: "Yüksek" },
  { id: "ecommerce", title: "E-ticaret / Perakende", desc: "Ödeme güvenliği ve kesintisiz satış", cia: "Y·Y·Y", c: "Yüksek", i: "Yüksek", a: "Yüksek" },
  { id: "manufacturing", title: "Üretim / Fabrika", desc: "Hat sürekliliği ve sistem bütünlüğü", cia: "O·Y·Y", c: "Orta", i: "Yüksek", a: "Yüksek" },
  { id: "gov", title: "Kamu / Devlet", desc: "Gizlilik ve kayıt bütünlüğü öncelikli", cia: "Y·Y·O", c: "Yüksek", i: "Yüksek", a: "Orta" },
  { id: "edu", title: "Eğitim / Okul", desc: "Dengeli veri ve kampüs güvenliği", cia: "O·O·D", c: "Orta", i: "Orta", a: "Düşük" },
  { id: "tech", title: "Yazılım / Teknoloji", desc: "Kaynak kod ve müşteri verisi koruması", cia: "Y·O·D", c: "Yüksek", i: "Orta", a: "Düşük" },
  { id: "general", title: "Genel İşletme / Ofis", desc: "Standart kurumsal ofis profili", cia: "O·O·O", c: "Orta", i: "Orta", a: "Orta" }
];

const RANSOMWARE_LAYERS = [
  { name: "Tuzak Dosya İzleyici", desc: "Gizli tuzak dosyalarını yetkisiz değişikliklere karşı izler" },
  { name: "Toplu İşlem Tespiti", desc: "Kısa sürede yapılan toplu dosya işlemlerini tespit eder" },
  { name: "Gölge Kopya Koruması", desc: "Yedek gölge kopyalarını silme girişimlerini izler" },
  { name: "Entropi Örneklemesi", desc: "Dosya içeriğini şifrelemeye benzer rastgelelik açısından analiz eder" },
  { name: "İşlem Davranışı", desc: "Olağandışı işlem davranışlarını ve çalıştırma kalıplarını takip eder" }
];

export function SecurityModuleView({
  apiBase,
  mode,
  devices,
  alerts,
  securityEvents,
  isSuperAdmin,
  companyFilter,
  onSelectAgent,
  onReload
}: {
  apiBase: string;
  mode: SecurityPageMode;
  devices: DeviceSummary[];
  alerts: AlertEvent[];
  securityEvents: SecurityEvent[];
  isSuperAdmin: boolean;
  companyFilter: string;
  onSelectAgent: (device: DeviceSummary) => void;
  onReload: () => void;
}) {
  const [secTab, setSecTab] = useState<"alerts" | "events" | "rdp">("alerts");
  const [showRulesAcc, setShowRulesAcc] = useState(false);
  const [showRansomInfo, setShowRansomInfo] = useState(true);
  const [reports, setReports] = useState<ComplianceReport[]>([]);
  const [scanning, setScanning] = useState(false);
  const [cveStats, setCveStats] = useState<{
    curatedRuleCount: number;
    cisaKevCount: number;
    totalCatalogSize: number;
    lastSyncUtc?: string | null;
    status: string;
  } | null>(null);
  const [syncingCve, setSyncingCve] = useState(false);
  const [showSelectScanModal, setShowSelectScanModal] = useState(false);
  const [selectedScanIds, setSelectedScanIds] = useState<string[]>([]);
  const [cvssTab, setCvssTab] = useState<"overview" | "software" | "device">("overview");
  const [cvssSelectedDeviceId, setCvssSelectedDeviceId] = useState("");
  const [cvssQuery, setCvssQuery] = useState("");
  const [prefMode, setPrefMode] = useState<"simple" | "advanced">("simple");
  const [prefs, setPrefs] = useState<CvssPrefs>({
    industryPreset: "",
    confidentialityReq: "Tanımsız",
    integrityReq: "Tanımsız",
    availabilityReq: "Tanımsız",
    criticalThreshold: 9,
    highThreshold: 7,
    mediumThreshold: 4,
    lowThreshold: 0,
    overrides: [],
    acceptedRisks: []
  });
  const [showOverrideModal, setShowOverrideModal] = useState(false);
  const [ovCve, setOvCve] = useState("");
  const [ovVector, setOvVector] = useState("");
  const [ovScore, setOvScore] = useState("7.5");
  const [ovReason, setOvReason] = useState("");
  const [showRiskModal, setShowRiskModal] = useState(false);
  const [rkCve, setRkCve] = useState("");
  const [rkReason, setRkReason] = useState("");
  const [rkExpires, setRkExpires] = useState("");
  const [toast, setToast] = useState("");

  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2500);
  };

  useEffect(() => {
    if (mode === "cvss-preferences") {
      authFetch(`${apiBase}/api/cvss/preferences${scopeQs}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setPrefs(d))
        .catch(() => {});
    }
    if (mode === "compliance" || mode === "cvss") {
      authFetch(`${apiBase}/api/compliance/catalog-stats`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setCveStats(d))
        .catch(() => {});
    }
  }, [apiBase, mode, scopeQs]);

  const refreshCveDb = async () => {
    setSyncingCve(true);
    try {
      const r = await authFetch(`${apiBase}/api/compliance/refresh-cve-db`, { method: "POST" });
      if (r.ok) {
        const res = await r.json();
        if (res.stats) setCveStats(res.stats);
        flash(res.message || "CVE veritabanı güncellendi");
      }
    } finally {
      setSyncingCve(false);
    }
  };

  const scanDevices = async (targetIds: string[]) => {
    setScanning(true);
    try {
      const results = await Promise.all(
        targetIds.map(async (id) => {
          const r = await authFetch(`${apiBase}/api/compliance/cve/${id}`);
          return r.ok ? ((await r.json()) as ComplianceReport) : null;
        })
      );
      setReports(results.filter((x): x is ComplianceReport => x !== null));
      flash(`${targetIds.length} cihaz tarandı`);
    } finally {
      setScanning(false);
    }
  };

  const saveCvssPrefs = async (next: CvssPrefs, msg = "Tercihler kaydedildi") => {
    setPrefs(next);
    const r = await authFetch(`${apiBase}/api/cvss/preferences${scopeQs}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next)
    });
    if (r.ok) {
      setPrefs(await r.json());
      flash(msg);
    }
  };

  const addOverride = async () => {
    if (!ovCve.trim() || !ovReason.trim()) return;
    const r = await authFetch(`${apiBase}/api/cvss/overrides${scopeQs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cveId: ovCve.trim(), vector: ovVector.trim(), score: Number(ovScore) || 0, rationale: ovReason.trim() })
    });
    if (r.ok) {
      setPrefs(await r.json());
      setOvCve("");
      setOvVector("");
      setOvReason("");
      setShowOverrideModal(false);
      flash("CVSS Override eklendi");
    }
  };

  const addAcceptedRisk = async () => {
    if (!rkCve.trim() || !rkReason.trim() || !rkExpires) return;
    const r = await authFetch(`${apiBase}/api/cvss/accepted-risks${scopeQs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cveId: rkCve.trim(), rationale: rkReason.trim(), expiresAt: rkExpires })
    });
    if (r.ok) {
      setPrefs(await r.json());
      setRkCve("");
      setRkReason("");
      setRkExpires("");
      setShowRiskModal(false);
      flash("Kabul edilen risk kaydedildi");
    }
  };

  // ===================== 1. GÜVENLİK PANELİ =====================
  if (mode === "dashboard") {
    const critAlerts = alerts.filter((a) => a.severity === "Critical").length;
    const ransomEvents = securityEvents.filter((e) => e.ruleName.toLowerCase().includes("ransom") || e.ruleCode.toLowerCase().includes("ransom"));
    const rdpEvents = securityEvents.filter((e) => e.ruleName.toLowerCase().includes("rdp") || e.ruleName.toLowerCase().includes("login"));

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Güvenlik İzleme</h1>
            <div style={{ fontSize: 12, color: "#71717a" }}>Son güncelleme: Az önce</div>
          </div>
          <button onClick={onReload} className="btn-dark">↻ Yenile</button>
        </div>

        {/* 8 KPI Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
          <SecKpi label="Toplam Uyarılar" value={`${alerts.length}`} />
          <SecKpi label="Açık Uyarılar" value={`${alerts.length}`} color="#fb923c" />
          <SecKpi label="Kritik Uyarılar" value={`${critAlerts}`} color="#f87171" />
          <SecKpi label="Bugünün Olayları" value={`${securityEvents.length}`} color="#60a5fa" />
          <SecKpi label="Aktif Kurallar" value="11" color="#4ade80" />
          <SecKpi label="Motor Durumu" value="Sağlıklı" color="#4ade80" />
          <SecKpi label="Disk Hataları" value="0" />
          <SecKpi label="Fidye Yazılımı" value={`${ransomEvents.length}`} color={ransomEvents.length > 0 ? "#ef4444" : "#4ade80"} />
        </div>

        {/* Collapsible Kural Yapılandırması */}
        <div className="card" style={{ overflow: "hidden" }}>
          <button
            onClick={() => setShowRulesAcc((v) => !v)}
            style={{ width: "100%", padding: "13px 16px", background: "#18181b", border: "none", color: "#fafafa", fontWeight: 600, fontSize: 13.5, display: "flex", justifyContent: "space-between", cursor: "pointer" }}
          >
            <span>🛡 Güvenlik Kural Yapılandırması <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 999, background: "#1e293b", color: "#93c5fd", marginLeft: 8 }}>Kural Motoru</span></span>
            <span style={{ color: "#60a5fa", fontSize: 12 }}>{showRulesAcc ? "Kuralları Gizle ▲" : "Kuralları Yönet ▼"}</span>
          </button>
          {showRulesAcc && (
            <div style={{ padding: 14, borderTop: "1px solid #26262a", fontSize: 12.5, color: "#a1a1aa" }}>
              Güvenlik kuralları olayların nasıl işlendiğini ve uyarıların nasıl oluşturulduğunu kontrol eder (Brute Force, RDP Mesai Dışı, Antivirüs/Firewall Kapalı, Fidye Yazılımı, Yeni Yönetici Hesabı).
            </div>
          )}
        </div>

        {/* 3 Main Tabs */}
        <div style={{ display: "flex", gap: 14, borderBottom: "1px solid #26262a" }}>
          {([
            { id: "alerts", label: `Güvenlik Uyarıları (${alerts.length})` },
            { id: "events", label: `Güvenlik Olayları (${securityEvents.length})` },
            { id: "rdp", label: `RDP Bağlantıları (${rdpEvents.length})` }
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setSecTab(t.id)}
              style={{
                background: "transparent",
                border: "none",
                borderBottom: secTab === t.id ? "2px solid #3b82f6" : "2px solid transparent",
                color: secTab === t.id ? "#fafafa" : "#a1a1aa",
                padding: "8px 4px",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="card" style={{ padding: 16 }}>
          {secTab === "alerts" && (
            alerts.length === 0 ? (
              <div style={{ color: "#4ade80", fontSize: 13 }}>✓ Açık güvenlik uyarısı bulunmuyor.</div>
            ) : (
              alerts.map((a) => (
                <div key={a.id} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                  <div>
                    <strong style={{ color: a.severity === "Critical" ? "#f87171" : "#facc15" }}>[{a.severity}] {a.ruleName}</strong> — {a.hostname}
                    <div style={{ fontSize: 12, color: "#a1a1aa" }}>{a.message}</div>
                  </div>
                  <span style={{ fontSize: 11.5, color: "#71717a" }}>{new Date(a.createdAtUtc).toLocaleString("tr-TR")}</span>
                </div>
              ))
            )
          )}
          {secTab === "events" && (
            securityEvents.length === 0 ? (
              <div style={{ color: "#71717a", fontSize: 13 }}>Kayıtlı güvenlik olayı bulunmuyor.</div>
            ) : (
              securityEvents.map((e) => (
                <div key={e.id} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                  <div>
                    <strong>{e.ruleName}</strong> — {e.hostname} <span style={{ color: "#a1a1aa" }}>({e.details})</span>
                  </div>
                  <span style={{ fontSize: 11.5, color: "#71717a" }}>{new Date(e.detectedAtUtc).toLocaleString("tr-TR")}</span>
                </div>
              ))
            )
          )}
          {secTab === "rdp" && (
            <div>
              <div style={{ padding: "8px 12px", borderRadius: 7, background: "rgba(37,99,235,0.14)", color: "#93c5fd", fontSize: 12, marginBottom: 12 }}>
                ⓘ RDP bağlantı verileri yalnızca Windows ajanları için mevcuttur.
              </div>
              {rdpEvents.length === 0 ? (
                <div style={{ color: "#71717a", fontSize: 13, padding: "12px 0" }}>RDP bağlantısı bulunamadı. Tespit edildiğinde burada görünecektir.</div>
              ) : (
                rdpEvents.map((e) => (
                  <div key={e.id} style={{ padding: "8px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                    <strong>{e.hostname}</strong> — {e.details}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===================== 2. FİDYE YAZILIM UYARILARI =====================
  if (mode === "ransomware") {
    const rEvents = securityEvents.filter((e) => e.ruleName.toLowerCase().includes("ransom") || e.ruleCode.toLowerCase().includes("ransom"));
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Fidye Yazılımı Uyarıları</h1>
          <button onClick={onReload} className="btn-dark">↻ Yenile</button>
        </div>

        {/* 5-Layer Info Panel */}
        <div className="card" style={{ overflow: "hidden" }}>
          <button
            onClick={() => setShowRansomInfo((v) => !v)}
            style={{ width: "100%", padding: "13px 16px", background: "#18181b", border: "none", color: "#fafafa", fontWeight: 600, fontSize: 14, display: "flex", justifyContent: "space-between", cursor: "pointer" }}
          >
            <span>🛡 5 Katmanlı Fidye Yazılımı Algılama Sistemi</span>
            <span style={{ color: "#71717a" }}>{showRansomInfo ? "⌄" : "›"}</span>
          </button>
          {showRansomInfo && (
            <div style={{ padding: 16, borderTop: "1px solid #26262a", display: "grid", gap: 12 }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 10 }}>
                {RANSOMWARE_LAYERS.map((l, idx) => (
                  <div key={l.name} style={{ padding: 10, background: "#141417", borderRadius: 8, border: "1px solid #27272a" }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "#fafafa" }}>{idx + 1}. {l.name}</div>
                    <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 4 }}>{l.desc}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: "flex", gap: 14, fontSize: 11.5, color: "#a1a1aa", flexWrap: "wrap" }}>
                <span><strong style={{ color: "#4ade80" }}>0–49:</strong> Düşük risk</span>
                <span><strong style={{ color: "#facc15" }}>50–69:</strong> Uyarı</span>
                <span><strong style={{ color: "#fb923c" }}>70–89:</strong> Kritik</span>
                <span><strong style={{ color: "#ef4444" }}>90+:</strong> Aktif saldırı</span>
              </div>
            </div>
          )}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
          <SecKpi label="Toplam Uyarılar" value={`${rEvents.length}`} />
          <SecKpi label="Uyarı" value={`${rEvents.filter((e) => e.severity === "Warning").length}`} color="#facc15" />
          <SecKpi label="Kritik" value={`${rEvents.filter((e) => e.severity === "Critical").length}`} color="#fb923c" />
          <SecKpi label="Saldırı" value="0" color="#ef4444" />
        </div>

        <div className="card" style={{ padding: 16 }}>
          {rEvents.length === 0 ? (
            <div style={{ color: "#4ade80", fontSize: 13 }}>✓ Fidye yazılımı aktivitesi tespit edilmedi.</div>
          ) : (
            rEvents.map((e) => (
              <div key={e.id} style={{ padding: "9px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <strong>{e.hostname}</strong> — {e.details} ({new Date(e.detectedAtUtc).toLocaleString("tr-TR")})
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // ===================== 3. UYUMLULUK ANALİZCİSİ =====================
  if (mode === "compliance") {
    const avgScore = reports.length > 0 ? Math.round(reports.reduce((s, r) => s + r.complianceScore, 0) / reports.length) : 0;
    const critAgents = reports.filter((r) => r.complianceScore < 60).length;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Uyumluluk Analizcisi</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>{reports.length}/{devices.length} ajan tarandı</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setShowSelectScanModal(true)} className="btn-dark">Seç ve Tara</button>
            <button
              disabled={scanning || devices.length === 0}
              onClick={() => scanDevices(devices.map((d) => d.deviceId))}
              style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              {scanning ? "Taranıyor..." : `Tümünü Tara (${devices.length})`}
            </button>
          </div>
        </div>

        <div className="card" style={{ padding: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#fafafa", marginBottom: 6 }}>Uyumluluk Analizcisi Nedir?</div>
          <div style={{ fontSize: 12.5, color: "#a1a1aa", marginBottom: 10 }}>
            Cihazlarınızı <strong>CIS, PCI-DSS, HIPAA, NIST, GDPR</strong> güvenlik standartlarına göre (Antivirüs, Firewall, CVE açıkları) puanlar.
          </div>
          <div style={{ display: "flex", gap: 14, fontSize: 11.5, flexWrap: "wrap" }}>
            <span style={{ color: "#4ade80" }}>90–100: Mükemmel</span>
            <span style={{ color: "#60a5fa" }}>75–89: İyi</span>
            <span style={{ color: "#facc15" }}>60–74: İyileştirme Gerekli</span>
            <span style={{ color: "#f87171" }}>0–59: Kritik Risk</span>
          </div>
        </div>

        <div className="card" style={{ padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div style={{ fontSize: 12.5, color: "#d4d4d8" }}>
            <strong style={{ color: "#60a5fa" }}>🛡️ CVE Veritabanı:</strong>{" "}
            {cveStats ? (
              <>
                <strong>{cveStats.totalCatalogSize.toLocaleString("tr-TR")}</strong> zafiyet kuralı{" "}
                <span style={{ color: "#a1a1aa" }}>
                  (CISA KEV: {cveStats.cisaKevCount.toLocaleString("tr-TR")} aktif istismar + {cveStats.curatedRuleCount} sürüm kontrollü kurumsal yazılım)
                </span>
                {cveStats.lastSyncUtc && (
                  <span style={{ color: "#71717a", marginLeft: 8 }}>
                    • Son güncelleme: {new Date(cveStats.lastSyncUtc).toLocaleString("tr-TR")}
                  </span>
                )}
              </>
            ) : (
              <span style={{ color: "#a1a1aa" }}>Yükleniyor...</span>
            )}
          </div>
          <button disabled={syncingCve} onClick={refreshCveDb} className="btn-dark" style={{ fontSize: 12 }}>
            {syncingCve ? "⏳ Güncelleniyor..." : "🔄 CVE DB Güncelle"}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
          <SecKpi label="Taranan Ajanlar" value={`${reports.length}`} />
          <SecKpi label="Ortalama Puan" value={`${avgScore}%`} color={avgScore >= 75 ? "#4ade80" : "#f59e0b"} />
          <SecKpi label="Kritik Ajanlar" value={`${critAgents}`} color="#f87171" />
          <SecKpi label="Toplam Cihaz" value={`${devices.length}`} />
        </div>

        <div className="card" style={{ padding: 16 }}>
          {reports.length === 0 ? (
            <div style={{ textAlign: "center", padding: 24, color: "#71717a", fontSize: 13 }}>
              Taranmış ajan bulunamadı. Uyumluluk analizi başlatmak için &quot;Tümünü Tara&quot; butonunu kullanın.
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 9 }}>Cihaz</th>
                  <th style={{ padding: 9 }}>Puan</th>
                  <th style={{ padding: 9 }}>Antivirüs</th>
                  <th style={{ padding: 9 }}>Firewall</th>
                  <th style={{ padding: 9 }}>CVE Bulgusu</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((r) => {
                  const dev = devices.find((d) => d.deviceId === r.deviceId);
                  return (
                    <tr key={r.deviceId} style={{ borderBottom: "1px solid #242429" }}>
                      <td style={{ padding: 9 }}>
                        <button onClick={() => dev && onSelectAgent(dev)} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontWeight: 600 }}>
                          {r.hostname}
                        </button>
                      </td>
                      <td style={{ padding: 9, fontWeight: 700, color: r.complianceScore >= 75 ? "#4ade80" : "#f59e0b" }}>{r.complianceScore} / 100</td>
                      <td style={{ padding: 9 }}>{r.antivirusCompliant ? "✓ Uyumlu" : "✗ Risk"}</td>
                      <td style={{ padding: 9 }}>{r.firewallCompliant ? "✓ Uyumlu" : "✗ Risk"}</td>
                      <td style={{ padding: 9 }}>{r.cveFindings.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {showSelectScanModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Seç ve Tara</h3>
              <label style={{ display: "flex", gap: 8, fontSize: 12.5, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={selectedScanIds.length === devices.length && devices.length > 0}
                  onChange={(e) => setSelectedScanIds(e.target.checked ? devices.map((d) => d.deviceId) : [])}
                />
                Tümünü Seç ({devices.length})
              </label>
              <div style={{ maxHeight: 240, overflowY: "auto", display: "grid", gap: 6 }}>
                {devices.map((d) => (
                  <label key={d.deviceId} style={{ display: "flex", gap: 8, fontSize: 12.5, padding: 6, background: "#141417", borderRadius: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={selectedScanIds.includes(d.deviceId)}
                      onChange={(e) =>
                        setSelectedScanIds((prev) =>
                          e.target.checked ? [...prev, d.deviceId] : prev.filter((x) => x !== d.deviceId)
                        )
                      }
                    />
                    <span>{d.hostname} ({d.isOnline ? "Çevrimiçi" : "Çevrimdışı"})</span>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowSelectScanModal(false)} className="btn-dark">İptal</button>
                <button
                  disabled={selectedScanIds.length === 0}
                  onClick={() => {
                    setShowSelectScanModal(false);
                    scanDevices(selectedScanIds);
                  }}
                  className="btn-accent"
                >
                  Tarama Başlat
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 4. CVSS GÜVENLİK AÇIKLARI =====================
  if (mode === "cvss") {
    const allFindings = reports.flatMap((r) => r.cveFindings.map((f) => ({ ...f, hostname: r.hostname, deviceId: r.deviceId })));
    const crit = allFindings.filter((f) => f.severity === "Critical").length;
    const high = allFindings.filter((f) => f.severity === "High").length;
    const med = allFindings.filter((f) => f.severity === "Medium").length;
    const low = allFindings.filter((f) => f.severity === "Low").length;
    const coverage = devices.length > 0 ? Math.round((reports.length / devices.length) * 100) : 0;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>CVSS Zafiyet Panosu</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Tarama kapsamı: {reports.length}/{devices.length} cihaz · {coverage}%</div>
          </div>
          <button
            disabled={scanning || devices.length === 0}
            onClick={() => scanDevices(devices.map((d) => d.deviceId))}
            style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
          >
            {scanning ? "Taranıyor..." : "Tümünü Tara"}
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 10 }}>
          <SecKpi label="Toplam Zafiyet" value={`${allFindings.length}`} />
          <SecKpi label="Kritik" value={`${crit}`} color="#ef4444" />
          <SecKpi label="Yüksek" value={`${high}`} color="#fb923c" />
          <SecKpi label="Orta" value={`${med}`} color="#facc15" />
          <SecKpi label="Düşük" value={`${low}`} color="#60a5fa" />
        </div>

        <div style={{ display: "flex", gap: 14, borderBottom: "1px solid #26262a" }}>
          {([
            { id: "overview", label: "Genel Bakış" },
            { id: "software", label: `Yazılım & CVE'ler (${allFindings.length})` },
            { id: "device", label: "Cihaz Detayları" }
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setCvssTab(t.id)}
              style={{
                background: "transparent",
                border: "none",
                borderBottom: cvssTab === t.id ? "2px solid #3b82f6" : "2px solid transparent",
                color: cvssTab === t.id ? "#fafafa" : "#a1a1aa",
                padding: "8px 4px",
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {cvssTab === "overview" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
            <div className="card" style={{ padding: 16 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 14 }}>Önem Derecesi Dağılımı</h3>
              <DonutChart
                segments={[
                  { label: "Kritik", value: crit, color: "#ef4444" },
                  { label: "Yüksek", value: high, color: "#fb923c" },
                  { label: "Orta", value: med, color: "#facc15" },
                  { label: "Düşük", value: low, color: "#60a5fa" }
                ].filter((s) => s.value > 0)}
                emptyLabel="Tarama yapılmadı veya zafiyet yok"
              />
            </div>
            <div className="card" style={{ padding: 16 }}>
              <h3 style={{ margin: "0 0 12px", fontSize: 14 }}>En Zafiyetli Uygulamalar</h3>
              <HorizontalBarList
                items={Object.entries(
                  allFindings.reduce<Record<string, number>>((acc, f) => {
                    acc[f.softwareName] = (acc[f.softwareName] || 0) + 1;
                    return acc;
                  }, {})
                ).map(([label, value]) => ({ label, value }))}
                maxVal={Math.max(1, allFindings.length)}
                barColor="#ef4444"
              />
            </div>
          </div>
        )}

        {cvssTab === "software" && (
          <div className="card" style={{ padding: 16 }}>
            <input value={cvssQuery} onChange={(e) => setCvssQuery(e.target.value)} placeholder="Yazılım veya CVE ara..." className="input-dark" style={{ width: 260, marginBottom: 12 }} />
            {allFindings.length === 0 ? (
              <div style={{ color: "#71717a", fontSize: 13 }}>Zafiyet verisi için üstteki &quot;Tümünü Tara&quot; butonunu kullanın.</div>
            ) : (
              allFindings
                .filter((f) => `${f.softwareName} ${f.cveId} ${f.hostname}`.toLowerCase().includes(cvssQuery.toLowerCase()))
                .map((f, i) => (
                  <div key={i} style={{ padding: "9px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                    <strong style={{ color: "#f87171" }}>[{f.severity}] {f.cveId}</strong> — {f.softwareName} ({f.installedVersion}) • {f.hostname}
                    <div style={{ fontSize: 12, color: "#a1a1aa" }}>{f.summary}</div>
                  </div>
                ))
            )}
          </div>
        )}

        {cvssTab === "device" && (
          <div className="card" style={{ padding: 16, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <select value={cvssSelectedDeviceId} onChange={(e) => setCvssSelectedDeviceId(e.target.value)} className="input-dark" style={{ minWidth: 260 }}>
                <option value="">Bir cihaz seçin</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>{d.hostname}</option>
                ))}
              </select>
              <button disabled={!cvssSelectedDeviceId} onClick={() => scanDevices([cvssSelectedDeviceId])} className="btn-accent">
                Cihazı Tara
              </button>
            </div>
            {!cvssSelectedDeviceId && <div style={{ color: "#71717a", fontSize: 13 }}>Zafiyet raporunu görüntülemek için bir cihaz seçin.</div>}
          </div>
        )}
      </div>
    );
  }

  // ===================== 5. CVSS TERCİHLERİM =====================
  return (
    <div style={{ maxWidth: 920, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>CVSS Tercihlerim</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>
            Organizasyonunuz için CVSS skorlamasını, override&apos;ları ve kabul edilen riskleri ayarlayın.
          </div>
        </div>
        {toast && <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "5px 10px", borderRadius: 7 }}>✓ {toast}</span>}
      </div>

      <div style={{ display: "flex", gap: 8 }}>
        <button onClick={() => setPrefMode("simple")} className="btn-dark" style={{ borderColor: prefMode === "simple" ? "#3b82f6" : "#2e2e33" }}>Basit</button>
        <button onClick={() => setPrefMode("advanced")} className="btn-dark" style={{ borderColor: prefMode === "advanced" ? "#3b82f6" : "#2e2e33" }}>Gelişmiş</button>
      </div>

      {prefMode === "simple" ? (
        <div className="card" style={{ padding: 18, display: "grid", gap: 14 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: "#fafafa" }}>Sektörünüzü seçin</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
            {INDUSTRY_PRESETS.map((p) => {
              const active = prefs.industryPreset === p.id;
              return (
                <button
                  key={p.id}
                  onClick={() =>
                    setPrefs({
                      ...prefs,
                      industryPreset: p.id,
                      confidentialityReq: p.c,
                      integrityReq: p.i,
                      availabilityReq: p.a
                    })
                  }
                  style={{
                    textAlign: "left",
                    padding: 12,
                    borderRadius: 9,
                    background: active ? "rgba(37,99,235,0.2)" : "#141417",
                    border: active ? "1px solid #3b82f6" : "1px solid #27272a",
                    cursor: "pointer"
                  }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: "#fafafa" }}>{p.title}</div>
                  <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 4 }}>{p.desc}</div>
                  <div style={{ fontSize: 11, fontFamily: "monospace", color: "#60a5fa", marginTop: 8 }}>C·I·A: {p.cia}</div>
                </button>
              );
            })}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <button onClick={() => saveCvssPrefs(prefs, "Sektör profili kaydedildi")} className="btn-accent">Kaydet</button>
            <button onClick={() => setPrefMode("advanced")} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", fontSize: 12 }}>
              Daha fazla kontrol mü istiyorsunuz? Gelişmiş&apos;e geçin →
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "grid", gap: 14 }}>
          {/* 1. Ortamsal Skor Profili */}
          <div className="card" style={{ padding: 16, display: "grid", gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Ortamsal Skor Profili (C·I·A)</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
              {(
                [
                  ["Gizlilik Gereksinimi", "confidentialityReq"],
                  ["Bütünlük Gereksinimi", "integrityReq"],
                  ["Kullanılabilirlik Gereksinimi", "availabilityReq"]
                ] as const
              ).map(([lbl, key]) => (
                <div key={key}>
                  <div style={{ fontSize: 11.5, color: "#a1a1aa", marginBottom: 4 }}>{lbl}</div>
                  <select
                    value={prefs[key]}
                    onChange={(e) => setPrefs({ ...prefs, [key]: e.target.value })}
                    className="input-dark"
                    style={{ width: "100%" }}
                  >
                    <option value="Tanımsız">Tanımsız</option>
                    <option value="Düşük">Düşük</option>
                    <option value="Orta">Orta</option>
                    <option value="Yüksek">Yüksek</option>
                  </select>
                </div>
              ))}
            </div>
            <div>
              <button onClick={() => saveCvssPrefs(prefs)} className="btn-accent">Kaydet</button>
            </div>
          </div>

          {/* 2. Önem Eşikleri */}
          <div className="card" style={{ padding: 16, display: "grid", gap: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Önem Eşikleri (0–10)</div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
              {(
                [
                  ["Kritik", "criticalThreshold"],
                  ["Yüksek", "highThreshold"],
                  ["Orta", "mediumThreshold"],
                  ["Düşük", "lowThreshold"]
                ] as const
              ).map(([lbl, key]) => (
                <div key={key}>
                  <div style={{ fontSize: 11.5, color: "#a1a1aa", marginBottom: 4 }}>{lbl}</div>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={10}
                    value={prefs[key]}
                    onChange={(e) => setPrefs({ ...prefs, [key]: Number(e.target.value) })}
                    className="input-dark"
                    style={{ width: "100%" }}
                  />
                </div>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => saveCvssPrefs(prefs, "Eşikler kaydedildi")} className="btn-accent">Kaydet</button>
              <button
                onClick={() => saveCvssPrefs({ ...prefs, criticalThreshold: 9, highThreshold: 7, mediumThreshold: 4, lowThreshold: 0 }, "Varsayılana sıfırlandı")}
                className="btn-dark"
              >
                Varsayılana sıfırla
              </button>
            </div>
          </div>

          {/* 3. CVSS Overrides */}
          <div className="card" style={{ padding: 16, display: "grid", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 14 }}>CVSS Override&apos;lar ({prefs.overrides.length})</strong>
              <button onClick={() => setShowOverrideModal(true)} className="btn-dark">+ Override Ekle</button>
            </div>
            {prefs.overrides.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "#71717a" }}>Henüz override tanımlanmamış.</div>
            ) : (
              prefs.overrides.map((o) => (
                <div key={o.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #242429", fontSize: 12.5 }}>
                  <span><strong>{o.cveId}</strong> → Skor: {o.score} ({o.rationale})</span>
                  <button
                    onClick={async () => {
                      const r = await authFetch(`${apiBase}/api/cvss/overrides/${o.id}${scopeQs}`, { method: "DELETE" });
                      if (r.ok) setPrefs(await r.json());
                    }}
                    className="btn-dark"
                    style={{ color: "#f87171", fontSize: 11 }}
                  >
                    Sil
                  </button>
                </div>
              ))
            )}
          </div>

          {/* 4. Kabul Edilen Riskler */}
          <div className="card" style={{ padding: 16, display: "grid", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <strong style={{ fontSize: 14 }}>Kabul Edilen Riskler ({prefs.acceptedRisks.length})</strong>
              <button onClick={() => setShowRiskModal(true)} className="btn-dark">+ Risk Kabul Et</button>
            </div>
            {prefs.acceptedRisks.length === 0 ? (
              <div style={{ fontSize: 12.5, color: "#71717a" }}>Henüz kabul edilmiş risk yok.</div>
            ) : (
              prefs.acceptedRisks.map((rk) => (
                <div key={rk.id} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid #242429", fontSize: 12.5 }}>
                  <span><strong>{rk.cveId}</strong> — {rk.rationale} (Son: {rk.expiresAt})</span>
                  <button
                    onClick={async () => {
                      const r = await authFetch(`${apiBase}/api/cvss/accepted-risks/${rk.id}${scopeQs}`, { method: "DELETE" });
                      if (r.ok) setPrefs(await r.json());
                    }}
                    className="btn-dark"
                    style={{ color: "#f87171", fontSize: 11 }}
                  >
                    Sil
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {showOverrideModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Override Oluştur</h3>
            <input value={ovCve} onChange={(e) => setOvCve(e.target.value)} placeholder="CVE ID * (örn. CVE-2024-1234)" className="input-dark" />
            <input value={ovVector} onChange={(e) => setOvVector(e.target.value)} placeholder="Değiştirilmiş Vektör (opsiyonel)" className="input-dark" />
            <input type="number" step="0.1" value={ovScore} onChange={(e) => setOvScore(e.target.value)} placeholder="Override Skor (0.0–10.0)" className="input-dark" />
            <textarea value={ovReason} onChange={(e) => setOvReason(e.target.value)} placeholder="Gerekçe *" rows={3} className="input-dark" />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setShowOverrideModal(false)} className="btn-dark">İptal</button>
              <button onClick={addOverride} className="btn-accent">Kaydet</button>
            </div>
          </div>
        </div>
      )}

      {showRiskModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Risk Kabul Et</h3>
            <input value={rkCve} onChange={(e) => setRkCve(e.target.value)} placeholder="CVE ID *" className="input-dark" />
            <textarea value={rkReason} onChange={(e) => setRkReason(e.target.value)} placeholder="Gerekçe *" rows={3} className="input-dark" />
            <input type="date" value={rkExpires} onChange={(e) => setRkExpires(e.target.value)} className="input-dark" />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setShowRiskModal(false)} className="btn-dark">İptal</button>
              <button onClick={addAcceptedRisk} className="btn-accent">Kaydet</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SecKpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
