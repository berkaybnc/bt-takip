"use client";

import React, { useEffect, useState } from "react";
import {
  AdvancedMonitoringSnapshot,
  AlertEvent,
  ComplianceReport,
  DeviceSummary
} from "../types/api";

type AgentTab = "overview" | "system" | "performance" | "network" | "software" | "security" | "assets";

const TABS: { id: AgentTab; label: string }[] = [
  { id: "overview", label: "Genel Bakış" },
  { id: "system", label: "Sistem" },
  { id: "performance", label: "Performans" },
  { id: "network", label: "Ağ" },
  { id: "software", label: "Yazılımlar" },
  { id: "security", label: "Güvenlik" },
  { id: "assets", label: "Varlıklar" }
];

export function AgentDetailView({
  apiBase,
  device,
  alerts,
  onBack,
  onRemoteConnect,
  onRefreshInventory
}: {
  apiBase: string;
  device: DeviceSummary;
  alerts: AlertEvent[];
  onBack: () => void;
  onRemoteConnect: (remoteId: string, hostname: string) => void;
  onRefreshInventory: (deviceId: string) => void;
}) {
  const [tab, setTab] = useState<AgentTab>("overview");
  const [monitoring, setMonitoring] = useState<AdvancedMonitoringSnapshot | null>(null);
  const [compliance, setCompliance] = useState<ComplianceReport | null>(null);
  const [swQuery, setSwQuery] = useState("");

  useEffect(() => {
    let active = true;
    const loadDetails = async () => {
      try {
        const [monRes, compRes] = await Promise.all([
          fetch(`${apiBase}/api/devices/${device.deviceId}/monitoring`),
          fetch(`${apiBase}/api/compliance/cve/${device.deviceId}`)
        ]);
        if (!active) return;
        if (monRes.ok) setMonitoring(await monRes.json());
        if (compRes.ok) setCompliance(await compRes.json());
      } catch {
        // Ignore transient fetch failure
      }
    };
    loadDetails();
    return () => {
      active = false;
    };
  }, [apiBase, device.deviceId]);

  const inv = device.latestInventory;
  const deviceAlerts = alerts.filter((a) => a.deviceId === device.deviceId || a.hostname === device.hostname);
  const softwareList = (inv?.installedSoftware ?? []).filter((s) =>
    s.name.toLowerCase().includes(swQuery.trim().toLowerCase())
  );

  return (
    <div>
      {/* Header & Breadcrumb */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a", marginBottom: 4 }}>
            Kontrol Paneli / Ajanlar / <span style={{ color: "#e4e4e7" }}>{device.hostname}</span>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700 }}>{device.hostname}</h1>
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "3px 9px",
                borderRadius: 999,
                background: device.isOnline ? "#14532d" : "#450a0a",
                color: device.isOnline ? "#4ade80" : "#f87171"
              }}
            >
              {device.isOnline ? "● Çevrimiçi" : "● Çevrimdışı"}
            </span>
          </div>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={onBack} className="btn-dark">← Listeye dön</button>
          <button onClick={() => onRefreshInventory(device.deviceId)} className="btn-dark">↻ Envanter Yenile</button>
          <button onClick={() => onRemoteConnect(device.remoteId, device.hostname)} className="btn-accent">
            📡 Desk ile Bağlan ({device.remoteId})
          </button>
        </div>
      </div>

      {/* 7 Tabs Strip */}
      <div style={{ display: "flex", gap: 6, borderBottom: "1px solid #2a2a2e", marginBottom: 18, overflowX: "auto" }}>
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            style={{
              background: "transparent",
              border: "none",
              borderBottom: tab === t.id ? "2px solid #e87a1e" : "2px solid transparent",
              color: tab === t.id ? "#fff" : "#a1a1aa",
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: tab === t.id ? 600 : 400,
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Genel Bakış */}
      {tab === "overview" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Ayrıntılar</h3>
            <DetailRow label="Bilgisayar Adı" value={device.hostname} />
            <DetailRow label="Kullanıcı Adı" value={device.activeUser} />
            <DetailRow label="İşletim Sistemi" value={`${device.osName} ${inv?.osVersion ?? ""}`} />
            <DetailRow label="OS Ürün Anahtarı" value={inv?.osProductKey ?? "-"} mono />
            <DetailRow label="Mimari" value={inv?.architecture ?? "-"} />
            <DetailRow label="Remote ID" value={device.remoteId} mono />
            <DetailRow label="Ajan UUID" value={device.deviceId} mono />
            <DetailRow label="Ajan Sürümü" value={`v${device.agentVersion}`} />
            <DetailRow label="Antivirus" value={device.antivirusStatus} />
            <DetailRow label="Son Görülme" value={new Date(device.lastSeenUtc).toLocaleString("tr-TR")} />
          </div>

          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Aktif Uyarılar ({deviceAlerts.length})</h3>
            {deviceAlerts.length === 0 ? (
              <p style={{ color: "#4ade80", fontSize: 13 }}>Bu cihazda aktif uyarı bulunmuyor.</p>
            ) : (
              deviceAlerts.map((a) => (
                <div key={a.id} style={{ padding: "8px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                  <strong style={{ color: a.severity === "Critical" ? "#f87171" : "#facc15" }}>[{a.severity}] {a.ruleName}</strong>
                  <div style={{ color: "#a1a1aa", fontSize: 12 }}>{a.message}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Sistem */}
      {tab === "system" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Donanım</h3>
            <DetailRow label="CPU Modeli" value={inv?.cpuModel ?? "-"} />
            <DetailRow label="Çekirdek Sayısı" value={inv ? `${inv.cpuCores}` : "-"} />
            <DetailRow label="Toplam RAM" value={inv ? `${(inv.totalRamMb / 1024).toFixed(1)} GB (${inv.totalRamMb} MB)` : "-"} />
            <DetailRow label="Anlık CPU / RAM / Disk" value={`%${device.cpuUsagePercent.toFixed(1)} / %${device.ramUsagePercent.toFixed(1)} / %${device.diskUsagePercent.toFixed(1)}`} />
            <DetailRow label="CPU Sıcaklığı" value={monitoring?.thermal.cpuTempCelsius ? `${monitoring.thermal.cpuTempCelsius} °C` : "Sensör verisi yok"} />
          </div>

          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Depolama &amp; S.M.A.R.T.</h3>
            {(inv?.disks ?? []).map((d) => (
              <div key={d.name} style={{ padding: "8px 0", borderBottom: "1px solid #27272a", fontSize: 13 }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <strong>{d.name} ({d.fileSystem})</strong>
                  <span>{d.freeGb.toFixed(1)} GB boş / {d.totalGb.toFixed(1)} GB</span>
                </div>
                <div style={{ height: 5, background: "#141417", borderRadius: 999, marginTop: 6, overflow: "hidden" }}>
                  <div style={{ width: `${d.usedPercent}%`, height: "100%", background: d.usedPercent > 85 ? "#ef4444" : "#22c55e" }} />
                </div>
              </div>
            ))}
            {monitoring && monitoring.smartDisks.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, color: "#71717a", marginBottom: 6 }}>S.M.A.R.T. Sağlığı</div>
                {monitoring.smartDisks.map((s) => (
                  <div key={s.driveName} style={{ fontSize: 12, color: "#d4d4d8", padding: "4px 0" }}>
                    {s.driveName} • <strong>{s.status}</strong> • Ömür: %{s.healthPercent} • Hatalı Sektör: {s.badSectors}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Performans */}
      {tab === "performance" && (
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>
            En Çok Bellek Kullanan Süreçler ({monitoring?.topProcesses.length ?? 0})
          </h3>
          {!monitoring || monitoring.topProcesses.length === 0 ? (
            <p style={{ color: "#71717a", fontSize: 13 }}>Henüz süreç verisi alınmadı (ajan 60 saniyede bir günceller).</p>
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
                {monitoring.topProcesses.map((p) => (
                  <tr key={p.pid} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 8, fontFamily: "monospace", color: "#a1a1aa" }}>{p.pid}</td>
                    <td style={{ padding: 8, fontWeight: 600 }}>{p.name}</td>
                    <td style={{ padding: 8 }}>{p.memoryMb.toFixed(1)} MB</td>
                    <td style={{ padding: 8, color: "#4ade80" }}>{p.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 4: Ağ */}
      {tab === "network" && (
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Ağ Arayüzleri &amp; IP Adresleri</h3>
          {(inv?.networkInterfaces ?? []).length === 0 ? (
            <p style={{ color: "#71717a", fontSize: 13 }}>Ağ arayüzü bilgisi bulunamadı.</p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 8 }}>Arayüz</th>
                  <th style={{ padding: 8 }}>IPv4 Adresi</th>
                  <th style={{ padding: 8 }}>MAC Adresi</th>
                  <th style={{ padding: 8 }}>Durum</th>
                </tr>
              </thead>
              <tbody>
                {(inv?.networkInterfaces ?? []).map((n, idx) => (
                  <tr key={idx} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 8, fontWeight: 600 }}>{n.name}</td>
                    <td style={{ padding: 8, fontFamily: "monospace", color: "#60a5fa" }}>{n.ipAddress}</td>
                    <td style={{ padding: 8, fontFamily: "monospace", color: "#a1a1aa" }}>{n.macAddress}</td>
                    <td style={{ padding: 8, color: "#4ade80" }}>{n.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB 5: Yazılımlar */}
      {tab === "software" && (
        <div className="card" style={{ padding: 18 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Yüklü Yazılımlar ({softwareList.length})</h3>
            <input
              type="text"
              value={swQuery}
              onChange={(e) => setSwQuery(e.target.value)}
              placeholder="Yazılım ara..."
              className="input-dark"
              style={{ width: 240 }}
            />
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 8 }}>Ad</th>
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

      {/* TAB 6: Güvenlik */}
      {tab === "security" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Uyumluluk &amp; CVSS Skoru</h3>
            {compliance ? (
              <>
                <div style={{ fontSize: 28, fontWeight: 700, color: compliance.complianceScore >= 75 ? "#4ade80" : "#f59e0b", marginBottom: 10 }}>
                  {compliance.complianceScore} / 100
                </div>
                <DetailRow label="Antivirus Uyumu" value={compliance.antivirusCompliant ? "✓ Uyumlu" : "✗ Uyumsuz"} />
                <DetailRow label="Firewall Uyumu" value={compliance.firewallCompliant ? "✓ Uyumlu" : "✗ Uyumsuz"} />
                <DetailRow label="CVE Bulgusu" value={`${compliance.cveFindings.length} adet`} />
              </>
            ) : (
              <p style={{ color: "#71717a", fontSize: 13 }}>Uyumluluk raporu yükleniyor...</p>
            )}
          </div>

          <div className="card" style={{ padding: 18 }}>
            <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>CVE Bulguları ({compliance?.cveFindings.length ?? 0})</h3>
            {!compliance || compliance.cveFindings.length === 0 ? (
              <p style={{ color: "#4ade80", fontSize: 13 }}>Bu cihazda bilinen CVE bulgusu tespit edilmedi.</p>
            ) : (
              compliance.cveFindings.map((c, idx) => (
                <div key={idx} style={{ padding: "8px 0", borderBottom: "1px solid #27272a", fontSize: 12.5 }}>
                  <strong style={{ color: "#f87171" }}>{c.cveId} [{c.severity}]</strong> — {c.softwareName}
                  <div style={{ color: "#a1a1aa" }}>{c.summary}</div>
                  <div style={{ color: "#60a5fa", marginTop: 2 }}>Öneri: {c.remediation}</div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 7: Varlıklar */}
      {tab === "assets" && (
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Güncelleme &amp; Varlık Özeti</h3>
          <DetailRow label="Güncelleme Servisi" value={monitoring?.updateStatus.serviceStatus ?? "-"} />
          <DetailRow label="Bekleyen Güncelleme" value={monitoring ? `${monitoring.updateStatus.pendingCount}` : "-"} />
          <DetailRow label="Yeniden Başlatma Gerekli" value={monitoring?.updateStatus.rebootRequired ? "Evet" : "Hayır"} />
          <DetailRow label="Son Kontrol" value={monitoring?.updateStatus.lastUpdateDate ?? "-"} />
        </div>
      )}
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
