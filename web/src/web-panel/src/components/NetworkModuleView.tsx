"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary } from "../types/api";

export type NetworkPageMode = "devices" | "credentials" | "profiles" | "blocking";

interface SnmpCred {
  id: string;
  name: string;
  version: string;
  communityString: string;
  isDefault: boolean;
  createdAtUtc: string;
}

interface BlockRule {
  id: string;
  name: string;
  description: string;
  ruleType: string;
  direction: string;
  targetValue: string;
  targetDeviceIds: string[];
  priority: number;
  enabled: boolean;
  createdAtUtc: string;
}

const BUILTIN_SNMP_PROFILES = [
  { name: "Generic Device", vendor: "Standard MIB-II", type: "Switch", metrics: ["CPU", "Bellek"] },
  { name: "Cisco IOS", vendor: "Cisco Systems", type: "Switch", metrics: ["CPU", "Bellek", "Sıcaklık"] },
  { name: "Cisco Nexus (NX-OS)", vendor: "Cisco Systems", type: "Switch", metrics: ["CPU", "Bellek", "Sıcaklık"] },
  { name: "FortiGate Firewall", vendor: "Fortinet", type: "Firewall", metrics: ["CPU", "Bellek", "Özel Metrik"] },
  { name: "MikroTik RouterOS", vendor: "MikroTik", type: "Router", metrics: ["CPU", "Bellek", "Sıcaklık"] },
  { name: "HP / Aruba ProCurve", vendor: "HPE Aruba", type: "Switch", metrics: ["CPU", "Bellek"] },
  { name: "Palo Alto Networks", vendor: "Palo Alto", type: "Firewall", metrics: ["CPU", "Bellek", "Özel Metrik"] },
  { name: "Sophos XG / SFOS", vendor: "Sophos", type: "Firewall", metrics: ["CPU", "Bellek", "Depolama"] },
  { name: "pfSense / OPNsense", vendor: "Netgate / Deciso", type: "Firewall", metrics: ["CPU", "Bellek"] },
  { name: "Check Point Firewall", vendor: "Check Point", type: "Firewall", metrics: ["CPU", "Bellek", "Sıcaklık"] },
  { name: "Synology NAS", vendor: "Synology", type: "NAS", metrics: ["CPU", "Bellek", "Sıcaklık", "Depolama"] },
  { name: "QNAP NAS", vendor: "QNAP", type: "NAS", metrics: ["CPU", "Bellek", "Sıcaklık", "Depolama"] },
  { name: "APC / Schneider UPS", vendor: "Schneider Electric", type: "UPS", metrics: ["Sıcaklık", "Özel Metrik"] },
  { name: "Eaton / MGE UPS", vendor: "Eaton", type: "UPS", metrics: ["Sıcaklık", "Özel Metrik"] },
  { name: "Linux / NET-SNMP", vendor: "Linux", type: "Server", metrics: ["CPU", "Bellek", "Depolama"] },
  { name: "Windows Server / SNMP", vendor: "Microsoft", type: "Server", metrics: ["CPU", "Bellek", "Depolama"] },
  { name: "VMware ESXi", vendor: "VMware", type: "Server", metrics: ["CPU", "Bellek", "Depolama"] },
  { name: "Dell iDRAC", vendor: "Dell", type: "Server", metrics: ["CPU", "Bellek", "Sıcaklık"] },
  { name: "HP / HPE iLO (ProLiant)", vendor: "HPE", type: "Server", metrics: ["CPU", "Bellek", "Sıcaklık"] },
  { name: "Hikvision Camera / NVR", vendor: "Hikvision", type: "Camera", metrics: ["CPU", "Depolama"] },
  { name: "Dahua Camera / NVR", vendor: "Dahua", type: "Camera", metrics: ["CPU", "Depolama"] },
  { name: "HP LaserJet / OfficeJet", vendor: "HP", type: "Printer", metrics: ["Özel Metrik"] },
  { name: "Kyocera / TASKalfa", vendor: "Kyocera", type: "Printer", metrics: ["Özel Metrik"] },
  { name: "TP-Link Enterprise (Omada)", vendor: "TP-Link", type: "AccessPoint", metrics: ["CPU", "Bellek"] },
  { name: "Zyxel", vendor: "Zyxel", type: "Router", metrics: ["CPU", "Bellek"] },
  { name: "Netgear", vendor: "Netgear", type: "Switch", metrics: ["CPU", "Bellek"] },
  { name: "D-Link", vendor: "D-Link", type: "Switch", metrics: ["CPU", "Bellek"] },
  { name: "Arista Networks", vendor: "Arista", type: "Switch", metrics: ["CPU", "Bellek", "Sıcaklık"] }
];

