"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { downloadExcelTable } from "../lib/excelExport";
import { DeviceSummary } from "../types/api";

export type NetworkPageMode = "devices" | "credentials" | "profiles" | "blocking";

interface MonitoredNetDevice {
  id: string;
  scopeKey: string;
  name: string;
  deviceType: string; // QNAP | NAS | Firewall | Switch | Yazıcı | Diğer
  vendor: string;
  ipAddress: string;
  port: number;
  community: string;
  snmpVersion: string;
  scannerDeviceId: string;
  location: string;
  notes: string;
  isOnline: boolean;
  snmpResponding: boolean;
  pingMs: number;
  sysName: string;
  sysDescr: string;
  sysLocation: string;
  uptimeFormatted: string;
  cpuPercent?: number | null;
  memoryPercent?: number | null;
  temperatureC?: number | null;
  portSummary: string;
  storageSummary: string;
  diskHealthSummary: string;
  tonerSummary: string;
  pageCount?: number | null;
  activeSessions?: number | null;
  statusMessage: string;
  lastPolledAtUtc?: string | null;
  createdAtUtc: string;
}

const NET_DEVICE_TYPES = ["QNAP", "NAS", "Firewall", "Switch", "Yazıcı", "Diğer"] as const;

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
  const [devTab, setDevTab] = useState<"all" | "QNAP" | "NAS" | "Firewall" | "Switch" | "Yazıcı" | "Diğer" | "gateways">("all");
  const [search, setSearch] = useState("");
  const [profileCat, setProfileCat] = useState("Tümü");

  // Monitored Network Devices (QNAP / NAS / Firewall / Switch / Printer)
  const [monitored, setMonitored] = useState<MonitoredNetDevice[]>([]);
  const [selectedNetDev, setSelectedNetDev] = useState<MonitoredNetDevice | null>(null);
  const [pollingNow, setPollingNow] = useState(false);
  const [netToast, setNetToast] = useState("");
  const [showAddNetModal, setShowAddNetModal] = useState(false);
  const [ndName, setNdName] = useState("");
  const [ndType, setNdType] = useState<string>("QNAP");
  const [ndVendor, setNdVendor] = useState("");
  const [ndIp, setNdIp] = useState("");
  const [ndPort, setNdPort] = useState(161);
  const [ndCommunity, setNdCommunity] = useState("public");
  const [ndScannerId, setNdScannerId] = useState("");
  const [ndLocation, setNdLocation] = useState("");
  const [ndNotes, setNdNotes] = useState("");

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

  const flashNet = (msg: string) => {
    setNetToast(msg);
    setTimeout(() => setNetToast(""), 3500);
  };

  const loadMonitored = async () => {
    const r = await authFetch(`${apiBase}/api/network/monitored-devices${scopeQs}`);
    if (r.ok) {
      const list: MonitoredNetDevice[] = await r.json();
      setMonitored(list);
      setSelectedNetDev((prev) => (prev ? list.find((x) => x.id === prev.id) ?? null : null));
    }
  };
  const loadSnmp = async () => {
    const r = await authFetch(`${apiBase}/api/network/snmp-credentials${scopeQs}`);
    if (r.ok) setCreds(await r.json());
  };
  const loadBlock = async () => {
    const r = await authFetch(`${apiBase}/api/network/block-rules${scopeQs}`);
    if (r.ok) setRules(await r.json());
  };

  useEffect(() => {
    if (mode === "devices") {
      loadMonitored();
      loadSnmp();
    }
    if (mode === "credentials") loadSnmp();
    if (mode === "blocking") loadBlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, mode, scopeQs]);

  const triggerSnmpPoll = async (id?: string) => {
    setPollingNow(true);
    try {
      const sep = scopeQs ? "&" : "?";
      const url = `${apiBase}/api/network/monitored-devices/poll${scopeQs}${id ? `${sep}id=${encodeURIComponent(id)}` : ""}`;
      const r = await authFetch(url, { method: "POST" });
      if (r.ok) {
        const res = await r.json();
        flashNet(`SNMP tarama komutu gönderildi (${res.dispatched}/${res.total} cihaz). Sonuçlar güncelleniyor...`);
        setTimeout(() => {
          loadMonitored();
          setPollingNow(false);
        }, 3500);
        return;
      }
    } catch { }
    setPollingNow(false);
  };

  const exportNetworkDevicesExcel = () => {
    const headers = [
      "Cihaz Adı",
      "Tür",
      "Marka / Model",
      "IP Adresi",
      "Durum",
      "SNMP Durumu",
      "Ping (ms)",
      "Uptime",
      "CPU (%)",
      "RAM (%)",
      "Sıcaklık (°C)",
      "Port Özeti",
      "Depolama / Volume",
      "Disk / RAID Sağlığı",
      "Toner Seviyeleri",
      "Toplam Sayfa",
      "Aktif Oturum",
      "Lokasyon",
      "Tarayıcı Ajan",
      "Sistem Açıklaması (sysDescr)",
      "Notlar",
      "Son Tarama"
    ];
    const rows = monitored.map((m) => {
      const scanner = devices.find((d) => d.deviceId === m.scannerDeviceId);
      return [
        m.name,
        m.deviceType,
        m.vendor || m.sysName || "-",
        `${m.ipAddress}:${m.port}`,
        m.isOnline ? "Çevrimiçi" : "Çevrimdışı",
        m.snmpResponding ? "SNMP Aktif" : m.statusMessage || "Yanıt Yok",
        m.pingMs > 0 ? m.pingMs.toFixed(0) : "-",
        m.uptimeFormatted || "-",
        m.cpuPercent != null ? `${m.cpuPercent}%` : "-",
        m.memoryPercent != null ? `${m.memoryPercent}%` : "-",
        m.temperatureC != null ? `${m.temperatureC}°C` : "-",
        m.portSummary || "-",
        m.storageSummary || "-",
        m.diskHealthSummary || "-",
        m.tonerSummary || "-",
        m.pageCount != null ? m.pageCount : "-",
        m.activeSessions != null ? m.activeSessions : "-",
        m.location || m.sysLocation || "-",
        scanner ? scanner.hostname : m.scannerDeviceId || "Otomatik",
        m.sysDescr || "-",
        m.notes || "-",
        m.lastPolledAtUtc ? new Date(m.lastPolledAtUtc).toLocaleString("tr-TR") : "-"
      ];
    });
    downloadExcelTable("ag-cihazlari-envanteri.xlsx", "Ag Cihazlari", headers, rows);
  };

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

  // ===================== 1. CİHAZ LİSTESİ (QNAP / NAS / FIREWALL / SWITCH / YAZICI) =====================
  if (mode === "devices") {
    const filteredMonitored = monitored.filter((m) => {
      if (devTab !== "all" && devTab !== "gateways" && m.deviceType !== devTab) return false;
      if (!search.trim()) return true;
      return `${m.name} ${m.deviceType} ${m.vendor} ${m.ipAddress} ${m.sysDescr} ${m.location}`
        .toLowerCase()
        .includes(search.toLowerCase());
    });

    const filteredGateways = discoveredGateways.filter(
      (g) => !search.trim() || `${g.ip} ${g.seenBy} ${g.dns}`.toLowerCase().includes(search.toLowerCase())
    );

    const summarizeMetrics = (m: MonitoredNetDevice): string => {
      const parts: string[] = [];
      if (m.deviceType === "Yazıcı") {
        if (m.tonerSummary) parts.push(m.tonerSummary);
        if (m.pageCount != null) parts.push(`Sayfa: ${m.pageCount.toLocaleString("tr-TR")}`);
      } else if (m.deviceType === "QNAP" || m.deviceType === "NAS") {
        if (m.diskHealthSummary) parts.push(m.diskHealthSummary);
        if (m.storageSummary) parts.push(m.storageSummary);
        if (m.temperatureC != null) parts.push(`${m.temperatureC}°C`);
      } else if (m.deviceType === "Firewall") {
        if (m.cpuPercent != null) parts.push(`CPU %${m.cpuPercent}`);
        if (m.memoryPercent != null) parts.push(`RAM %${m.memoryPercent}`);
        if (m.activeSessions != null) parts.push(`Oturum: ${m.activeSessions}`);
        if (m.portSummary) parts.push(m.portSummary);
      } else if (m.deviceType === "Switch") {
        if (m.portSummary) parts.push(m.portSummary);
        if (m.cpuPercent != null) parts.push(`CPU %${m.cpuPercent}`);
      } else {
        if (m.cpuPercent != null) parts.push(`CPU %${m.cpuPercent}`);
        if (m.memoryPercent != null) parts.push(`RAM %${m.memoryPercent}`);
        if (m.portSummary) parts.push(m.portSummary);
      }
      return parts.length > 0 ? parts.join(" • ") : m.statusMessage || "-";
    };

    const typeBadgeColor = (t: string) => {
      if (t === "QNAP" || t === "NAS") return { bg: "#1e3a8a", fg: "#93c5fd" };
      if (t === "Firewall") return { bg: "#7f1d1d", fg: "#fca5a5" };
      if (t === "Switch") return { bg: "#14532d", fg: "#86efac" };
      if (t === "Yazıcı") return { bg: "#581c87", fg: "#e9d5ff" };
      return { bg: "#27272a", fg: "#d4d4d8" };
    };

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Ağ Cihazları (PC / Sunuculardan Ayrı SNMP İzleme)</div>
            <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>QNAP, NAS, Firewall, Switch ve Yazıcılar</h1>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {netToast && <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "5px 10px", borderRadius: 7 }}>✓ {netToast}</span>}
            <button onClick={() => setShowAddNetModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              + Ağ Cihazı Ekle
            </button>
            <button disabled={pollingNow || monitored.length === 0} onClick={() => triggerSnmpPoll()} className="btn-accent" style={{ opacity: pollingNow || monitored.length === 0 ? 0.55 : 1 }}>
              {pollingNow ? "⏳ Taranıyor..." : "📡 Şimdi SNMP Tara"}
            </button>
            <button disabled={monitored.length === 0} onClick={exportNetworkDevicesExcel} className="btn-dark" style={{ opacity: monitored.length === 0 ? 0.5 : 1 }}>
              📥 Excel (.xlsx)
            </button>
            <button onClick={() => { loadMonitored(); onReload(); }} className="btn-dark">↻ Yenile</button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 10 }}>
          <NetKpi label="Toplam Ağ Cihazı" value={monitored.length} />
          <NetKpi label="SNMP Aktif" value={monitored.filter((m) => m.snmpResponding).length} color="#4ade80" />
          <NetKpi label="QNAP / NAS" value={monitored.filter((m) => m.deviceType === "QNAP" || m.deviceType === "NAS").length} color="#60a5fa" />
          <NetKpi label="Firewall & Switch" value={monitored.filter((m) => m.deviceType === "Firewall" || m.deviceType === "Switch").length} color="#fb923c" />
          <NetKpi label="Ağ Yazıcıları" value={monitored.filter((m) => m.deviceType === "Yazıcı").length} color="#c084fc" />
        </div>

        <div style={{ display: "flex", gap: 12, borderBottom: "1px solid #26262a", flexWrap: "wrap" }}>
          {([
            { id: "all", label: `Tümü (${monitored.length})` },
            { id: "QNAP", label: `QNAP (${monitored.filter((m) => m.deviceType === "QNAP").length})` },
            { id: "NAS", label: `NAS (${monitored.filter((m) => m.deviceType === "NAS").length})` },
            { id: "Firewall", label: `Firewall (${monitored.filter((m) => m.deviceType === "Firewall").length})` },
            { id: "Switch", label: `Switch (${monitored.filter((m) => m.deviceType === "Switch").length})` },
            { id: "Yazıcı", label: `Ağ Yazıcısı (${monitored.filter((m) => m.deviceType === "Yazıcı").length})` },
            { id: "Diğer", label: `Diğer (${monitored.filter((m) => m.deviceType === "Diğer").length})` },
            { id: "gateways", label: `Otomatik Gatewayler (${discoveredGateways.length})` }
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

        {devTab === "gateways" ? (
          <div className="card" style={{ padding: 16 }}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="IP, ajan veya DNS ile ara..." className="input-dark" style={{ width: 260, marginBottom: 12 }} />
            {filteredGateways.length === 0 ? (
              <div style={{ padding: 20, textAlign: "center", color: "#71717a", fontSize: 13 }}>Tespit edilen gateway bulunamadı.</div>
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
                  {filteredGateways.map((g) => (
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
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: selectedNetDev ? "1.35fr 1fr" : "1fr", gap: 14, alignItems: "start" }}>
            <div className="card" style={{ padding: 16, overflowX: "auto" }}>
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cihaz adı, IP, marka veya lokasyon ara..." className="input-dark" style={{ width: 280, marginBottom: 12 }} />
              {filteredMonitored.length === 0 ? (
                <div style={{ padding: 28, textAlign: "center", color: "#71717a", fontSize: 13 }}>
                  Bu kategoride henüz kayıtlı ağ cihazı yok. Sağ üstten <strong>+ Ağ Cihazı Ekle</strong> ile QNAP, NAS, Firewall, Switch veya Yazıcı ekleyebilirsiniz.
                </div>
              ) : (
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                  <thead>
                    <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                      <th style={{ padding: 8 }}>Cihaz & Tür</th>
                      <th style={{ padding: 8 }}>IP Adresi</th>
                      <th style={{ padding: 8 }}>Durum</th>
                      <th style={{ padding: 8 }}>Canlı SNMP Özeti</th>
                      <th style={{ padding: 8 }}>Uptime</th>
                      <th style={{ padding: 8, textAlign: "right" }}>İşlem</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMonitored.map((m) => {
                      const badge = typeBadgeColor(m.deviceType);
                      const isSel = selectedNetDev?.id === m.id;
                      return (
                        <tr
                          key={m.id}
                          onClick={() => setSelectedNetDev(m)}
                          style={{
                            borderBottom: "1px solid #242429",
                            cursor: "pointer",
                            background: isSel ? "#222229" : "transparent"
                          }}
                        >
                          <td style={{ padding: 8 }}>
                            <div style={{ fontWeight: 700, color: "#fafafa" }}>{m.name}</div>
                            <div style={{ display: "flex", gap: 6, alignItems: "center", marginTop: 3 }}>
                              <span style={{ fontSize: 10.5, padding: "1px 6px", borderRadius: 4, background: badge.bg, color: badge.fg, fontWeight: 600 }}>{m.deviceType}</span>
                              {m.vendor && <span style={{ fontSize: 11, color: "#a1a1aa" }}>{m.vendor}</span>}
                            </div>
                          </td>
                          <td style={{ padding: 8, fontFamily: "monospace", color: "#60a5fa" }}>{m.ipAddress}</td>
                          <td style={{ padding: 8 }}>
                            {m.snmpResponding ? (
                              <span style={{ color: "#4ade80", fontWeight: 600 }}>● SNMP OK</span>
                            ) : m.isOnline ? (
                              <span style={{ color: "#facc15", fontWeight: 600 }}>● Ping OK</span>
                            ) : (
                              <span style={{ color: "#f87171", fontWeight: 600 }}>○ Çevrimdışı</span>
                            )}
                          </td>
                          <td style={{ padding: 8, color: "#d4d4d8", maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={summarizeMetrics(m)}>
                            {summarizeMetrics(m)}
                          </td>
                          <td style={{ padding: 8, color: "#a1a1aa", fontFamily: "monospace" }}>{m.uptimeFormatted || "-"}</td>
                          <td style={{ padding: 8, textAlign: "right", whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => triggerSnmpPoll(m.id)} className="btn-dark" style={{ fontSize: 11, padding: "3px 8px", marginRight: 6 }}>
                              Tara
                            </button>
                            <button
                              onClick={async () => {
                                await authFetch(`${apiBase}/api/network/monitored-devices/${m.id}`, { method: "DELETE" });
                                if (selectedNetDev?.id === m.id) setSelectedNetDev(null);
                                loadMonitored();
                              }}
                              className="btn-dark"
                              style={{ fontSize: 11, padding: "3px 8px", color: "#f87171" }}
                            >
                              Sil
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>

            {selectedNetDev && (
              <div className="card" style={{ padding: 18, display: "grid", gap: 10 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                  <div>
                    <div style={{ fontSize: 11, color: "#a1a1aa" }}>{selectedNetDev.deviceType} • {selectedNetDev.vendor || "SNMP Cihazı"}</div>
                    <h3 style={{ margin: "2px 0 0", fontSize: 17, color: "#fafafa" }}>{selectedNetDev.name}</h3>
                  </div>
                  <button onClick={() => setSelectedNetDev(null)} className="btn-dark" style={{ fontSize: 11, padding: "3px 8px" }}>✕</button>
                </div>

                <div style={{ fontSize: 12, padding: 8, borderRadius: 6, background: "#141417", color: selectedNetDev.snmpResponding ? "#4ade80" : "#facc15" }}>
                  {selectedNetDev.statusMessage || "Tarama bekleniyor"}
                </div>

                <div style={{ display: "grid", gap: 6, fontSize: 12.5 }}>
                  <NetDetailRow label="IP : Port" value={`${selectedNetDev.ipAddress}:${selectedNetDev.port}`} mono />
                  <NetDetailRow label="Ping" value={selectedNetDev.pingMs > 0 ? `${selectedNetDev.pingMs.toFixed(0)} ms` : "-"} mono />
                  <NetDetailRow label="Uptime" value={selectedNetDev.uptimeFormatted || "-"} mono />
                  <NetDetailRow label="SNMP Adı (sysName)" value={selectedNetDev.sysName || "-"} />
                  {selectedNetDev.cpuPercent != null && <NetDetailRow label="CPU Kullanımı" value={`%${selectedNetDev.cpuPercent}`} mono />}
                  {selectedNetDev.memoryPercent != null && <NetDetailRow label="Bellek (RAM)" value={`%${selectedNetDev.memoryPercent}`} mono />}
                  {selectedNetDev.temperatureC != null && <NetDetailRow label="Sistem Sıcaklığı" value={`${selectedNetDev.temperatureC} °C`} mono />}
                  {selectedNetDev.activeSessions != null && <NetDetailRow label="Aktif Oturum" value={selectedNetDev.activeSessions.toLocaleString("tr-TR")} mono />}
                  {selectedNetDev.portSummary && <NetDetailRow label="Port Durumu" value={selectedNetDev.portSummary} />}
                  {selectedNetDev.storageSummary && <NetDetailRow label="Depolama / Volume" value={selectedNetDev.storageSummary} />}
                  {selectedNetDev.diskHealthSummary && <NetDetailRow label="Disk / RAID Sağlığı" value={selectedNetDev.diskHealthSummary} />}
                  {selectedNetDev.tonerSummary && <NetDetailRow label="Toner / Kartuş" value={selectedNetDev.tonerSummary} />}
                  {selectedNetDev.pageCount != null && <NetDetailRow label="Toplam Basılan Sayfa" value={selectedNetDev.pageCount.toLocaleString("tr-TR")} mono />}
                  <NetDetailRow label="Lokasyon" value={selectedNetDev.location || selectedNetDev.sysLocation || "-"} />
                  <NetDetailRow
                    label="Tarayıcı Ajan"
                    value={devices.find((d) => d.deviceId === selectedNetDev.scannerDeviceId)?.hostname || "Otomatik (Firma Ajanı)"}
                  />
                  <NetDetailRow
                    label="Son Tarama"
                    value={selectedNetDev.lastPolledAtUtc ? new Date(selectedNetDev.lastPolledAtUtc).toLocaleString("tr-TR") : "Henüz taranmadı"}
                  />
                  {selectedNetDev.sysDescr && (
                    <div style={{ marginTop: 4, padding: 8, borderRadius: 6, background: "#141417", fontSize: 11.5, color: "#a1a1aa", fontFamily: "monospace", wordBreak: "break-word" }}>
                      {selectedNetDev.sysDescr}
                    </div>
                  )}
                  {selectedNetDev.notes && <NetDetailRow label="Notlar" value={selectedNetDev.notes} />}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Modal: Ağ Cihazı Ekle */}
        {showAddNetModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 480, padding: 20, display: "grid", gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Ağ Cihazı Ekle (SNMP)</h3>
              <div style={{ fontSize: 12, color: "#a1a1aa" }}>
                QNAP, NAS, Firewall, Switch veya Ağ Yazıcısını ekleyin. Cihazın üzerine ajan kurmanız gerekmez; seçtiğiniz firma ajanı yerel ağdan SNMP ile izler.
              </div>
              <input value={ndName} onChange={(e) => setNdName(e.target.value)} placeholder="Cihaz Adı * (örn. Merkez QNAP TS-464, FortiGate 60F)" className="input-dark" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <select value={ndType} onChange={(e) => setNdType(e.target.value)} className="input-dark">
                  {NET_DEVICE_TYPES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
                <input value={ndVendor} onChange={(e) => setNdVendor(e.target.value)} placeholder="Marka / Model (örn. QNAP, HP)" className="input-dark" />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 8 }}>
                <input value={ndIp} onChange={(e) => setNdIp(e.target.value)} placeholder="Yerel IP Adresi * (örn. 192.168.1.50)" className="input-dark" />
                <input type="number" value={ndPort} onChange={(e) => setNdPort(Number(e.target.value) || 161)} placeholder="Port (161)" className="input-dark" />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: creds.length > 0 ? "1fr 1fr" : "1fr", gap: 8 }}>
                <input value={ndCommunity} onChange={(e) => setNdCommunity(e.target.value)} placeholder="SNMPv2c Community (varsayılan: public)" className="input-dark" />
                {creds.length > 0 && (
                  <select
                    value=""
                    onChange={(e) => { if (e.target.value) setNdCommunity(e.target.value); }}
                    className="input-dark"
                  >
                    <option value="">Kayıtlı Kimlikten Seç...</option>
                    {creds.map((c) => (
                      <option key={c.id} value={c.communityString}>{c.name} ({c.communityString})</option>
                    ))}
                  </select>
                )}
              </div>
              <select value={ndScannerId} onChange={(e) => setNdScannerId(e.target.value)} className="input-dark">
                <option value="">Tarayıcı Ajan (Otomatik — Firmadaki Çevrimiçi Ajan)</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.companyName ? `[${d.companyName}] ` : ""}{d.hostname} ({d.isOnline ? "Çevrimiçi" : "Çevrimdışı"})
                  </option>
                ))}
              </select>
              <input value={ndLocation} onChange={(e) => setNdLocation(e.target.value)} placeholder="Lokasyon / Kabinet (örn. Sistem Odası)" className="input-dark" />
              <input value={ndNotes} onChange={(e) => setNdNotes(e.target.value)} placeholder="Notlar (isteğe bağlı)" className="input-dark" />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button onClick={() => setShowAddNetModal(false)} className="btn-dark">İptal</button>
                <button
                  disabled={!ndName.trim() || !ndIp.trim()}
                  onClick={async () => {
                    const r = await authFetch(`${apiBase}/api/network/monitored-devices${scopeQs}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        name: ndName.trim(),
                        deviceType: ndType,
                        vendor: ndVendor.trim(),
                        ipAddress: ndIp.trim(),
                        port: ndPort || 161,
                        community: ndCommunity.trim() || "public",
                        snmpVersion: "SNMPv2c",
                        scannerDeviceId: ndScannerId,
                        location: ndLocation.trim(),
                        notes: ndNotes.trim()
                      })
                    });
                    if (r.ok) {
                      setNdName("");
                      setNdVendor("");
                      setNdIp("");
                      setNdPort(161);
                      setNdCommunity("public");
                      setNdLocation("");
                      setNdNotes("");
                      setShowAddNetModal(false);
                      flashNet("Ağ cihazı eklendi ve ilk SNMP taraması başlatıldı...");
                      loadMonitored();
                      setTimeout(loadMonitored, 3500);
                    }
                  }}
                  className="btn-accent"
                >
                  Kaydet ve Tara
                </button>
              </div>
            </div>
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

function NetDetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "5px 0", borderBottom: "1px solid #232328" }}>
      <span style={{ color: "#a1a1aa", flexShrink: 0 }}>{label}</span>
      <span style={{ color: "#fafafa", textAlign: "right", fontFamily: mono ? "monospace" : "inherit", wordBreak: "break-word" }}>{value}</span>
    </div>
  );
}
