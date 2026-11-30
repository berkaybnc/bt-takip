"use client";

import React, { useState } from "react";
import { authFetch } from "../lib/authFetch";
import { AlertEvent, AlertRule, ComplianceReport, DeviceSummary, SecurityEvent } from "../types/api";

export function AlarmsView({
  apiBase,
  alerts,
  rules,
  initialTab = "list",
  onReload
}: {
  apiBase: string;
  alerts: AlertEvent[];
  rules: AlertRule[];
  initialTab?: "list" | "rules";
  onReload: () => void;
}) {
  const [subTab, setSubTab] = useState<"list" | "rules">(initialTab);
  const [sevFilter, setSevFilter] = useState("all");
  const [showCreate, setShowCreate] = useState(false);

  // Rule creation form
  const [name, setName] = useState("");
  const [ruleType, setRuleType] = useState("CpuUsage");
  const [threshold, setThreshold] = useState("85");
  const [severity, setSeverity] = useState("Critical");
  const [webhookUrl, setWebhookUrl] = useState("");

  const createRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await authFetch(`${apiBase}/api/alert-rules`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        ruleType,
        threshold: Number(threshold) || 0,
        severity,
        enabled: true,
        webhookUrl: webhookUrl.trim() || null
      })
    });
    setName("");
    setWebhookUrl("");
    setShowCreate(false);
    onReload();
  };

  const deleteRule = async (id: string) => {
    await authFetch(`${apiBase}/api/alert-rules/${id}`, { method: "DELETE" });
    onReload();
  };

  const criticalCount = alerts.filter((a) => a.severity === "Critical").length;
  const warningCount = alerts.filter((a) => a.severity === "Warning").length;
  const filteredAlerts = alerts.filter((a) => sevFilter === "all" || a.severity === sevFilter);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Alarmlar</div>
          <h1 style={{ margin: "4px 0 0", fontSize: 22 }}>Alarm Paneli &amp; Kuralları</h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setSubTab("list")} className="btn-dark" style={{ borderColor: subTab === "list" ? "#e87a1e" : "#323238" }}>
            Alarm Listesi ({alerts.length})
          </button>
          <button onClick={() => setSubTab("rules")} className="btn-dark" style={{ borderColor: subTab === "rules" ? "#e87a1e" : "#323238" }}>
            Alarm Kuralları ({rules.length})
          </button>
          <button onClick={() => { setSubTab("rules"); setShowCreate((v) => !v); }} className="btn-accent">
            + Kural Oluştur
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12, marginBottom: 16 }}>
        <StatBox label="Toplam Alarm" value={`${alerts.length}`} />
        <StatBox label="Kritik" value={`${criticalCount}`} color="#f87171" />
        <StatBox label="Uyarı" value={`${warningCount}`} color="#facc15" />
        <StatBox label="Aktif Kural" value={`${rules.filter((r) => r.enabled).length} / ${rules.length}`} color="#4ade80" />
      </div>

      {showCreate && (
        <form onSubmit={createRule} className="card" style={{ padding: 16, marginBottom: 16, display: "grid", gap: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 14 }}>Yeni Alarm Kuralı</div>
          <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 0.7fr 0.8fr 1.5fr", gap: 8 }}>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kural Adı (örn. Yüksek RAM)" className="input-dark" required />
            <select value={ruleType} onChange={(e) => setRuleType(e.target.value)} className="input-dark">
              <option value="CpuUsage">CPU Kullanımı (%)</option>
              <option value="RamUsage">Bellek Kullanımı (%)</option>
              <option value="DiskUsage">Disk Doluluğu (%)</option>
              <option value="AntivirusOff">Antivirus Kapalı</option>
              <option value="FirewallOff">Firewall Kapalı</option>
              <option value="IpChanged">IP Değişimi</option>
              <option value="SoftwareChanged">Yazılım Değişikliği</option>
              <option value="SecurityRule">Güvenlik İhlali</option>
            </select>
            <input type="number" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="Eşik %" className="input-dark" />
            <select value={severity} onChange={(e) => setSeverity(e.target.value)} className="input-dark">
              <option value="Info">Bilgi</option>
              <option value="Warning">Uyarı</option>
              <option value="Critical">Kritik</option>
            </select>
            <input value={webhookUrl} onChange={(e) => setWebhookUrl(e.target.value)} placeholder="Webhook URL (opsiyonel)" className="input-dark" />
          </div>
          <div>
            <button type="submit" className="btn-accent">Kuralı Kaydet</button>
          </div>
        </form>
      )}

      {subTab === "list" ? (
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            {["all", "Critical", "Warning", "Info"].map((s) => (
              <button key={s} onClick={() => setSevFilter(s)} className="btn-dark" style={{ borderColor: sevFilter === s ? "#e87a1e" : "#323238" }}>
                {s === "all" ? "Tümü" : s}
              </button>
            ))}
          </div>
          {filteredAlerts.length === 0 ? (
            <p style={{ color: "#71717a", fontSize: 13 }}>Bu filtrede alarm kaydı bulunmuyor.</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 9 }}>Önem</th>
                  <th style={{ padding: 9 }}>Ajan</th>
                  <th style={{ padding: 9 }}>Kural</th>
                  <th style={{ padding: 9 }}>Mesaj</th>
                  <th style={{ padding: 9 }}>Zaman</th>
                </tr>
              </thead>
              <tbody>
                {filteredAlerts.map((a) => (
                  <tr key={a.id} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 9 }}>
                      <span style={{ padding: "2px 8px", borderRadius: 6, fontSize: 11, fontWeight: 600, background: a.severity === "Critical" ? "#450a0a" : "#422006", color: a.severity === "Critical" ? "#f87171" : "#facc15" }}>
                        {a.severity}
                      </span>
                    </td>
                    <td style={{ padding: 9, fontWeight: 600 }}>{a.hostname}</td>
                    <td style={{ padding: 9 }}>{a.ruleName}</td>
                    <td style={{ padding: 9, color: "#a1a1aa" }}>{a.message}</td>
                    <td style={{ padding: 9, fontSize: 12, color: "#71717a" }}>{new Date(a.createdAtUtc).toLocaleString("tr-TR")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 10 }}>Kural Adı</th>
                <th style={{ padding: 10 }}>Tip</th>
                <th style={{ padding: 10 }}>Eşik</th>
                <th style={{ padding: 10 }}>Önem</th>
                <th style={{ padding: 10 }}>Webhook</th>
                <th style={{ padding: 10 }}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 10, fontWeight: 600 }}>{r.name}</td>
                  <td style={{ padding: 10, fontFamily: "monospace", color: "#60a5fa" }}>{r.ruleType}</td>
                  <td style={{ padding: 10 }}>{r.threshold > 0 ? `≥ %${r.threshold}` : "Olay Bazlı"}</td>
                  <td style={{ padding: 10 }}>{r.severity}</td>
                  <td style={{ padding: 10, color: "#71717a", fontSize: 12 }}>{r.webhookUrl || "-"}</td>
                  <td style={{ padding: 10 }}>
                    <button onClick={() => deleteRule(r.id)} className="btn-dark" style={{ color: "#f87171" }}>Sil</button>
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