const PROFILE_CATS = ["Tümü", "Switch", "Router", "Firewall", "Server", "Camera", "Printer", "UPS", "NAS", "AccessPoint"];

export function NetworkModuleView({
  apiBase,
  mode,
  devices,
  isSuperAdmin,
  companyFilter,
  onReload
}: {
  apiBase: string;
  mode: NetworkPageMode;
  devices: DeviceSummary[];
  isSuperAdmin: boolean;
  companyFilter: string;
  onReload: () => void;
}) {
  const [devTab, setDevTab] = useState<"all" | "pending" | "scanners">("all");
  const [scannerAgentId, setScannerAgentId] = useState("");
  const [search, setSearch] = useState("");
  const [profileCat, setProfileCat] = useState("Tümü");

  // SNMP Credentials
  const [creds, setCreds] = useState<SnmpCred[]>([]);
  const [showCredModal, setShowCredModal] = useState(false);
  const [credName, setCredName] = useState("");
  const [credVersion, setCredVersion] = useState("SNMPv2c");
  const [credCommunity, setCredCommunity] = useState("public");
  const [credDefault, setCredDefault] = useState(false);

  // Blocking Rules
  const [blockTab, setBlockTab] = useState<"rules" | "logs">("rules");
  const [rules, setRules] = useState<BlockRule[]>([]);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [blkName, setBlkName] = useState("");
  const [blkDesc, setBlkDesc] = useState("");
  const [blkType, setBlkType] = useState("IP Engelleme");
  const [blkDir, setBlkDir] = useState("Giden");
  const [blkTarget, setBlkTarget] = useState("");
  const [blkPriority, setBlkPriority] = useState(0);
  const [blkDeviceIds, setBlkDeviceIds] = useState<string[]>([]);

  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";

  const loadSnmp = async () => {
    const r = await authFetch(`${apiBase}/api/network/snmp-credentials${scopeQs}`);
    if (r.ok) setCreds(await r.json());
  };
  const loadBlock = async () => {
    const r = await authFetch(`${apiBase}/api/network/block-rules${scopeQs}`);
    if (r.ok) setRules(await r.json());
  };

  useEffect(() => {
    if (mode === "credentials") loadSnmp();
    if (mode === "blocking") loadBlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, mode, scopeQs]);

  // Extract discovered gateways/routers from connected agents' real network interfaces
  const discoveredGateways = Array.from(
    new Map(
      devices
        .flatMap((d) =>
          (d.latestInventory?.networkInterfaces ?? [])
            .filter((n) => n.status.toLowerCase() === "up" && n.gatewayIp && n.gatewayIp !== "-")
            .map((n) => [
              n.gatewayIp,
              {
                ip: n.gatewayIp,
                dns: n.dnsServers || "-",
                seenBy: d.hostname,
                type: "Router / Gateway",
                online: d.isOnline
              }
            ])
        )
    ).values()
  );

  // ===================== 1. CİHAZ LİSTESİ =====================
  if (mode === "devices") {
    const filtered = discoveredGateways.filter(
      (g) => !search.trim() || `${g.ip} ${g.seenBy} ${g.dns}`.toLowerCase().includes(search.toLowerCase())
    );
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Ağ Cihazları</div>
            <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Ağ Cihazları</h1>
          </div>
          <button onClick={onReload} className="btn-dark">↻ Yenile</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
          <NetKpi label="Toplam Cihaz" value={discoveredGateways.length} />
          <NetKpi label="Çevrimiçi" value={discoveredGateways.filter((g) => g.online).length} color="#4ade80" />
          <NetKpi label="Çevrimdışı" value={discoveredGateways.filter((g) => !g.online).length} color="#a1a1aa" />
          <NetKpi label="Onay Bekleyen" value={0} color="#f59e0b" />
        </div>

        <div style={{ display: "flex", gap: 14, borderBottom: "1px solid #26262a" }}>
          {([
            { id: "all", label: `Tüm Cihazlar (${discoveredGateways.length})` },
            { id: "pending", label: "Onay Bekleyen (0)" },
            { id: "scanners", label: "Tarayıcı Ajanlar" }
          ] as const).map((t) => (
            <button
              key={t.id}
              onClick={() => setDevTab(t.id)}
              style={{
                background: "transparent",
                border: "none",
                borderBottom: devTab === t.id ? "2px solid #3b82f6" : "2px solid transparent",
                color: devTab === t.id ? "#fafafa" : "#a1a1aa",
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

        {devTab === "scanners" ? (
          <div className="card" style={{ padding: 16, display: "grid", gap: 12 }}>
            <select value={scannerAgentId} onChange={(e) => setScannerAgentId(e.target.value)} className="input-dark" style={{ maxWidth: 320 }}>
              <option value="">Bir ajan seçin...</option>
              {devices.map((d) => (
                <option key={d.deviceId} value={d.deviceId}>{d.hostname} ({d.isOnline ? "Çevrimiçi" : "Çevrimdışı"})</option>
              ))}
            </select>
            <div style={{ fontSize: 13, color: "#a1a1aa" }}>
              {scannerAgentId ? "Seçili ajan yerel alt ağı keşfetmek için hazır." : "Tarama yapılandırması için bir ajan seçin."}
            </div>
          </div>
        ) : devTab === "pending" ? (
          <div className="card" style={{ padding: 26, textAlign: "center", color: "#71717a", fontSize: 13 }}>Onay bekleyen ağ cihazı yok.</div>
        ) : (
          <div className="card" style={{ padding: 16 }}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="IP, hostname veya MAC ile ara..." className="input-dark" style={{ width: 260, marginBottom: 12 }} />
            {filtered.length === 0 ? (
              <div style={{ padding: 20, textAlign: "center", color: "#71717a", fontSize: 13 }}>Cihaz bulunamadı.</div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                    <th style={{ padding: 9 }}>IP Adresi (Gateway)</th>
                    <th style={{ padding: 9 }}>Tip</th>
                    <th style={{ padding: 9 }}>DNS</th>
                    <th style={{ padding: 9 }}>Tespit Eden Ajan</th>
                    <th style={{ padding: 9 }}>Durum</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((g) => (
                    <tr key={g.ip} style={{ borderBottom: "1px solid #242429" }}>
                      <td style={{ padding: 9, fontFamily: "monospace", color: "#60a5fa", fontWeight: 600 }}>{g.ip}</td>
                      <td style={{ padding: 9 }}>{g.type}</td>
                      <td style={{ padding: 9, fontFamily: "monospace", color: "#a1a1aa" }}>{g.dns}</td>
                      <td style={{ padding: 9 }}>{g.seenBy}</td>
                      <td style={{ padding: 9, color: g.online ? "#4ade80" : "#71717a" }}>{g.online ? "● Çevrimiçi" : "○ Çevrimdışı"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    );
  }

  // ===================== 2. SNMP KİMLİK BİLGİLERİ =====================
  if (mode === "credentials") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Ağ Cihazları &gt; SNMP Kimlik Bilgileri</div>
            <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>SNMP Kimlik Bilgileri</h1>
          </div>
          <button onClick={() => setShowCredModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Kimlik Ekle
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 10 }}>
          <NetKpi label="Toplam" value={creds.length} />
          <NetKpi label="V1/V2c" value={creds.filter((c) => c.version !== "SNMPv3").length} color="#60a5fa" />
          <NetKpi label="V3" value={creds.filter((c) => c.version === "SNMPv3").length} color="#c084fc" />
          <NetKpi label="Varsayılan" value={creds.filter((c) => c.isDefault).length} color="#4ade80" />
        </div>

        <div className="card" style={{ padding: 16 }}>
          {creds.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: "#71717a", fontSize: 13 }}>
              SNMP kimlik bilgisi bulunamadı. Başlamak için bir tane ekleyin.
            </div>
          ) : (
            creds.map((c) => (
              <div key={c.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <div>
                  <strong style={{ color: "#fafafa" }}>{c.name}</strong>{" "}
                  <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 6, background: "#1e293b", color: "#93c5fd" }}>{c.version}</span>
                  {c.isDefault && <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 6, background: "#14532d", color: "#4ade80", marginLeft: 6 }}>Varsayılan</span>}
                </div>
                <button
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/network/snmp-credentials/${c.id}`, { method: "DELETE" });
                    loadSnmp();
                  }}
                  className="btn-dark"
                  style={{ color: "#f87171", fontSize: 11.5 }}
                >
                  Sil
                </button>
              </div>
            ))
          )}
        </div>

        {showCredModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Kimlik Ekle</h3>
              <input value={credName} onChange={(e) => setCredName(e.target.value)} placeholder="Ad *" className="input-dark" />
              <select value={credVersion} onChange={(e) => setCredVersion(e.target.value)} className="input-dark">
                <option value="SNMPv2c">SNMPv2c</option>
                <option value="SNMPv1">SNMPv1</option>
                <option value="SNMPv3">SNMPv3</option>
              </select>
              <input value={credCommunity} onChange={(e) => setCredCommunity(e.target.value)} placeholder="Community String" className="input-dark" />
              <label style={{ display: "flex", gap: 8, fontSize: 12.5, cursor: "pointer" }}>
                <input type="checkbox" checked={credDefault} onChange={(e) => setCredDefault(e.target.checked)} />
                Varsayılan Olarak Ayarla
              </label>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowCredModal(false)} className="btn-dark">İptal</button>
                <button
                  onClick={async () => {
                    if (!credName.trim()) return;
                    await authFetch(`${apiBase}/api/network/snmp-credentials${scopeQs}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: credName.trim(), version: credVersion, communityString: credCommunity, isDefault: credDefault })
                    });
                    setCredName("");
                    setShowCredModal(false);
                    loadSnmp();
                  }}
                  className="btn-accent"
                >
                  Kaydet
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 3. SNMP PROFİLLERİ =====================
  if (mode === "profiles") {
    const filtered = BUILTIN_SNMP_PROFILES.filter(
      (p) =>
        (profileCat === "Tümü" || p.type === profileCat) &&
        (!search.trim() || `${p.name} ${p.vendor} ${p.type}`.toLowerCase().includes(search.toLowerCase()))
    );
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Ağ Cihazları &gt; SNMP Profilleri</div>
          <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>SNMP Profilleri</h1>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
          <NetKpi label="Toplam" value={BUILTIN_SNMP_PROFILES.length} />
          <NetKpi label="Yerleşik" value={BUILTIN_SNMP_PROFILES.length} color="#60a5fa" />
          <NetKpi label="Özel" value={0} />
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Profil veya üretici ara..." className="input-dark" style={{ width: 240 }} />
          {PROFILE_CATS.map((c) => (
            <button key={c} onClick={() => setProfileCat(c)} className="btn-dark" style={{ fontSize: 11.5, padding: "5px 9px", borderColor: profileCat === c ? "#3b82f6" : "#2e2e33" }}>
              {c}
            </button>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 10 }}>
          {filtered.map((p) => (
            <div key={p.name} className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 6 }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700, color: "#fafafa" }}>{p.name}</div>
                  <div style={{ fontSize: 11.5, color: "#71717a" }}>{p.vendor}</div>
                </div>
                <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 6, background: "#1e293b", color: "#93c5fd" }}>Yerleşik</span>
              </div>
              <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
                <span style={{ fontSize: 10.5, padding: "2px 7px", borderRadius: 5, background: "#27272a", color: "#fb923c" }}>{p.type}</span>
                {p.metrics.map((m) => (
                  <span key={m} style={{ fontSize: 10.5, padding: "2px 6px", borderRadius: 5, background: "#141417", color: "#a1a1aa" }}>{m}</span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ===================== 4. AĞ ENGELLEME =====================
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Ağ Cihazları &gt; Ağ Engelleme</div>
          <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Ağ Engelleme</h1>
        </div>
        <button onClick={() => setShowBlockModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          + Kural Oluştur
        </button>
      </div>

      <div style={{ display: "flex", gap: 14, borderBottom: "1px solid #26262a" }}>
        <button onClick={() => setBlockTab("rules")} style={{ background: "transparent", border: "none", borderBottom: blockTab === "rules" ? "2px solid #3b82f6" : "2px solid transparent", color: blockTab === "rules" ? "#fafafa" : "#a1a1aa", padding: "8px 4px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          Kurallar ({rules.length})
        </button>
        <button onClick={() => setBlockTab("logs")} style={{ background: "transparent", border: "none", borderBottom: blockTab === "logs" ? "2px solid #3b82f6" : "2px solid transparent", color: blockTab === "logs" ? "#fafafa" : "#a1a1aa", padding: "8px 4px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          Kayıtlar (0)
        </button>
      </div>

      <div className="card" style={{ padding: 16 }}>
        {blockTab === "logs" ? (
          <div style={{ textAlign: "center", padding: 24, color: "#71717a", fontSize: 13 }}>Engelleme kaydı bulunamadı.</div>
        ) : rules.length === 0 ? (
          <div style={{ textAlign: "center", padding: 24, color: "#71717a", fontSize: 13 }}>Tanımlı engelleme kuralı yok.</div>
        ) : (
          rules.map((r) => (
            <div key={r.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <div>
                <strong style={{ color: "#fafafa" }}>{r.name}</strong> — <code>{r.targetValue}</code>{" "}
                <span style={{ fontSize: 11, color: "#a1a1aa" }}>({r.ruleType} • {r.direction})</span>
              </div>
              <button
                onClick={async () => {
                  await authFetch(`${apiBase}/api/network/block-rules/${r.id}`, { method: "DELETE" });
                  loadBlock();
                }}
                className="btn-dark"
                style={{ color: "#f87171", fontSize: 11.5 }}
              >
                Sil
              </button>
            </div>
          ))
        )}
      </div>

      {showBlockModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 480, padding: 20, display: "grid", gap: 11 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Kural Oluştur</h3>
            <input value={blkName} onChange={(e) => setBlkName(e.target.value)} placeholder="Kural Adı *" className="input-dark" />
            <textarea value={blkDesc} onChange={(e) => setBlkDesc(e.target.value)} placeholder="Açıklama girin (opsiyonel)" rows={2} className="input-dark" />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <select value={blkType} onChange={(e) => setBlkType(e.target.value)} className="input-dark">
                <option value="IP Engelleme">IP Engelleme</option>
                <option value="Port Engelleme">Port Engelleme</option>
                <option value="Domain Engelleme">Domain Engelleme</option>
              </select>
              <select value={blkDir} onChange={(e) => setBlkDir(e.target.value)} className="input-dark">
                <option value="Giden">Giden</option>
                <option value="Gelen">Gelen</option>
                <option value="Her İki Yön">Her İki Yön</option>
              </select>
            </div>
            <input value={blkTarget} onChange={(e) => setBlkTarget(e.target.value)} placeholder="IP Adresi / Hedef *" className="input-dark" />
            <div style={{ padding: 10, borderRadius: 7, background: "rgba(180,83,9,0.2)", border: "1px solid rgba(245,158,11,0.4)", fontSize: 11.5, color: "#fcd34d" }}>
              ⚠ Hedef ajan seçilmezse bu kural organizasyondaki TÜM ajanlara uygulanır.
            </div>
            <div style={{ maxHeight: 120, overflowY: "auto", display: "grid", gap: 4 }}>
              {devices.map((d) => (
                <label key={d.deviceId} style={{ display: "flex", gap: 8, fontSize: 12, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={blkDeviceIds.includes(d.deviceId)}
                    onChange={(e) =>
                      setBlkDeviceIds((prev) => (e.target.checked ? [...prev, d.deviceId] : prev.filter((x) => x !== d.deviceId)))
                    }
                  />
                  <span>{d.hostname} ({d.isOnline ? "Çevrimiçi" : "Çevrimdışı"})</span>
                </label>
              ))}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 12, color: "#a1a1aa" }}>Öncelik:</span>
              <input type="number" value={blkPriority} onChange={(e) => setBlkPriority(Number(e.target.value))} className="input-dark" style={{ width: 90 }} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setShowBlockModal(false)} className="btn-dark">İptal</button>
              <button
                disabled={!blkName.trim() || !blkTarget.trim()}
                onClick={async () => {
                  await authFetch(`${apiBase}/api/network/block-rules${scopeQs}`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      name: blkName.trim(),
                      description: blkDesc.trim(),
                      ruleType: blkType,
                      direction: blkDir,
                      targetValue: blkTarget.trim(),
                      targetDeviceIds: blkDeviceIds,
                      priority: blkPriority
                    })
                  });
                  setBlkName("");
                  setBlkTarget("");
                  setShowBlockModal(false);
                  loadBlock();
                }}
                className="btn-accent"
              >
                Kural Oluştur
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function NetKpi({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
