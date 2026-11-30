"use client";

import React, { useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { AlertEvent, AlertRule, DeviceSummary, Organization } from "../types/api";
import { DonutChart, HorizontalBarList } from "./DashboardCharts";

export type AlarmPageMode = "dashboard" | "create" | "list" | "rules";

interface AlarmTypeOption {
  id: string;
  label: string;
  category: string;
  defaultThreshold: number;
  defaultSeverity: "Critical" | "High" | "Warning";
  badge?: string;
}

const ALARM_TYPES: AlarmTypeOption[] = [
  // Kaynak
  { id: "CpuUsage", label: "İşlemci", category: "Kaynak", defaultThreshold: 85, defaultSeverity: "Warning" },
  { id: "RamUsage", label: "Bellek", category: "Kaynak", defaultThreshold: 90, defaultSeverity: "High" },
  { id: "DiskUsage", label: "Disk", category: "Kaynak", defaultThreshold: 85, defaultSeverity: "Warning" },
  // Sıcaklık
  { id: "CpuTemp", label: "CPU Sıcaklığı", category: "Sıcaklık", defaultThreshold: 85, defaultSeverity: "Critical" },
  { id: "GpuTemp", label: "GPU Sıcaklığı", category: "Sıcaklık", defaultThreshold: 85, defaultSeverity: "Warning" },
  { id: "MoboTemp", label: "Anakart Sıcaklığı", category: "Sıcaklık", defaultThreshold: 75, defaultSeverity: "Warning" },
  { id: "DiskTemp", label: "Disk Sıcaklığı", category: "Sıcaklık", defaultThreshold: 60, defaultSeverity: "Warning" },
  // Disk Sağlığı
  { id: "DiskHealth", label: "Disk Kalan Ömrü", category: "Disk Sağlığı", defaultThreshold: 20, defaultSeverity: "Critical" },
  { id: "DiskPredict", label: "Disk Dolma Tahmini", category: "Disk Sağlığı", defaultThreshold: 95, defaultSeverity: "Warning" },
  // Erişilebilirlik
  { id: "AgentOffline", label: "Ajan Çevrimdışı", category: "Erişilebilirlik", defaultThreshold: 15, defaultSeverity: "High" },
  // Ağ
  { id: "NetworkDown", label: "Ağ", category: "Ağ", defaultThreshold: 0, defaultSeverity: "Warning" },
  { id: "FirewallOff", label: "Güvenlik Duvarı", category: "Ağ", defaultThreshold: 0, defaultSeverity: "Critical" },
  { id: "IpChanged", label: "IP Değişikliği", category: "Ağ", defaultThreshold: 0, defaultSeverity: "Warning" },
  { id: "BandwidthHigh", label: "Ağ Bant Genişliği", category: "Ağ", defaultThreshold: 80, defaultSeverity: "Warning" },
  // Güvenlik
  { id: "SecurityRule", label: "Güvenlik", category: "Güvenlik", defaultThreshold: 0, defaultSeverity: "Critical" },
  { id: "AntivirusOff", label: "Antivirüs Kapalı", category: "Güvenlik", defaultThreshold: 0, defaultSeverity: "Critical" },
  { id: "AvOutdated", label: "Antivirüs İmzası Bayat", category: "Güvenlik", defaultThreshold: 7, defaultSeverity: "Warning" },
  // Sistem
  { id: "SoftwareChanged", label: "Uygulama", category: "Sistem", defaultThreshold: 0, defaultSeverity: "Warning" },
  { id: "WindowsService", label: "Servis", category: "Sistem", defaultThreshold: 0, defaultSeverity: "High", badge: "Windows" },
  { id: "HardwareChanged", label: "Donanım Değişikliği", category: "Sistem", defaultThreshold: 0, defaultSeverity: "Warning" },
  { id: "UsbConnected", label: "USB Cihaz Bağlandı", category: "Sistem", defaultThreshold: 0, defaultSeverity: "Warning", badge: "Windows" },
  // Kullanım
  { id: "AppUsage", label: "Uygulama Kullanımı", category: "Kullanım", defaultThreshold: 0, defaultSeverity: "Warning" }
];

const PRESETS: { label: string; types: string[] }[] = [
  { label: "+ Sunucu sağlığı", types: ["CpuUsage", "RamUsage", "DiskUsage", "AgentOffline"] },
  { label: "+ Sıcaklık", types: ["CpuTemp", "GpuTemp", "DiskTemp"] },
  { label: "+ Disk sağlığı", types: ["DiskUsage", "DiskHealth", "DiskPredict"] },
  { label: "+ Temel güvenlik", types: ["FirewallOff", "AntivirusOff", "SecurityRule"] }
];

const CATEGORIES = ["Kaynak", "Sıcaklık", "Disk Sağlığı", "Erişilebilirlik", "Ağ", "Güvenlik", "Sistem", "Kullanım"];

function ruleTypeLabel(type: string): string {
  return ALARM_TYPES.find((t) => t.id === type)?.label ?? type;
}

function severityBadgeStyle(sev: string): { bg: string; color: string; label: string } {
  const s = sev.toLowerCase();
  if (s === "critical") return { bg: "rgba(185, 28, 28, 0.3)", color: "#f87171", label: "Kritik" };
  if (s === "high") return { bg: "rgba(194, 65, 12, 0.3)", color: "#fb923c", label: "Yüksek" };
  if (s === "warning") return { bg: "rgba(161, 98, 7, 0.28)", color: "#facc15", label: "Uyarı" };
  return { bg: "rgba(37, 99, 235, 0.22)", color: "#93c5fd", label: sev || "Bilgi" };
}

function formatAge(iso: string): string {
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}sn önce`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}dk önce`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}sa önce`;
  const days = Math.floor(hr / 24);
  return `${days}g önce`;
}

export function AlarmsModuleView({
  apiBase,
  mode,
  alerts,
  rules,
  devices,
  orgs,
  onNavigate,
  onSelectAgent,
  onReload
}: {
  apiBase: string;
  mode: AlarmPageMode;
  alerts: AlertEvent[];
  rules: AlertRule[];
  devices: DeviceSummary[];
  orgs: Organization[];
  onNavigate: (next: AlarmPageMode) => void;
  onSelectAgent: (device: DeviceSummary) => void;
  onReload: () => void;
}) {
  // Dashboard state
  const [dashWindow, setDashWindow] = useState<"24h" | "7d" | "30d" | "all">("7d");

  // List state
  const [resolvedIds, setResolvedIds] = useState<string[]>([]);
  const [listTab, setListTab] = useState<"active" | "all" | "resolved">("active");
  const [listSev, setListSev] = useState("all");
  const [listType, setListType] = useState("all");
  const [listSearch, setListSearch] = useState("");
  const [listWindow, setListWindow] = useState<"24h" | "7d" | "30d" | "90d">("30d");

  // Rules state
  const [ruleTypeFilter, setRuleTypeFilter] = useState("all");
  const [ruleSearch, setRuleSearch] = useState("");
  const [ruleSevFilter, setRuleSevFilter] = useState("all");

  // Create Rule state
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [customName, setCustomName] = useState("");
  const [customThreshold, setCustomThreshold] = useState("85");
  const [customSeverity, setCustomSeverity] = useState<"Critical" | "High" | "Warning">("Warning");
  const [customWebhook, setCustomWebhook] = useState("");
  const [savingRules, setSavingRules] = useState(false);

  const openDevice = (deviceId: string, hostname: string) => {
    const found = devices.find((d) => d.deviceId === deviceId || d.hostname === hostname);
    if (found) onSelectAgent(found);
  };

  const toggleResolved = (id: string) => {
    setResolvedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const filterByWindow = (list: AlertEvent[], w: "24h" | "7d" | "30d" | "90d" | "all") => {
    if (w === "all") return list;
    const hrs = w === "24h" ? 24 : w === "7d" ? 168 : w === "30d" ? 720 : 2160;
    const cutoff = Date.now() - hrs * 3600 * 1000;
    return list.filter((a) => new Date(a.createdAtUtc).getTime() >= cutoff);
  };

  const toggleType = (id: string) => {
    setSelectedTypes((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  };

  const applyPreset = (types: string[]) => {
    setSelectedTypes((prev) => [...new Set([...prev, ...types])]);
  };

  const submitCreateRules = async () => {
    if (selectedTypes.length === 0) return;
    setSavingRules(true);
    try {
      for (const tId of selectedTypes) {
        const meta = ALARM_TYPES.find((t) => t.id === tId);
        const finalName =
          selectedTypes.length === 1 && customName.trim()
            ? customName.trim()
            : `${meta?.label ?? tId} Uyarısı`;
        await authFetch(`${apiBase}/api/alert-rules`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: finalName,
            ruleType: tId,
            threshold: Number(customThreshold) || meta?.defaultThreshold || 0,
            severity: selectedTypes.length === 1 ? customSeverity : (meta?.defaultSeverity ?? customSeverity),
            enabled: true,
            webhookUrl: customWebhook.trim() || null
          })
        });
      }
      setSelectedTypes([]);
      setCustomName("");
      setCustomWebhook("");
      onReload();
      onNavigate("rules");
    } finally {
      setSavingRules(false);
    }
  };

  const deleteRule = async (id: string) => {
    await authFetch(`${apiBase}/api/alert-rules/${id}`, { method: "DELETE" });
    onReload();
  };

  // ===================== 1. ALARM PANELI (DASHBOARD) =====================
  if (mode === "dashboard") {
    const scopedAlerts = filterByWindow(alerts, dashWindow);
    const total = scopedAlerts.length;
    const crit = scopedAlerts.filter((a) => a.severity === "Critical").length;
    const high = scopedAlerts.filter((a) => a.severity === "High").length;
    const warn = scopedAlerts.filter((a) => a.severity === "Warning").length;
    const resolvedCount = scopedAlerts.filter((a) => resolvedIds.includes(a.id)).length;
    const unresolvedCount = total - resolvedCount;
    const resolveRate = total > 0 ? (resolvedCount / total) * 100 : 100;

    // Unresolved age buckets
    const unresolved = scopedAlerts.filter((a) => !resolvedIds.includes(a.id));
    const ageBuckets = [
      { label: "0-1h", count: 0, color: "#22c55e" },
      { label: "1-6h", count: 0, color: "#eab308" },
      { label: "6-24h", count: 0, color: "#f59e0b" },
      { label: "1-3d", count: 0, color: "#fb923c" },
      { label: "3-7d", count: 0, color: "#f87171" },
      { label: "7d+", count: 0, color: "#ef4444" }
    ];
    unresolved.forEach((a) => {
      const h = (Date.now() - new Date(a.createdAtUtc).getTime()) / 3600000;
      if (h < 1) ageBuckets[0].count++;
      else if (h < 6) ageBuckets[1].count++;
      else if (h < 24) ageBuckets[2].count++;
      else if (h < 72) ageBuckets[3].count++;
      else if (h < 168) ageBuckets[4].count++;
      else ageBuckets[5].count++;
    });

    // Type distribution
    const byTypeMap: Record<string, number> = {};
    scopedAlerts.forEach((a) => {
      byTypeMap[a.ruleName || "Genel"] = (byTypeMap[a.ruleName || "Genel"] || 0) + 1;
    });
    const typeBars = Object.entries(byTypeMap)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value]) => ({ label, value }));

    // Top agents
    const byAgentMap: Record<string, number> = {};
    const byAgentCritMap: Record<string, number> = {};
    scopedAlerts.forEach((a) => {
      byAgentMap[a.hostname] = (byAgentMap[a.hostname] || 0) + 1;
      if (a.severity === "Critical") byAgentCritMap[a.hostname] = (byAgentCritMap[a.hostname] || 0) + 1;
    });
    const topAgents = Object.entries(byAgentMap).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, value]) => ({ label, value }));
    const topCritAgents = Object.entries(byAgentCritMap).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([label, value]) => ({ label, value }));

    // 7-day frequency
    const days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(Date.now() - (6 - i) * 86400000);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString("tr-TR", { day: "2-digit", month: "2-digit" });
      const dayAlerts = alerts.filter((a) => a.createdAtUtc.slice(0, 10) === key);
      return {
        label,
        total: dayAlerts.length,
        crit: dayAlerts.filter((a) => a.severity === "Critical").length,
        warn: dayAlerts.filter((a) => a.severity === "Warning").length
      };
    });

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#fafafa" }}>🛡 Alarm Paneli</h1>
              <span style={{ fontSize: 11, color: "#71717a" }}>Son güncelleme: canlı</span>
            </div>
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              {(["24h", "7d", "30d", "all"] as const).map((w) => (
                <button
                  key={w}
                  onClick={() => setDashWindow(w)}
                  style={{
                    background: dashWindow === w ? "#1d4ed8" : "#18181b",
                    border: "1px solid #27272a",
                    color: dashWindow === w ? "#fff" : "#a1a1aa",
                    padding: "4px 10px",
                    borderRadius: 6,
                    fontSize: 11.5,
                    cursor: "pointer"
                  }}
                >
                  {w === "24h" ? "24sa" : w === "7d" ? "7g" : w === "30d" ? "30g" : "Tümü"}
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onReload} className="btn-dark">↻ Yenile</button>
            <button onClick={() => onNavigate("create")} className="btn-accent">+ Yeni Alarm</button>
          </div>
        </div>

        {/* 4 Top KPI Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          <AlarmKpi label="Toplam Alarmlar" value={total} icon="🔔" iconColor="#60a5fa" iconBg="#172554" />
          <AlarmKpi label="Kritik" value={crit} icon="🔥" iconColor="#f87171" iconBg="#450a0a" />
          <AlarmKpi label="Yüksek" value={high} icon="⚠" iconColor="#fb923c" iconBg="#431407" />
          <AlarmKpi label="Çözülmemiş" value={unresolvedCount} icon="🕒" iconColor="#c084fc" iconBg="#3b0764" />
        </div>

        {/* 3 Middle Cards: Çözüm Oranı | Ort. Çözüm Süresi | Çözülmemiş Alarm Yaşı */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 12 }}>
          <div className="card" style={{ padding: 16 }}>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 8 }}>✓ Çözüm Oranı</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: "#f97316", marginBottom: 8 }}>{resolveRate.toFixed(1)}%</div>
            <div style={{ height: 6, background: "#27272a", borderRadius: 999, overflow: "hidden", marginBottom: 8 }}>
              <div style={{ width: `${resolveRate}%`, height: "100%", background: "#f97316" }} />
            </div>
            <div style={{ fontSize: 11, color: "#a1a1aa" }}>
              <span style={{ color: "#4ade80" }}>{resolvedCount} Çözülmüş</span> / <span style={{ color: "#f87171" }}>{unresolvedCount} Çözülmemiş</span>
            </div>
          </div>

          <div className="card" style={{ padding: 16 }}>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 10 }}>⏱ Önem Dağılımı Özeti</div>
            <MetricRow label="Kritik" val={`${crit} adet`} pct={total ? (crit / total) * 100 : 0} color="#ef4444" />
            <MetricRow label="Yüksek" val={`${high} adet`} pct={total ? (high / total) * 100 : 0} color="#f97316" />
            <MetricRow label="Uyarı" val={`${warn} adet`} pct={total ? (warn / total) * 100 : 0} color="#eab308" />
          </div>

          <div className="card" style={{ padding: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#a1a1aa", marginBottom: 8 }}>
              <span>🕒 Çözülmemiş Alarm Yaşı</span>
              <span>{unresolved.length} toplam</span>
            </div>
            {ageBuckets.map((b) => (
              <div key={b.label} style={{ display: "grid", gridTemplateColumns: "38px 1fr 22px", alignItems: "center", gap: 8, marginBottom: 4, fontSize: 11 }}>
                <span style={{ color: "#71717a" }}>{b.label}</span>
                <div style={{ height: 6, background: "#27272a", borderRadius: 3, overflow: "hidden" }}>
                  <div style={{ width: `${unresolved.length ? (b.count / unresolved.length) * 100 : 0}%`, height: "100%", background: b.color }} />
                </div>
                <span style={{ textAlign: "right", color: "#d4d4d8", fontFamily: "monospace" }}>{b.count}</span>
              </div>
            ))}
          </div>
        </div>

        {/* 2x2 Distribution Charts */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 14 }}>Önem Derecesi Dağılımı</h3>
            <DonutChart
              segments={[
                { label: "Kritik", value: crit, color: "#ef4444" },
                { label: "Yüksek", value: high, color: "#f97316" },
                { label: "Uyarı", value: warn, color: "#eab308" }
              ].filter((s) => s.value > 0)}
              emptyLabel="Bu aralıkta alarm yok"
            />
          </div>
          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 14 }}>Tür Dağılımı (Top 6)</h3>
            <HorizontalBarList items={typeBars} maxVal={Math.max(1, ...typeBars.map((t) => t.value))} barColor="#a855f7" />
          </div>
          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 14 }}>En Çok Alarm Üreten Ajanlar (Top 10)</h3>
            <HorizontalBarList items={topAgents} maxVal={Math.max(1, ...topAgents.map((t) => t.value))} barColor="#3b82f6" />
          </div>
          <div className="card" style={{ padding: 16 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 14 }}>En Çok Kritik Alarm Üreten Ajanlar (Top 10)</h3>
            <HorizontalBarList items={topCritAgents} maxVal={Math.max(1, ...topCritAgents.map((t) => t.value))} barColor="#ef4444" />
          </div>
        </div>

        {/* 7-Day Frequency Chart */}
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Alarm Sıklığı (7g)</h3>
            <div style={{ display: "flex", gap: 12, fontSize: 11, color: "#a1a1aa" }}>
              <span><span style={{ color: "#3b82f6" }}>●</span> Toplam</span>
              <span><span style={{ color: "#ef4444" }}>●</span> Kritik</span>
              <span><span style={{ color: "#eab308" }}>●</span> Uyarı</span>
            </div>
          </div>
          <FrequencySvg days={days} />
        </div>

        {/* Son Alarmlar */}
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 14 }}>Son Alarmlar</h3>
            <button onClick={() => onNavigate("list")} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
              Tümünü Gör →
            </button>
          </div>
          {scopedAlerts.length === 0 ? (
            <div style={{ color: "#4ade80", fontSize: 13, padding: "12px 0" }}>✓ Bu zaman aralığında alarm kaydı bulunmuyor.</div>
          ) : (
            scopedAlerts.slice(0, 6).map((a) => {
              const st = severityBadgeStyle(a.severity);
              return (
                <div key={a.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: "1px solid #242429", gap: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{st.label}</span>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>
                        {a.hostname} <span style={{ color: "#71717a", fontWeight: 400 }}>• {a.ruleName}</span>
                      </div>
                      <div style={{ fontSize: 12, color: "#a1a1aa" }}>{a.message}</div>
                    </div>
                  </div>
                  <span style={{ fontSize: 11, color: "#71717a", whiteSpace: "nowrap" }}>{formatAge(a.createdAtUtc)}</span>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // ===================== 2. YENİ ALARM (KURAL OLUŞTUR) =====================
  if (mode === "create") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Alarmlar &gt; Alarm Kuralları &gt; Kural Oluştur</div>
            <h1 style={{ margin: "4px 0 0", fontSize: 20, fontWeight: 700, color: "#fafafa" }}>← Kural Oluştur</h1>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => onNavigate("rules")} className="btn-dark">İptal</button>
            <button
              disabled={selectedTypes.length === 0 || savingRules}
              onClick={submitCreateRules}
              style={{
                background: selectedTypes.length > 0 ? "#2563eb" : "#27272a",
                border: "none",
                color: selectedTypes.length > 0 ? "#fff" : "#71717a",
                padding: "8px 16px",
                borderRadius: 7,
                fontSize: 13,
                fontWeight: 600,
                cursor: selectedTypes.length > 0 ? "pointer" : "not-allowed"
              }}
            >
              {savingRules ? "Oluşturuluyor..." : `Kuralı oluştur (${selectedTypes.length})`}
            </button>
          </div>
        </div>

        {/* Step 1: Select Alarm Types */}
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
            <span style={{ width: 20, height: 20, borderRadius: "50%", background: "#2563eb", color: "#fff", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 700 }}>1</span>
            <strong style={{ fontSize: 14, color: "#fafafa" }}>Alarm türlerini seçin</strong>
          </div>
          <div style={{ fontSize: 12, color: "#71717a", marginBottom: 14 }}>
            Bir ya da birden fazla tür seçin. Her tür için ayrı bir kural oluşturulur.
          </div>

          {/* Preset Sets */}
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
            <span style={{ fontSize: 12, color: "#71717a" }}>Hazır setler:</span>
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p.types)}
                style={{
                  background: "rgba(37, 99, 235, 0.14)",
                  border: "1px solid rgba(59, 130, 246, 0.35)",
                  color: "#60a5fa",
                  padding: "4px 10px",
                  borderRadius: 6,
                  fontSize: 12,
                  cursor: "pointer"
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Categorized Grid */}
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {CATEGORIES.map((cat) => {
              const items = ALARM_TYPES.filter((t) => t.category === cat);
              return (
                <div key={cat} style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 12, alignItems: "center" }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#a1a1aa" }}>{cat}</div>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 8 }}>
                    {items.map((item) => {
                      const active = selectedTypes.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => toggleType(item.id)}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            padding: "9px 11px",
                            borderRadius: 7,
                            background: active ? "rgba(37, 99, 235, 0.2)" : "#141417",
                            border: active ? "1px solid #3b82f6" : "1px solid #27272a",
                            color: active ? "#fafafa" : "#d4d4d8",
                            fontSize: 12.5,
                            cursor: "pointer",
                            textAlign: "left"
                          }}
                        >
                          <span>{active ? "✓ " : ""}{item.label}</span>
                          {item.badge && (
                            <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: "#431407", color: "#fb923c" }}>
                              {item.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Step 2: Rule Parameters */}
        <div className="card" style={{ padding: 18 }}>
          {selectedTypes.length === 0 ? (
            <div style={{ fontSize: 12.5, color: "#71717a" }}>Yukarıdan tür seçin ya da hazır bir setle başlayın.</div>
          ) : (
            <div style={{ display: "grid", gap: 12 }}>
              <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa" }}>
                Seçilen Türler ({selectedTypes.length}): {selectedTypes.map(ruleTypeLabel).join(", ")}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1.4fr 0.7fr 0.8fr 1.4fr", gap: 10 }}>
                <div>
                  <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Kural Adı (opsiyonel)</div>
                  <input value={customName} onChange={(e) => setCustomName(e.target.value)} placeholder="Otomatik adlandırılır" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Eşik Değeri (%)</div>
                  <input type="number" value={customThreshold} onChange={(e) => setCustomThreshold(e.target.value)} className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Önem Seviyesi</div>
                  <select value={customSeverity} onChange={(e) => setCustomSeverity(e.target.value as "Critical" | "High" | "Warning")} className="input-dark" style={{ width: "100%" }}>
                    <option value="Critical">Kritik</option>
                    <option value="High">Yüksek</option>
                    <option value="Warning">Uyarı</option>
                  </select>
                </div>
                <div>
                  <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Webhook URL (opsiyonel)</div>
                  <input value={customWebhook} onChange={(e) => setCustomWebhook(e.target.value)} placeholder="https://..." className="input-dark" style={{ width: "100%" }} />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ===================== 3. ALARM LİSTESİ =====================
  if (mode === "list") {
    const windowAlerts = filterByWindow(alerts, listWindow);
    const activeCount = windowAlerts.filter((a) => !resolvedIds.includes(a.id)).length;
    const resolvedCount = windowAlerts.filter((a) => resolvedIds.includes(a.id)).length;
    const critCount = windowAlerts.filter((a) => a.severity === "Critical" && !resolvedIds.includes(a.id)).length;
    const highCount = windowAlerts.filter((a) => a.severity === "High" && !resolvedIds.includes(a.id)).length;

    const types = [...new Set(windowAlerts.map((a) => a.ruleName).filter(Boolean))];
    const filtered = windowAlerts.filter((a) => {
      const isRes = resolvedIds.includes(a.id);
      if (listTab === "active" && isRes) return false;
      if (listTab === "resolved" && !isRes) return false;
      if (listSev !== "all" && a.severity !== listSev) return false;
      if (listType !== "all" && a.ruleName !== listType) return false;
      if (listSearch.trim()) {
        const q = listSearch.toLowerCase();
        if (!`${a.hostname} ${a.ruleName} ${a.message}`.toLowerCase().includes(q)) return false;
      }
      return true;
    });

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {/* Priority Banner */}
        <div
          style={{
            background: "rgba(127, 29, 29, 0.22)",
            border: "1px solid rgba(239, 68, 68, 0.35)",
            borderRadius: 8,
            padding: "9px 14px",
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 12.5
          }}
        >
          <span style={{ color: "#f87171", fontWeight: 600 }}>⚠ Öncelikli durumlar</span>
          <span style={{ padding: "2px 8px", borderRadius: 6, background: "#450a0a", color: "#f87171", fontWeight: 600, fontSize: 11 }}>{critCount} Kritik</span>
          <span style={{ padding: "2px 8px", borderRadius: 6, background: "#431407", color: "#fb923c", fontWeight: 600, fontSize: 11 }}>{highCount} Yüksek</span>
        </div>

        {/* Title + Search */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "#fafafa" }}>🔔 Alarm Listesi</h1>
          <input value={listSearch} onChange={(e) => setListSearch(e.target.value)} placeholder="Alarm ara..." className="input-dark" style={{ width: 240 }} />
        </div>

        {/* Sub-tabs: Aktif | Tümü | Çözülenler */}
        <div style={{ display: "flex", gap: 14, borderBottom: "1px solid #26262a", paddingBottom: 8 }}>
          {([
            { id: "active", label: "Aktif", count: activeCount },
            { id: "all", label: "Tümü", count: windowAlerts.length },
            { id: "resolved", label: "Çözülenler", count: resolvedCount }
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setListTab(t.id)}
              style={{
                background: "transparent",
                border: "none",
                borderBottom: listTab === t.id ? "2px solid #3b82f6" : "2px solid transparent",
                color: listTab === t.id ? "#fafafa" : "#a1a1aa",
                padding: "4px 6px",
                fontSize: 13,
                fontWeight: listTab === t.id ? 600 : 400,
                cursor: "pointer"
              }}
            >
              {t.label} <span style={{ color: "#71717a", fontSize: 11 }}>({t.count})</span>
            </button>
          ))}
        </div>

        {/* Filters */}
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <select value={listSev} onChange={(e) => setListSev(e.target.value)} className="input-dark">
            <option value="all">Tüm Önem Dereceleri</option>
            <option value="Critical">Kritik</option>
            <option value="High">Yüksek</option>
            <option value="Warning">Uyarı</option>
          </select>
          <select value={listType} onChange={(e) => setListType(e.target.value)} className="input-dark">
            <option value="all">Tüm Türler</option>
            {types.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <div style={{ display: "flex", gap: 4 }}>
            {(["24h", "7d", "30d", "90d"] as const).map((w) => (
              <button
                key={w}
                onClick={() => setListWindow(w)}
                className="btn-dark"
                style={{ padding: "5px 9px", fontSize: 11.5, borderColor: listWindow === w ? "#3b82f6" : "#2e2e33" }}
              >
                {w === "24h" ? "24sa" : w === "7d" ? "7g" : w === "30d" ? "30g" : "90g"}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
                <th style={{ padding: 10 }}>Ajan</th>
                <th style={{ padding: 10 }}>Tip</th>
                <th style={{ padding: 10 }}>Önem</th>
                <th style={{ padding: 10 }}>Mesaj</th>
                <th style={{ padding: 10 }}>Zaman</th>
                <th style={{ padding: 10, textAlign: "right" }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: 26, textAlign: "center", color: "#71717a" }}>
                    Bu filtrede alarm kaydı bulunmuyor.
                  </td>
                </tr>
              ) : (
                filtered.map((a) => {
                  const st = severityBadgeStyle(a.severity);
                  const isRes = resolvedIds.includes(a.id);
                  return (
                    <tr key={a.id} style={{ borderBottom: "1px solid #242429", opacity: isRes ? 0.65 : 1 }}>
                      <td style={{ padding: 10 }}>
                        <button
                          onClick={() => openDevice(a.deviceId, a.hostname)}
                          style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontWeight: 600 }}
                        >
                          {a.hostname}
                        </button>
                      </td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>{a.ruleName}</td>
                      <td style={{ padding: 10 }}>
                        <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{st.label}</span>
                      </td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>{a.message}</td>
                      <td style={{ padding: 10, color: "#a1a1aa", whiteSpace: "nowrap" }}>{formatAge(a.createdAtUtc)}</td>
                      <td style={{ padding: 10, textAlign: "right" }}>
                        <button onClick={() => toggleResolved(a.id)} className="btn-dark" style={{ fontSize: 11, padding: "4px 8px" }}>
                          {isRes ? "Yeniden Aç" : "✓ Çözüldü"}
                        </button>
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

  // ===================== 4. ALARM KURALLARI =====================
  const ruleTypesPresent = [...new Set(rules.map((r) => r.ruleType))];
  const filteredRules = rules.filter((r) => {
    if (ruleTypeFilter !== "all" && r.ruleType !== ruleTypeFilter) return false;
    if (ruleSevFilter !== "all" && r.severity !== ruleSevFilter) return false;
    if (ruleSearch.trim()) {
      const q = ruleSearch.toLowerCase();
      if (!`${r.name} ${r.ruleType} ${ruleTypeLabel(r.ruleType)}`.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Alarmlar &gt; Alarm Kuralları</div>
          <h1 style={{ margin: "2px 0 0", fontSize: 20, fontWeight: 700, color: "#fafafa" }}>⚙ Alarm Kuralları</h1>
        </div>
        <button
          onClick={() => onNavigate("create")}
          style={{
            background: "#2563eb",
            border: "none",
            color: "#ffffff",
            padding: "8px 14px",
            borderRadius: 7,
            fontSize: 12.5,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          + Kural Oluştur
        </button>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
        <AlarmKpi label="Kural" value={rules.length} icon="⚙" iconColor="#60a5fa" iconBg="#172554" />
        <AlarmKpi label="Kuruluş" value={orgs.length} icon="🏢" iconColor="#a1a1aa" iconBg="#27272a" />
        <AlarmKpi label="Devre dışı" value={rules.filter((r) => !r.enabled).length} icon="⏸" iconColor="#fb923c" iconBg="#431407" />
        <AlarmKpi label="Aktif Kural" value={rules.filter((r) => r.enabled).length} icon="✓" iconColor="#4ade80" iconBg="#14532d" />
      </div>

      {/* Search + Severity Filter */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={ruleSearch} onChange={(e) => setRuleSearch(e.target.value)} placeholder="Kural veya tür ara..." className="input-dark" style={{ flex: 1, minWidth: 220 }} />
        <select value={ruleSevFilter} onChange={(e) => setRuleSevFilter(e.target.value)} className="input-dark">
          <option value="all">Tüm Önem Dereceleri</option>
          <option value="Critical">Kritik</option>
          <option value="High">Yüksek</option>
          <option value="Warning">Uyarı</option>
        </select>
      </div>

      {/* Master-Detail: Left Types List + Right Rules Table */}
      <div style={{ display: "grid", gridTemplateColumns: "220px 1fr", gap: 14, alignItems: "start" }}>
        <div className="card" style={{ padding: 8, display: "flex", flexDirection: "column", gap: 4 }}>
          <button
            onClick={() => setRuleTypeFilter("all")}
            style={{
              textAlign: "left",
              padding: "9px 10px",
              borderRadius: 6,
              border: "none",
              background: ruleTypeFilter === "all" ? "#27272c" : "transparent",
              color: "#fafafa",
              cursor: "pointer"
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 600 }}>Tüm Türler</div>
            <div style={{ fontSize: 11, color: "#71717a" }}>{rules.length} kural</div>
          </button>
          {ruleTypesPresent.map((t) => {
            const cnt = rules.filter((r) => r.ruleType === t).length;
            return (
              <button
                key={t}
                onClick={() => setRuleTypeFilter(t)}
                style={{
                  textAlign: "left",
                  padding: "9px 10px",
                  borderRadius: 6,
                  border: "none",
                  background: ruleTypeFilter === t ? "#27272c" : "transparent",
                  color: "#d4d4d8",
                  cursor: "pointer"
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 600 }}>{ruleTypeLabel(t)}</div>
                <div style={{ fontSize: 11, color: "#71717a" }}>{cnt} kural</div>
              </button>
            );
          })}
        </div>

        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
                <th style={{ padding: 10 }}>Kural Adı</th>
                <th style={{ padding: 10 }}>Tür</th>
                <th style={{ padding: 10 }}>Hedef</th>
                <th style={{ padding: 10 }}>Önem Seviyesi</th>
                <th style={{ padding: 10 }}>Eşik Değeri</th>
                <th style={{ padding: 10 }}>Durum</th>
                <th style={{ padding: 10, textAlign: "right" }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filteredRules.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ padding: 26, textAlign: "center", color: "#71717a" }}>
                    Kural bulunamadı. Sağ üstten &quot;+ Kural Oluştur&quot; ile yeni kural ekleyebilirsiniz.
                  </td>
                </tr>
              ) : (
                filteredRules.map((r) => {
                  const st = severityBadgeStyle(r.severity);
                  return (
                    <tr key={r.id} style={{ borderBottom: "1px solid #242429" }}>
                      <td style={{ padding: 10, fontWeight: 600, color: "#fafafa" }}>{r.name}</td>
                      <td style={{ padding: 10, color: "#a1a1aa" }}>{ruleTypeLabel(r.ruleType)}</td>
                      <td style={{ padding: 10, color: "#d4d4d8" }}>Tüm Ajanlar</td>
                      <td style={{ padding: 10 }}>
                        <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 600, background: st.bg, color: st.color }}>{st.label}</span>
                      </td>
                      <td style={{ padding: 10, fontFamily: "monospace" }}>{r.threshold > 0 ? `${r.threshold}%` : "-"}</td>
                      <td style={{ padding: 10, color: r.enabled ? "#4ade80" : "#71717a", fontWeight: 600 }}>
                        {r.enabled ? "● Aktif" : "○ Pasif"}
                      </td>
                      <td style={{ padding: 10, textAlign: "right" }}>
                        <button onClick={() => deleteRule(r.id)} className="btn-dark" style={{ color: "#f87171", fontSize: 11, padding: "4px 8px" }}>
                          Sil
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AlarmKpi({ label, value, icon, iconColor, iconBg }: { label: string; value: number; icon: string; iconColor: string; iconBg: string }) {
  return (
    <div className="card" style={{ padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
      <div>
        <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{label}</div>
        <div style={{ fontSize: 22, fontWeight: 700, color: "#fafafa", marginTop: 4 }}>{value}</div>
      </div>
      <div style={{ width: 32, height: 32, borderRadius: 8, background: iconBg, color: iconColor, display: "flex", alignItems: "center", justifyContent: "center" }}>
        {icon}
      </div>
    </div>
  );
}

function MetricRow({ label, val, pct, color }: { label: string; val: string; pct: number; color: string }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, marginBottom: 3 }}>
        <span style={{ color: "#a1a1aa" }}>{label}</span>
        <span style={{ color: "#e4e4e7", fontWeight: 600 }}>{val}</span>
      </div>
      <div style={{ height: 4, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
        <div style={{ width: `${Math.min(100, pct)}%`, height: "100%", background: color }} />
      </div>
    </div>
  );
}

function FrequencySvg({ days }: { days: { label: string; total: number; crit: number; warn: number }[] }) {
  const w = 860;
  const h = 110;
  const padL = 28;
  const padR = 14;
  const padT = 10;
  const padB = 22;
  const maxV = Math.max(4, ...days.map((d) => d.total));
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const toPath = (vals: number[]) =>
    vals
      .map((v, i) => {
        const x = padL + (i / Math.max(1, vals.length - 1)) * plotW;
        const y = padT + plotH * (1 - v / maxV);
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} style={{ width: "100%", height: 120, display: "block" }}>
      {[0, 0.5, 1].map((f, i) => {
        const y = padT + plotH * (1 - f);
        return (
          <g key={i}>
            <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="#26262a" strokeDasharray="3 3" />
            <text x={padL - 6} y={y + 3} textAnchor="end" fill="#71717a" fontSize="9">{Math.round(maxV * f)}</text>
          </g>
        );
      })}
      <path d={toPath(days.map((d) => d.total))} fill="none" stroke="#3b82f6" strokeWidth="2" />
      <path d={toPath(days.map((d) => d.warn))} fill="none" stroke="#eab308" strokeWidth="1.6" />
      <path d={toPath(days.map((d) => d.crit))} fill="none" stroke="#ef4444" strokeWidth="1.6" />
      {days.map((d, i) => {
        const x = padL + (i / Math.max(1, days.length - 1)) * plotW;
        return (
          <text key={d.label} x={x} y={h - 5} textAnchor="middle" fill="#71717a" fontSize="9">
            {d.label}
          </text>
        );
      })}
    </svg>
  );
}