export function SecurityComplianceView({
  apiBase,
  devices,
  securityEvents
}: {
  apiBase: string;
  devices: DeviceSummary[];
  securityEvents: SecurityEvent[];
}) {
  const [reports, setReports] = useState<ComplianceReport[]>([]);
  const [scanning, setScanning] = useState(false);

  const scanAll = async () => {
    setScanning(true);
    try {
      const results = await Promise.all(
        devices.map(async (d) => {
          const r = await authFetch(`${apiBase}/api/compliance/cve/${d.deviceId}`);
          return r.ok ? ((await r.json()) as ComplianceReport) : null;
        })
      );
      setReports(results.filter((x): x is ComplianceReport => x !== null));
    } finally {
      setScanning(false);
    }
  };

  const avgScore = reports.length ? Math.round(reports.reduce((s, r) => s + r.complianceScore, 0) / reports.length) : 0;
  const totalCves = reports.reduce((s, r) => s + r.cveFindings.length, 0);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Güvenlik &amp; Uyumluluk</div>
          <h1 style={{ margin: "4px 0 0", fontSize: 22 }}>Güvenlik İzleme, Uyumluluk &amp; CVSS</h1>
        </div>
        <button onClick={scanAll} disabled={scanning || devices.length === 0} className="btn-accent">
          {scanning ? "Taranıyor..." : `🛡 Tüm Cihazları Tara (${devices.length})`}
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12, marginBottom: 16 }}>
        <StatBox label="Taranan Ajanlar" value={`${reports.length} / ${devices.length}`} />
        <StatBox label="Ortalama Uyum Puanı" value={reports.length ? `${avgScore} / 100` : "-"} color="#4ade80" />
        <StatBox label="Toplam CVE Zafiyeti" value={`${totalCves}`} color={totalCves > 0 ? "#f87171" : "#4ade80"} />
        <StatBox label="12 Güvenlik Kuralı Bulgusu" value={`${securityEvents.length}`} color={securityEvents.length > 0 ? "#f59e0b" : "#4ade80"} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Cihaz Bazlı Uyumluluk &amp; CVE Raporları</h3>
          {reports.length === 0 ? (
            <p style={{ color: "#71717a", fontSize: 13 }}>Sağ üstteki &quot;Tüm Cihazları Tara&quot; butonuna basarak canlı CVE ve uyumluluk taraması başlatın.</p>
          ) : (
            reports.map((r) => (
              <div key={r.deviceId} style={{ padding: "10px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong>{r.hostname}</strong>
                  <span style={{ fontWeight: 700, color: r.complianceScore >= 75 ? "#4ade80" : "#f59e0b" }}>
                    {r.complianceScore} / 100
                  </span>
                </div>
                <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>
                  AV: {r.antivirusCompliant ? "✓" : "✗"} • Firewall: {r.firewallCompliant ? "✓" : "✗"} • CVE: {r.cveFindings.length}
                </div>
                {r.cveFindings.map((c, idx) => (
                  <div key={idx} style={{ fontSize: 11.5, color: "#f87171", marginTop: 4 }}>
                    • {c.cveId} [{c.severity}] — {c.softwareName}: {c.remediation}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>12 Güvenlik Kuralı Canlı Olayları ({securityEvents.length})</h3>
          {securityEvents.length === 0 ? (
            <p style={{ color: "#4ade80", fontSize: 13 }}>✓ Tüm 12 güvenlik kuralı aktif ve temiz.</p>
          ) : (
            securityEvents.map((ev) => (
              <div key={ev.id} style={{ padding: "8px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                <strong style={{ color: "#f87171" }}>[{ev.severity}] {ev.hostname}</strong> — {ev.ruleName}
                <div style={{ fontSize: 12, color: "#a1a1aa" }}>{ev.details}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function StatBox({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: "#71717a" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
