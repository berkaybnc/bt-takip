"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import {
  AlertEvent,
  DeviceSummary,
  RemoteSession,
  SecurityEvent,
  SoftwareLicense,
  WarrantyRecord
} from "../types/api";
import { NavView } from "./Sidebar";
import { ScheduledReportsModal } from "./Phase2AutomationModals";

interface MyLicenseResponse {
  planTier: string;
  billingCycle: string;
  status: string;
  expiryDateUtc: string;
  usedSeats: number;
  totalSeats: number;
  orgName: string;
  orgCount: number;
  addons: { id: string; addonKey: string; name: string; description: string; activatedAtUtc: string }[];
  orders: {
    id: string;
    planTier: string;
    billingCycle: string;
    seats: number;
    unitPriceUsd: number;
    totalUsd: number;
    orderType: string;
    addonName?: string;
    status: string;
    createdBy: string;
    createdAtUtc: string;
  }[];
}

const INVENTORY_COLUMNS: { key: string; label: string; defaultChecked: boolean }[] = [
  { key: "hostname", label: "Bilgisayar Adı", defaultChecked: true },
  { key: "companyName", label: "Organizasyon", defaultChecked: false },
  { key: "deviceType", label: "Cihaz Türü", defaultChecked: true },
  { key: "activeUser", label: "Kullanıcı", defaultChecked: true },
  { key: "department", label: "Departman", defaultChecked: true },
  { key: "manufacturer", label: "Üretici", defaultChecked: true },
  { key: "model", label: "Model", defaultChecked: true },
  { key: "serialNumber", label: "Seri Numarası", defaultChecked: true },
  { key: "osName", label: "İşletim Sistemi", defaultChecked: true },
  { key: "architecture", label: "Mimari", defaultChecked: true },
  { key: "cpuModel", label: "CPU", defaultChecked: true },
  { key: "cpuCores", label: "CPU Çekirdek", defaultChecked: true },
  { key: "ramGb", label: "RAM", defaultChecked: true },
  { key: "ramType", label: "RAM Tipi", defaultChecked: true },
  { key: "totalDiskGb", label: "Toplam Disk", defaultChecked: true },
  { key: "privateIp", label: "Özel IP", defaultChecked: true },
  { key: "publicIp", label: "Genel IP", defaultChecked: true },
  { key: "macAddress", label: "MAC Adresi", defaultChecked: true },
  { key: "openPorts", label: "Açık Portlar", defaultChecked: true },
  { key: "firewallStatus", label: "Güvenlik Duvarı", defaultChecked: true },
  { key: "antivirusStatus", label: "Antivirüs", defaultChecked: true },
  { key: "virtualMachine", label: "Sanal Makine", defaultChecked: true },
  { key: "agentVersion", label: "Ajan Sürüm", defaultChecked: true },
  { key: "status", label: "Durum", defaultChecked: true },
  { key: "lastSeenUtc", label: "Son Görülme", defaultChecked: true }
];

type ReportCategory = "inventory" | "performance" | "security" | "financial" | "usage";

const REPORT_TEMPLATES: Record<
  ReportCategory,
  { id: string; title: string; desc: string; comingSoon?: boolean }[]
> = {
  inventory: [
    { id: "general-inventory", title: "Genel Envanter", desc: "Donanım, ağ, güvenlik bilgileri dahil tam envanter raporu" },
    { id: "software-inventory", title: "Yazılım Envanteri", desc: "Tüm ajanlarda kurulu yazılımlar" },
    { id: "network-inventory", title: "Ağ Envanteri", desc: "Ağ bağlantısı ve IP yapılandırma detayları" },
    { id: "storage-inventory", title: "Depolama Envanteri", desc: "Disk kullanımı ve depolama istatistikleri" },
    { id: "department-inventory", title: "Departman Envanteri", desc: "Departmana ait cihazların donanım ve yazılım özeti" },
    {
      id: "software-coverage",
      title: "Yazılım Kapsama",
      desc: "Seçilen yazılımın hangi makinelerde yüklü olduğunu, hangilerinde olmadığını ve hangilerinden envanter gelmediğini gösterir"
    }
  ],
  performance: [
    { id: "system-performance", title: "Sistem Performansı", desc: "CPU, bellek ve disk performans metrikleri" },
    { id: "performance-trends", title: "Performans Trendleri", desc: "Geçmişe dönük performans trend analizi" },
    { id: "resource-usage", title: "Kaynak Kullanımı", desc: "Detaylı kaynak kullanım dökümü" }
  ],
  security: [
    { id: "security-events", title: "Güvenlik Olayları", desc: "Güvenlik olayları ve uyarı kayıtları" },
    { id: "security-incidents", title: "Güvenlik Vakaları", desc: "Güvenlik vaka raporları" },
    { id: "failed-logins", title: "Başarısız Girişler", desc: "Başarısız giriş denemeleri ve şüpheli aktivite" },
    { id: "rdp-connections", title: "RDP Bağlantıları", desc: "Uzak masaüstü bağlantı kayıtları" }
  ],
  financial: [
    { id: "license-costs", title: "Lisans Maliyetleri", desc: "Yazılım lisans maliyet analizi", comingSoon: true },
    { id: "hardware-costs", title: "Donanım Maliyetleri", desc: "Donanım garanti ve maliyet takibi", comingSoon: true }
  ],
  usage: [{ id: "software-usage", title: "Yazılım Kullanımı", desc: "Uygulama kullanım istatistikleri" }]
};

const VOLUME_DISCOUNTS: Record<"Basic" | "Standard" | "Enterprise", { range: string; price: string; discount: string }[]> = {
  Basic: [
    { range: "1–5", price: "$8", discount: "%0" },
    { range: "6–100", price: "$8", discount: "%0" },
    { range: "101–250", price: "$7.6", discount: "%5" },
    { range: "251–500", price: "$7.2", discount: "%10" },
    { range: "501–1000", price: "$6.8", discount: "%15" }
  ],
  Standard: [
    { range: "1–5", price: "$10", discount: "%0" },
    { range: "6–50", price: "$10", discount: "%0" },
    { range: "51–100", price: "$9.5", discount: "%5" },
    { range: "101–250", price: "$9", discount: "%10" },
    { range: "251–500", price: "$8.5", discount: "%15" }
  ],
  Enterprise: [
    { range: "1–5", price: "$15", discount: "%0" },
    { range: "6–50", price: "$15", discount: "%0" },
    { range: "51–100", price: "$14.25", discount: "%5" },
    { range: "101–250", price: "$13.5", discount: "%10" },
    { range: "251–500", price: "$12.75", discount: "%15" }
  ]
};

const FREE_FEATURES = [
  "Temel Envanter Yönetimi",
  "Agent Kurulumu & İzleme",
  "Ticket Sistemi",
  "Temel Alarm Kuralları",
  "Email Bildirimleri",
  "Email + Push Bildirimleri",
  "Güvenlik Olayları İzleme",
  "Temel Raporlar",
  "Gelişmiş Raporlar & Analytics",
  "Dashboard",
  "Özel Müşteri Temsilcisi",
  "7/24 Öncelikli Destek",
  "Uyumluluk Analizörü"
];

const BASIC_FEATURES = [...FREE_FEATURES, "Yazılım Lisans & Garanti Takibi"];
const STANDARD_FEATURES = [...BASIC_FEATURES, "Cihaz Kimlik Bilgileri"];
const ENTERPRISE_FEATURES = [
  "Sınırsız Envanter Yönetimi",
  "Agent Kurulumu & İzleme",
  "Ticket Sistemi",
  "Özel Alarm Kuralları",
  "Çoklu Bildirim Kanalları",
  "Güvenlik Olayları İzleme",
  "Özel Rapor Oluşturma",
  "Zamanlanmış Rapor Gönderimi",
  "Gelişmiş Raporlar & Analytics",
  "Dashboard",
  "Özel Müşteri Temsilcisi",
  "7/24 Öncelikli Destek",
  "Uyumluluk Analizörü",
  "Yazılım Lisans & Garanti Takibi",
  "Cihaz Kimlik Bilgileri",
  "Yazılım Dağıtımı",
  "Fidye Yazılımı Koruması",
  "Rol Tabanlı Erişim Kontrolü",
  "Ağ İzleme (NMS)",
  "Ağ Engelleme",
  "CVSS Zafiyet Taraması",
  "Geofence",
  "Windows Update",
  "Performans Benchmark",
  "Personel Aktivite Takibi",
  "Gözetimsiz Desk Erişimi"
];

function unitPriceFor(tier: "Basic" | "Standard" | "Enterprise", seats: number): number {
  if (tier === "Basic") {
    if (seats >= 501) return 6.8;
    if (seats >= 251) return 7.2;
    if (seats >= 101) return 7.6;
    return 8;
  }
  if (tier === "Standard") {
    if (seats >= 251) return 8.5;
    if (seats >= 101) return 9;
    if (seats >= 51) return 9.5;
    return 10;
  }
  if (seats >= 251) return 12.75;
  if (seats >= 101) return 13.5;
  if (seats >= 51) return 14.25;
  return 15;
}

export function ReportsAndBillingView({
  apiBase,
  mode,
  devices,
  licenses,
  warranties,
  securityEvents,
  alerts,
  sessions,
  isSuperAdmin,
  companyFilter,
  onNavigate,
  onReload
}: {
  apiBase: string;
  mode: "reports" | "my-license" | "purchase";
  devices: DeviceSummary[];
  licenses: SoftwareLicense[];
  warranties: WarrantyRecord[];
  securityEvents: SecurityEvent[];
  alerts: AlertEvent[];
  sessions: RemoteSession[];
  isSuperAdmin: boolean;
  companyFilter: string;
  onNavigate: (view: NavView) => void;
  onReload: () => void;
}) {
  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const [toast, setToast] = useState("");
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3200);
  };

  // --- Reports State ---
  const [refreshInterval, setRefreshInterval] = useState<"30s" | "1m" | "5m" | "manual">("1m");
  const [reportTab, setReportTab] = useState<ReportCategory>("inventory");
  const [selectedReportId, setSelectedReportId] = useState<string | null>("general-inventory");
  const [selectedCols, setSelectedCols] = useState<string[]>(
    INVENTORY_COLUMNS.filter((c) => c.defaultChecked).map((c) => c.key)
  );
  const [softwareFilterQuery, setSoftwareFilterQuery] = useState("");
  const [generatedReport, setGeneratedReport] = useState<{ title: string; headers: string[]; rows: string[][] } | null>(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);

  // --- My License & Purchase State ---
  const [licenseInfo, setLicenseInfo] = useState<MyLicenseResponse | null>(null);
  const [groupByType, setGroupByType] = useState(false);
  const [discountTab, setDiscountTab] = useState<"Basic" | "Standard" | "Enterprise">("Basic");
  const [openCalc, setOpenCalc] = useState<"Basic" | "Standard" | "Enterprise" | null>("Basic");
  const [basicSeats, setBasicSeats] = useState(50);
  const [standardSeats, setStandardSeats] = useState(100);
  const [enterpriseSeats, setEnterpriseSeats] = useState(100);
  const [submittingOrder, setSubmittingOrder] = useState(false);

  const loadLicenseInfo = async () => {
    const r = await authFetch(`${apiBase}/api/my-license${scopeQs}`);
    if (r.ok) {
      const data: MyLicenseResponse = await r.json();
      setLicenseInfo(data);
      const minSeats = Math.max(30, data.totalSeats);
      setBasicSeats((prev) => Math.max(prev, minSeats));
      setStandardSeats((prev) => Math.max(prev, minSeats));
      setEnterpriseSeats((prev) => Math.max(prev, minSeats));
    }
  };

  useEffect(() => {
    if (mode === "my-license" || mode === "purchase") {
      loadLicenseInfo();
    }
  }, [mode, companyFilter]);

  useEffect(() => {
    if (mode !== "reports" || refreshInterval === "manual") return;
    const ms = refreshInterval === "30s" ? 30_000 : refreshInterval === "1m" ? 60_000 : 300_000;
    const t = setInterval(onReload, ms);
    return () => clearInterval(t);
  }, [mode, refreshInterval]);

  // --- Live Telemetry Calculations ---
  const onlineDevices = useMemo(() => devices.filter((d) => d.isOnline), [devices]);
  const onlinePct = devices.length > 0 ? Math.round((onlineDevices.length / devices.length) * 100) : 0;
  const avgCpu = devices.length > 0 ? devices.reduce((s, d) => s + (Number.isFinite(d.cpuUsagePercent) ? d.cpuUsagePercent : 0), 0) / devices.length : 0;
  const avgRam = devices.length > 0 ? devices.reduce((s, d) => s + (Number.isFinite(d.ramUsagePercent) ? d.ramUsagePercent : 0), 0) / devices.length : 0;
  const avgDisk = devices.length > 0 ? devices.reduce((s, d) => s + (Number.isFinite(d.diskUsagePercent) ? d.diskUsagePercent : 0), 0) / devices.length : 0;

  const allSoftwareCounts = useMemo(() => {
    const map = new Map<string, number>();
    let totalItems = 0;
    for (const d of devices) {
      const sw = d.latestInventory?.installedSoftware ?? [];
      totalItems += sw.length;
      const seenOnDevice = new Set<string>();
      for (const item of sw) {
        if (!item.name || seenOnDevice.has(item.name)) continue;
        seenOnDevice.add(item.name);
        map.set(item.name, (map.get(item.name) ?? 0) + 1);
      }
    }
    let topApp = "—";
    let topCount = 0;
    map.forEach((cnt, name) => {
      if (cnt > topCount) {
        topCount = cnt;
        topApp = name;
      }
    });
    return { totalItems, topApp, topCount, map };
  }, [devices]);

  const avCount = devices.filter((d) => d.antivirusStatus && !d.antivirusStatus.toLowerCase().includes("yok") && !d.antivirusStatus.toLowerCase().includes("devre")).length;
  const fwCount = devices.filter((d) => d.firewallStatus && !d.firewallStatus.toLowerCase().includes("kapalı") && !d.firewallStatus.toLowerCase().includes("yok")).length;
  const compliancePct = devices.length > 0 ? (((avCount + fwCount) / (devices.length * 2)) * 100) : 0;
  const securityIssues = devices.filter((d) => !(d.antivirusStatus && !d.antivirusStatus.toLowerCase().includes("yok")) || !(d.firewallStatus && !d.firewallStatus.toLowerCase().includes("kapalı"))).length;
  const highLoadSystems = devices.filter((d) => d.cpuUsagePercent > 85 || d.ramUsagePercent > 85 || d.diskUsagePercent > 90).length;

  const expiringLicenses = licenses.filter((l) => {
    const diff = (new Date(l.expiryDate).getTime() - Date.now()) / 86_400_000;
    return diff >= 0 && diff <= 30;
  }).length;
  const expiringWarranties = warranties.filter((w) => w.daysRemaining >= 0 && w.daysRemaining <= 30).length;

  // --- Report Generation ---
  const extractDeviceCol = (d: DeviceSummary, colKey: string): string => {
    const inv = d.latestInventory;
    const activeNic =
      inv?.networkInterfaces?.find((n) => n.status?.toLowerCase() === "up" && !n.ipAddress.startsWith("169.254.")) ??
      inv?.networkInterfaces?.[0];
    const totalDiskGb = (inv?.disks ?? []).reduce((acc, dk) => acc + (dk.totalGb || 0), 0);
    switch (colKey) {
      case "hostname": return d.hostname;
      case "companyName": return d.companyName || "—";
      case "deviceType": return inv?.virtualizationType && inv.virtualizationType !== "Fiziksel" ? "Sanal" : "Bilgisayar";
      case "activeUser": return d.activeUser || "—";
      case "department": return d.department || "—";
      case "manufacturer": return inv?.manufacturer || "—";
      case "model": return inv?.model || "—";
      case "serialNumber": return inv?.serialNumber || "—";
      case "osName": return d.osName || inv?.osName || "—";
      case "architecture": return inv?.architecture || "—";
      case "cpuModel": return inv?.cpuModel || "—";
      case "cpuCores": return inv?.cpuCores ? `${inv.cpuCores}` : "—";
      case "ramGb": return inv?.totalRamMb ? `${(inv.totalRamMb / 1024).toFixed(1)} GB` : "—";
      case "ramType": return "—";
      case "totalDiskGb": return totalDiskGb > 0 ? `${totalDiskGb.toFixed(0)} GB` : "—";
      case "privateIp": return activeNic?.ipAddress || "—";
      case "publicIp": return d.location?.publicIp || "—";
      case "macAddress": return activeNic?.macAddress || "—";
      case "openPorts": return d.openPorts?.length ? d.openPorts.join(", ") : "—";
      case "firewallStatus": return d.firewallStatus || "—";
      case "antivirusStatus": return d.antivirusStatus || "—";
      case "virtualMachine": return inv?.virtualizationType || "Hayır";
      case "agentVersion": return d.agentVersion || "—";
      case "status": return d.isOnline ? "Çevrimiçi" : "Çevrimdışı";
      case "lastSeenUtc": return d.lastSeenUtc ? new Date(d.lastSeenUtc).toLocaleString("tr-TR") : "—";
      default: return "—";
    }
  };

  const generateReport = () => {
    const id = selectedReportId || "general-inventory";
    if (id === "general-inventory" || id === "department-inventory") {
      const cols = INVENTORY_COLUMNS.filter((c) => selectedCols.includes(c.key));
      setGeneratedReport({
        title: id === "department-inventory" ? "Departman Envanteri" : "Genel Envanter",
        headers: cols.map((c) => c.label),
        rows: devices.map((d) => cols.map((c) => extractDeviceCol(d, c.key)))
      });
    } else if (id === "software-inventory") {
      const rows: string[][] = [];
      for (const d of devices) {
        for (const sw of d.latestInventory?.installedSoftware ?? []) {
          rows.push([d.hostname, sw.name, sw.version || "—", sw.publisher || "—"]);
        }
      }
      setGeneratedReport({ title: "Yazılım Envanteri", headers: ["Bilgisayar Adı", "Yazılım", "Sürüm", "Yayıncı"], rows });
    } else if (id === "software-coverage") {
      const q = softwareFilterQuery.trim().toLowerCase();
      const rows = devices.map((d) => {
        const sw = d.latestInventory?.installedSoftware ?? [];
        if (sw.length === 0) return [d.hostname, d.department || "—", "Envanter Yok", "—"];
        const found = q ? sw.find((s) => s.name.toLowerCase().includes(q)) : sw[0];
        return [d.hostname, d.department || "—", found ? "Yüklü" : "Yüklü Değil", found ? `${found.name} (${found.version || "-"})` : "—"];
      });
      setGeneratedReport({
        title: `Yazılım Kapsama${softwareFilterQuery ? `: ${softwareFilterQuery}` : ""}`,
        headers: ["Bilgisayar Adı", "Departman", "Kapsama Durumu", "Eşleşen Yazılım"],
        rows
      });
    } else if (id === "network-inventory") {
      setGeneratedReport({
        title: "Ağ Envanteri",
        headers: ["Bilgisayar Adı", "Özel IP", "Genel IP", "MAC Adresi", "Açık Portlar", "Durum"],
        rows: devices.map((d) => [
          d.hostname,
          extractDeviceCol(d, "privateIp"),
          extractDeviceCol(d, "publicIp"),
          extractDeviceCol(d, "macAddress"),
          extractDeviceCol(d, "openPorts"),
          d.isOnline ? "Çevrimiçi" : "Çevrimdışı"
        ])
      });
    } else if (id === "storage-inventory") {
      const rows: string[][] = [];
      for (const d of devices) {
        const disks = d.latestInventory?.disks ?? [];
        if (disks.length === 0) {
          rows.push([d.hostname, "—", "—", "—", `${d.diskUsagePercent.toFixed(1)}%`]);
        } else {
          for (const dk of disks) {
            rows.push([d.hostname, dk.name, `${dk.totalGb.toFixed(1)} GB`, `${dk.freeGb.toFixed(1)} GB`, `${dk.usedPercent.toFixed(1)}%`]);
          }
        }
      }
      setGeneratedReport({ title: "Depolama Envanteri", headers: ["Bilgisayar Adı", "Disk", "Toplam", "Boş", "Kullanım %"], rows });
    } else if (id === "system-performance" || id === "performance-trends" || id === "resource-usage") {
      setGeneratedReport({
        title: "Sistem Performansı",
        headers: ["Bilgisayar Adı", "Durum", "CPU %", "Bellek %", "Disk %", "Çalışma Süresi (Saat)"],
        rows: devices.map((d) => [
          d.hostname,
          d.isOnline ? "Çevrimiçi" : "Çevrimdışı",
          `${d.cpuUsagePercent.toFixed(1)}%`,
          `${d.ramUsagePercent.toFixed(1)}%`,
          `${d.diskUsagePercent.toFixed(1)}%`,
          `${Math.round((d.uptimeSeconds || 0) / 3600)}`
        ])
      });
    } else if (id === "security-events" || id === "security-incidents" || id === "failed-logins") {
      setGeneratedReport({
        title: id === "failed-logins" ? "Başarısız Girişler" : "Güvenlik Olayları",
        headers: ["Tarih", "Cihaz", "Önem", "Kural / Olay", "Detay"],
        rows: securityEvents.map((e) => [
          new Date(e.detectedAtUtc).toLocaleString("tr-TR"),
          e.hostname,
          e.severity,
          e.ruleName,
          e.details
        ])
      });
    } else if (id === "rdp-connections") {
      setGeneratedReport({
        title: "RDP & Uzak Bağlantı Kayıtları",
        headers: ["Oturum ID", "Hedef ID", "Başlatan", "Mod", "Durum", "Başlangıç"],
        rows: sessions.map((s) => [s.sessionId, s.hostRemoteId, s.requesterName, s.mode, s.status, new Date(s.startedAtUtc).toLocaleString("tr-TR")])
      });
    } else if (id === "software-usage") {
      const sorted = Array.from(allSoftwareCounts.map.entries()).sort((a, b) => b[1] - a[1]).slice(0, 100);
      setGeneratedReport({
        title: "Yazılım Kullanımı",
        headers: ["Uygulama Adı", "Kurulu Cihaz Sayısı", "Yaygınlık %"],
        rows: sorted.map(([name, cnt]) => [name, `${cnt}`, `${devices.length ? Math.round((cnt / devices.length) * 100) : 0}%`])
      });
    }
    notify("Rapor oluşturuldu.");
  };

  const downloadReportCsv = () => {
    if (!generatedReport) return;
    const esc = (v: string) => `"${(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      generatedReport.headers.map(esc).join(","),
      ...generatedReport.rows.map((r) => r.map(esc).join(","))
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${generatedReport.title.toLowerCase().replace(/\s+/g, "-")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const submitPurchaseOrder = async (payload: {
    planTier: string;
    seats: number;
    unitPriceUsd: number;
    totalUsd: number;
    orderType: string;
    addonName?: string;
  }) => {
    setSubmittingOrder(true);
    try {
      const r = await authFetch(`${apiBase}/api/purchase/order${scopeQs}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...payload,
          billingCycle: "Yıllık"
        })
      });
      if (r.ok) {
        await loadLicenseInfo();
        onReload();
        notify(
          payload.orderType === "Ek Paket"
            ? `"${payload.addonName}" ek paketi aktifleştirildi.`
            : `${payload.planTier} (${payload.seats} koltuk) siparişiniz kaydedildi.`
        );
      }
    } finally {
      setSubmittingOrder(false);
    }
  };

  // =========================================================================
  // 1. RAPORLAR
  // =========================================================================
  if (mode === "reports") {
    const activeTemplates = REPORT_TEMPLATES[reportTab];
    const selectedTemplate = activeTemplates.find((t) => t.id === selectedReportId) ?? activeTemplates[0];

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Raporlar</h1>
            <button onClick={() => onNavigate("help-center")} title="Yardım" style={{ ...ghostBtn, width: 26, height: 26, padding: 0, borderRadius: 999 }}>?</button>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <select
              value={refreshInterval}
              onChange={(e) => setRefreshInterval(e.target.value as "30s" | "1m" | "5m" | "manual")}
              style={{ ...inputStyle, width: 92, padding: "6px 10px" }}
            >
              <option value="30s">30s</option>
              <option value="1m">1m</option>
              <option value="5m">5m</option>
              <option value="manual">Manuel</option>
            </select>
            <button onClick={() => setShowScheduleModal(true)} style={primaryBtn} title="Zamanlanmış Raporlar & SMTP">
              ⏰ Zamanlanmış Raporlar
            </button>
            <button onClick={() => { onReload(); notify("Veriler yenilendi."); }} style={ghostBtn} title="Yenile">↻ Yenile</button>
            <button
              onClick={() => {
                navigator.clipboard?.writeText(window.location.href);
                notify("Rapor bağlantısı kopyalandı.");
              }}
              style={ghostBtn}
              title="Paylaş"
            >
              ⤴ Paylaş
            </button>
          </div>
        </div>

        {/* Live Telemetry Banner */}
        <div className="card" style={{ padding: "12px 16px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600, color: "#4ade80" }}>
            <span style={{ width: 8, height: 8, borderRadius: 999, background: "#22c55e", display: "inline-block" }} />
            Canlı
          </div>
          <div style={{ fontSize: 12, color: "#d4d4d8" }}>
            📶 {onlineDevices.length}/{devices.length} ajan
          </div>
          <div style={{ flex: 1, minWidth: 160, height: 6, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
            <div style={{ width: `${onlinePct}%`, height: "100%", background: "#22c55e" }} />
          </div>
          <div style={{ fontSize: 12, fontWeight: 600, color: "#fafafa" }}>{onlinePct}%</div>
        </div>

        {/* 4 Global KPIs */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
          <StatBox title="Toplam Ajan" value={`${devices.length}`} />
          <StatBox title="Ort. CPU" value={`${avgCpu.toFixed(1)}%`} right="-" />
          <StatBox title="Ort. Bellek" value={`${avgRam.toFixed(1)}%`} right="-" />
          <StatBox title="Ort. Disk" value={`${avgDisk.toFixed(1)}%`} right="-" />
        </div>

        {/* 2 Resource Gauges */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 12 }}>
          <div className="card" style={{ padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 8 }}>
              <span style={{ color: "#d4d4d8", fontWeight: 600 }}>⚙ CPU Kullanımı</span>
              <span style={{ color: "#4ade80", fontWeight: 600 }}>{avgCpu.toFixed(1)}%</span>
            </div>
            <div style={{ height: 7, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
              <div style={{ width: `${Math.min(100, avgCpu)}%`, height: "100%", background: "#22c55e" }} />
            </div>
          </div>
          <div className="card" style={{ padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 8 }}>
              <span style={{ color: "#d4d4d8", fontWeight: 600 }}>▦ Bellek Kullanımı</span>
              <span style={{ color: "#fb923c", fontWeight: 600 }}>{avgRam.toFixed(1)}%</span>
            </div>
            <div style={{ height: 7, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
              <div style={{ width: `${Math.min(100, avgRam)}%`, height: "100%", background: "#f97316" }} />
            </div>
          </div>
        </div>

        {/* 5 Category Pill Tabs */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(
            [
              ["inventory", "Envanter"],
              ["performance", "Performans"],
              ["security", "Güvenlik"],
              ["financial", "Finansal"],
              ["usage", "Kullanım"]
            ] as [ReportCategory, string][]
          ).map(([id, label]) => {
            const active = reportTab === id;
            return (
              <button
                key={id}
                onClick={() => {
                  setReportTab(id);
                  setSelectedReportId(REPORT_TEMPLATES[id][0]?.id ?? null);
                  setGeneratedReport(null);
                }}
                style={{
                  border: active ? "1px solid #3b82f6" : "1px solid #27272a",
                  background: active ? "#3b82f6" : "#18181b",
                  color: active ? "#fff" : "#d4d4d8",
                  borderRadius: 8,
                  padding: "7px 14px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Category-Specific 4 KPIs */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
          {reportTab === "inventory" && (
            <>
              <StatBox title="Toplam Donanım Varlıkları" value={`${devices.length}`} sub={`${onlineDevices.length} çevrimiçi`} />
              <StatBox title="Toplam Yazılım Varlıkları" value={`${allSoftwareCounts.totalItems}`} sub={`${devices.length} sistemde`} />
              <StatBox title="Süresi Dolan Lisanslar" value={`${expiringLicenses}`} sub="Önümüzdeki 30 gün" />
              <StatBox title="Süresi Dolan Garantiler" value={`${expiringWarranties}`} sub="Önümüzdeki 30 gün" />
            </>
          )}
          {reportTab === "performance" && (
            <>
              <StatBox title="Ortalama CPU Kullanımı" value={`${avgCpu.toFixed(1)}%`} sub="Tüm sistemlerde" />
              <StatBox title="Ortalama Bellek Kullanımı" value={`${avgRam.toFixed(1)}%`} sub="Tüm sistemlerde" />
              <StatBox title="Dikkat Gerektiren Sistemler" value={`${highLoadSystems}`} sub="Performans sorunları" />
              <StatBox title="Toplam İzlenen Sistemler" value={`${devices.length}`} sub={`${onlineDevices.length} çevrimiçi`} />
            </>
          )}
          {reportTab === "security" && (
            <>
              <StatBox title="Antivirüslü Sistemler" value={`${avCount}`} sub={`${devices.length} sistemden`} />
              <StatBox title="Güvenlik Duvarlı Sistemler" value={`${fwCount}`} sub={`${devices.length} sistemden`} />
              <StatBox title="Uyumluluk Oranı" value={`${compliancePct.toFixed(1)}%`} sub="Antivirüs ve Güvenlik Duvarı etkin" />
              <StatBox title="Güvenlik Sorunları" value={`${securityIssues}`} sub="Dikkat gerektiren sistemler" />
            </>
          )}
          {reportTab === "financial" && (
            <>
              <StatBox title="Toplam Lisans Maliyeti" value="$0" sub={`${licenses.length} lisans`} />
              <StatBox title="Toplam Donanım Maliyeti" value="$0" sub={`${warranties.length} garanti`} />
              <StatBox title="Varlık Kullanımı" value={`${devices.length > 0 ? Math.round((onlineDevices.length / devices.length) * 100) : 0}%`} sub="Aktif varlıklar" />
              <StatBox title="Varlık Başına Maliyet" value="$0" sub={`${devices.length} toplam varlık`} />
            </>
          )}
          {reportTab === "usage" && (
            <>
              <StatBox title="Aktif Sistemler" value={`${devices.length}`} sub="Son 30 gün" />
              <StatBox title="Yazılım Kullanımı" value={`${devices.length > 0 ? 100 : 0}%`} sub="Tüm sistemlerde ortalama" />
              <StatBox title="En Çok Kullanılan Uygulama" value={allSoftwareCounts.topApp} sub={`${allSoftwareCounts.topCount} kurulum`} />
              <StatBox title="Toplam Yazılım Öğeleri" value={`${allSoftwareCounts.totalItems}`} sub={`${devices.length} sistemde`} />
            </>
          )}
        </div>

        {/* Report Template Cards */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(270px, 1fr))", gap: 12 }}>
          {activeTemplates.map((tpl) => {
            const active = selectedTemplate?.id === tpl.id;
            return (
              <div
                key={tpl.id}
                onClick={() => {
                  if (!tpl.comingSoon) setSelectedReportId(tpl.id);
                }}
                className="card"
                style={{
                  padding: 16,
                  cursor: tpl.comingSoon ? "not-allowed" : "pointer",
                  opacity: tpl.comingSoon ? 0.65 : 1,
                  borderColor: active ? "#3b82f6" : "#27272a",
                  background: active ? "rgba(59,130,246,0.06)" : undefined
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa" }}>{tpl.title}</div>
                  {tpl.comingSoon && <span style={badgeStyle("#3f3f46", "#d4d4d8")}>Yakında</span>}
                </div>
                <div style={{ fontSize: 12, color: "#a1a1aa", lineHeight: 1.45 }}>{tpl.desc}</div>
              </div>
            );
          })}
        </div>

        {/* Inline Report Filter Panel */}
        {selectedTemplate && !selectedTemplate.comingSoon && (
          <div className="card" style={{ padding: 18, display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h4 style={{ margin: 0, fontSize: 15, fontWeight: 600, color: "#fafafa" }}>
                Filtreler — {selectedTemplate.title}
              </h4>
              <button onClick={generateReport} style={primaryBtn}>
                Rapor Oluştur
              </button>
            </div>

            {(selectedTemplate.id === "general-inventory" || selectedTemplate.id === "department-inventory") && (
              <div>
                <div style={{ fontSize: 12, fontWeight: 600, color: "#a1a1aa", marginBottom: 10 }}>Kolonlar</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(175px, 1fr))", gap: 8 }}>
                  {INVENTORY_COLUMNS.map((col) => (
                    <label key={col.key} style={{ display: "flex", alignItems: "center", gap: 7, fontSize: 12, color: "#e4e4e7", cursor: "pointer" }}>
                      <input
                        type="checkbox"
                        checked={selectedCols.includes(col.key)}
                        onChange={(e) =>
                          setSelectedCols((prev) =>
                            e.target.checked ? [...prev, col.key] : prev.filter((x) => x !== col.key)
                          )
                        }
                      />
                      {col.label}
                    </label>
                  ))}
                </div>
              </div>
            )}

            {selectedTemplate.id === "software-coverage" && (
              <div style={{ maxWidth: 360 }}>
                <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Hedef Yazılım Adı</label>
                <input
                  value={softwareFilterQuery}
                  onChange={(e) => setSoftwareFilterQuery(e.target.value)}
                  placeholder="Örn: Google Chrome, RustDesk, Office..."
                  style={inputStyle}
                />
              </div>
            )}
          </div>
        )}

        {/* Generated Live Report Table */}
        {generatedReport && (
          <div className="card" style={{ overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: "1px solid #27272a", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <span style={{ fontWeight: 600, color: "#fafafa", fontSize: 14 }}>{generatedReport.title}</span>
                <span style={{ marginLeft: 10, fontSize: 12, color: "#a1a1aa" }}>({generatedReport.rows.length} satır)</span>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={downloadReportCsv} style={ghostBtn}>⬇ CSV İndir</button>
                <button onClick={() => window.print()} style={ghostBtn}>🖨 Yazdır</button>
              </div>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                    {generatedReport.headers.map((h) => (
                      <th key={h} style={{ padding: "9px 12px", whiteSpace: "nowrap" }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {generatedReport.rows.length === 0 ? (
                    <tr>
                      <td colSpan={generatedReport.headers.length} style={{ padding: 24, textAlign: "center", color: "#a1a1aa" }}>
                        Rapor kriterlerine uyan kayıt bulunamadı.
                      </td>
                    </tr>
                  ) : (
                    generatedReport.rows.slice(0, 200).map((row, idx) => (
                      <tr key={idx} style={{ borderBottom: "1px solid #27272a" }}>
                        {row.map((cell, ci) => (
                          <td key={ci} style={{ padding: "9px 12px", color: "#e4e4e7", whiteSpace: "nowrap" }}>{cell}</td>
                        ))}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {showScheduleModal && (
          <ScheduledReportsModal
            apiBase={apiBase}
            isSuperAdmin={isSuperAdmin}
            companyFilter={companyFilter}
            onClose={() => setShowScheduleModal(false)}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. LİSANSIM
  // =========================================================================
  if (mode === "my-license") {
    const used = licenseInfo?.usedSeats ?? devices.length;
    const total = licenseInfo?.totalSeats ?? 0;
    const pct = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
    const expiryStr = licenseInfo?.expiryDateUtc
      ? new Date(licenseInfo.expiryDateUtc).toLocaleDateString("tr-TR")
      : "—";

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Lisansım</h1>
          <div style={{ fontSize: 13, color: "#a1a1aa", marginTop: 4 }}>
            Lisans bilgilerinizi ve ödeme geçmişinizi görüntüleyin
          </div>
        </div>

        {/* Card 1: Lisans Bilgileri */}
        <div className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Lisans Bilgileri</h2>
            <span style={badgeStyle("#14532d", "#86efac")}>{licenseInfo?.status ?? "Aktif"}</span>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 14 }}>
            <div>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 4 }}>Plan</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#fafafa" }}>{licenseInfo?.planTier ?? "—"}</div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 4 }}>Fatura Dönemi</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#fafafa" }}>📅 {licenseInfo?.billingCycle ?? "—"}</div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 4 }}>Geçerlilik Tarihi</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#fafafa" }}>{expiryStr}</div>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 4 }}>Lisans Kullanımı</div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#fafafa" }}>🖥 {used} / {total}</div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ flex: 1, height: 8, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
              <div style={{ width: `${pct}%`, height: "100%", background: "#3b82f6" }} />
            </div>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#d4d4d8" }}>{used} / {total}</span>
          </div>

          <div style={{ borderTop: "1px solid #27272a", paddingTop: 12, fontSize: 13, color: "#a1a1aa" }}>
            🏢 Organizasyon: <strong style={{ color: "#fafafa" }}>{licenseInfo?.orgName ?? "—"}</strong>
          </div>
        </div>

        {/* Card 2: Lisans Durumu */}
        <div className="card" style={{ padding: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Lisans Durumu</h2>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>
                {licenseInfo?.orgCount ?? 0} kuruluş · {total} koltuk
              </div>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#d4d4d8", cursor: "pointer" }}>
              <input type="checkbox" checked={groupByType} onChange={(e) => setGroupByType(e.target.checked)} />
              Tipe göre
            </label>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 28, flexWrap: "wrap" }}>
            <svg width="110" height="110" viewBox="0 0 110 110">
              <circle cx="55" cy="55" r="42" fill="none" stroke="#27272a" strokeWidth="14" />
              <circle
                cx="55"
                cy="55"
                r="42"
                fill="none"
                stroke="#22c55e"
                strokeWidth="14"
                strokeDasharray={`${2 * Math.PI * 42}`}
                strokeDashoffset="0"
                transform="rotate(-90 55 55)"
              />
              <text x="55" y="60" textAnchor="middle" fill="#fafafa" fontSize="16" fontWeight="700">
                {total}
              </text>
            </svg>
            <div style={{ flex: 1, minWidth: 220, display: "flex", flexDirection: "column", gap: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}>
                <span style={{ color: "#e4e4e7" }}>
                  <span style={{ color: "#22c55e", marginRight: 8 }}>●</span>
                  {groupByType ? licenseInfo?.planTier ?? "Enterprise" : "Aktif"}
                </span>
                <strong style={{ color: "#fafafa" }}>{total}</strong>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Cihazlarınız */}
        <div className="card" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: 8, background: "rgba(59,130,246,0.12)", color: "#60a5fa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>
              🖥
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#fafafa" }}>Cihazlarınız</div>
              <div style={{ fontSize: 12, color: "#a1a1aa" }}>{used} / {total} lisans kullanılıyor</div>
            </div>
          </div>
          <button onClick={() => onNavigate("agents")} style={primaryBtn}>
            Agent&apos;ları Görüntüle
          </button>
        </div>

        {/* Card 4: Ek paketler */}
        <div className="card" style={{ padding: "16px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: 8, background: "rgba(168,85,247,0.12)", color: "#c084fc", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>
              🧩
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 600, color: "#fafafa" }}>Ek paketler</div>
              <div style={{ fontSize: 12, color: "#a1a1aa" }}>Kuruluşunuza atanmış ek paketler.</div>
            </div>
          </div>
          {licenseInfo?.addons?.length ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {licenseInfo.addons.map((a) => (
                <span key={a.id} style={badgeStyle("#14532d", "#86efac")}>{a.name}</span>
              ))}
            </div>
          ) : (
            <span style={{ fontSize: 13, color: "#71717a" }}>Atanmış ek paket yok.</span>
          )}
        </div>

        {/* Card 5: Ödeme Geçmişi */}
        <div className="card" style={{ padding: 20 }}>
          <h2 style={{ margin: "0 0 14px", fontSize: 16, fontWeight: 600 }}>Ödeme Geçmişi</h2>
          {!licenseInfo?.orders?.length ? (
            <div style={{ padding: "32px 16px", textAlign: "center", color: "#a1a1aa" }}>
              <div style={{ fontSize: 28, marginBottom: 8, opacity: 0.6 }}>💳</div>
              <div style={{ fontSize: 13 }}>Ödeme işlemi bulunamadı</div>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                  <th style={{ padding: "8px 10px" }}>Tarih</th>
                  <th style={{ padding: "8px 10px" }}>İşlem</th>
                  <th style={{ padding: "8px 10px" }}>Plan / Paket</th>
                  <th style={{ padding: "8px 10px" }}>Koltuk</th>
                  <th style={{ padding: "8px 10px" }}>Tutar</th>
                  <th style={{ padding: "8px 10px" }}>Durum</th>
                </tr>
              </thead>
              <tbody>
                {licenseInfo.orders.map((o) => (
                  <tr key={o.id} style={{ borderBottom: "1px solid #27272a" }}>
                    <td style={{ padding: "9px 10px", color: "#a1a1aa" }}>{new Date(o.createdAtUtc).toLocaleString("tr-TR")}</td>
                    <td style={{ padding: "9px 10px", color: "#fafafa", fontWeight: 500 }}>{o.orderType}</td>
                    <td style={{ padding: "9px 10px", color: "#d4d4d8" }}>{o.addonName || o.planTier}</td>
                    <td style={{ padding: "9px 10px", color: "#d4d4d8" }}>{o.seats > 0 ? o.seats : "—"}</td>
                    <td style={{ padding: "9px 10px", color: "#fafafa", fontWeight: 600 }}>${o.totalUsd.toLocaleString("tr-TR")}</td>
                    <td style={{ padding: "9px 10px" }}><span style={badgeStyle("#14532d", "#86efac")}>{o.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. SATIN AL
  // =========================================================================
  const currentSeats = licenseInfo?.totalSeats ?? 0;
  const basicUnit = unitPriceFor("Basic", basicSeats);
  const standardUnit = unitPriceFor("Standard", standardSeats);
  const enterpriseUnit = unitPriceFor("Enterprise", enterpriseSeats);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {toast && <div style={toastStyle}>{toast}</div>}

      {/* Centered Hero */}
      <div style={{ textAlign: "center", paddingTop: 6 }}>
        <h1 style={{ margin: "0 0 8px", fontSize: 26, fontWeight: 700, color: "#fafafa" }}>
          İşletmeniz İçin Doğru Planı Seçin
        </h1>
        <p style={{ margin: "0 auto 18px", maxWidth: 620, fontSize: 13, color: "#a1a1aa" }}>
          Küçük ekiplerden büyük kuruluşlara kadar her ölçekte çalışan, ihtiyacınıza göre büyüyen planlar.
        </p>
        <div style={{ display: "inline-flex", background: "#18181b", border: "1px solid #27272a", borderRadius: 999, padding: 4, gap: 4 }}>
          <button
            disabled
            style={{ border: "none", borderRadius: 999, padding: "7px 18px", fontSize: 13, background: "transparent", color: "#52525b", cursor: "not-allowed" }}
          >
            Aylık
          </button>
          <button
            style={{ border: "none", borderRadius: 999, padding: "7px 18px", fontSize: 13, fontWeight: 600, background: "#3b82f6", color: "#fff", cursor: "pointer" }}
          >
            Yıllık
          </button>
        </div>
        <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 10 }}>
          Aktif yıllık lisansınız bulunmaktadır. Aylık plana geçiş yapılamaz.
        </div>
      </div>

      {/* 4-Column Pricing Card Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16, alignItems: "start" }}>
        {/* FREE */}
        <div className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fafafa" }}>FREE</div>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>Küçük ekipler için ideal başlangıç noktası</div>
          </div>
          <div>
            <span style={{ fontSize: 28, fontWeight: 700, color: "#fafafa" }}>$0</span>
            <span style={{ fontSize: 12, color: "#a1a1aa" }}> /yıl · lisans başına</span>
          </div>
          <div><span style={badgeStyle("#27272a", "#e4e4e7")}>5 Lisans</span></div>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>Yıllık Toplam <strong style={{ color: "#fafafa" }}>$0/yıl</strong></div>
          <button disabled style={{ ...secondaryBtn, width: "100%", opacity: 0.5, cursor: "not-allowed" }}>
            Aktif lisansınız var
          </button>
          <FeatureList items={FREE_FEATURES} />
        </div>

        {/* BASIC */}
        <div className="card" style={{ padding: 20, borderColor: "#f97316", display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fafafa" }}>BASIC</div>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>Büyüyen işletmeler için gelişmiş özellikler</div>
          </div>
          <div>
            <span style={{ fontSize: 28, fontWeight: 700, color: "#fafafa" }}>${basicUnit}</span>
            <span style={{ fontSize: 12, color: "#a1a1aa" }}> /yıl · lisans başına</span>
          </div>
          <SeatCalculator
            open={openCalc === "Basic"}
            onToggle={() => setOpenCalc((p) => (p === "Basic" ? null : "Basic"))}
            seats={basicSeats}
            minSeats={currentSeats}
            onChange={setBasicSeats}
          />
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>
            Yıllık Toplam <strong style={{ color: "#fafafa" }}>${Math.round(basicUnit * basicSeats).toLocaleString("tr-TR")}/yıl</strong>
          </div>
          <button disabled style={{ ...secondaryBtn, width: "100%", opacity: 0.5, cursor: "not-allowed" }}>
            Aktif lisansınız var
          </button>
          <div style={deskInfoBox}>
            Her 1 lisans için 1 BT Takip Desk oturumu · <strong>Toplam {basicSeats} Desk oturumu</strong>
          </div>
          <FeatureList items={BASIC_FEATURES} />
        </div>

        {/* STANDARD */}
        <div className="card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fafafa" }}>STANDARD</div>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>Kurumsal ölçekte tam kontrol ve öncelikli destek</div>
          </div>
          <div>
            <span style={{ fontSize: 28, fontWeight: 700, color: "#fafafa" }}>${standardUnit}</span>
            <span style={{ fontSize: 12, color: "#a1a1aa" }}> /yıl · lisans başına</span>
          </div>
          <SeatCalculator
            open={openCalc === "Standard"}
            onToggle={() => setOpenCalc((p) => (p === "Standard" ? null : "Standard"))}
            seats={standardSeats}
            minSeats={currentSeats}
            onChange={setStandardSeats}
          />
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>
            Yıllık Toplam <strong style={{ color: "#fafafa" }}>${Math.round(standardUnit * standardSeats).toLocaleString("tr-TR")}/yıl</strong>
          </div>
          <button disabled style={{ ...secondaryBtn, width: "100%", opacity: 0.5, cursor: "not-allowed" }}>
            Aktif lisansınız var
          </button>
          <div style={deskInfoBox}>
            Her 1 lisans için 1 BT Takip Desk oturumu · <strong>Toplam {standardSeats} Desk oturumu</strong>
          </div>
          <FeatureList items={STANDARD_FEATURES} />
        </div>

        {/* ENTERPRISE */}
        <div className="card" style={{ padding: 20, borderColor: "#3b82f6", position: "relative", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ position: "absolute", top: -11, right: 16 }}>
            <span style={badgeStyle("#16a34a", "#fff")}>Mevcut Planınız</span>
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fafafa" }}>ENTERPRİSE</div>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>Kurumsal ölçekte tam kontrol ve öncelikli destek</div>
          </div>
          <div>
            <span style={{ fontSize: 28, fontWeight: 700, color: "#fafafa" }}>${enterpriseUnit}</span>
            <span style={{ fontSize: 12, color: "#a1a1aa" }}> /yıl · lisans başına</span>
          </div>
          <SeatCalculator
            open={openCalc === "Enterprise"}
            onToggle={() => setOpenCalc((p) => (p === "Enterprise" ? null : "Enterprise"))}
            seats={enterpriseSeats}
            minSeats={currentSeats}
            onChange={setEnterpriseSeats}
          />
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>
            Yıllık Toplam <strong style={{ color: "#fafafa" }}>${Math.round(enterpriseUnit * enterpriseSeats).toLocaleString("tr-TR")}/yıl</strong>
          </div>
          <button
            disabled={submittingOrder}
            onClick={() =>
              submitPurchaseOrder({
                planTier: "Enterprise",
                seats: enterpriseSeats,
                unitPriceUsd: enterpriseUnit,
                totalUsd: Math.round(enterpriseUnit * enterpriseSeats),
                orderType: "Koltuk Ekle"
              })
            }
            style={{ ...primaryBtn, width: "100%" }}
          >
            {submittingOrder ? "İşleniyor..." : "Koltuk Ekle"}
          </button>
          <div style={deskInfoBox}>
            Her 1 lisans için 1 BT Takip Desk oturumu · <strong>Toplam {enterpriseSeats} Desk oturumu</strong>
          </div>
          <FeatureList items={ENTERPRISE_FEATURES} />
        </div>
      </div>

      {/* Hacim İndirimleri */}
      <div className="card" style={{ padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Hacim İndirimleri</h2>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>Daha fazla lisans alın, daha fazla tasarruf edin.</div>
          </div>
          <div style={{ display: "inline-flex", background: "#141416", border: "1px solid #27272a", borderRadius: 8, padding: 3, gap: 4 }}>
            {(["Basic", "Standard", "Enterprise"] as const).map((tier) => (
              <button
                key={tier}
                onClick={() => setDiscountTab(tier)}
                style={{
                  border: "none",
                  borderRadius: 6,
                  padding: "6px 14px",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  background: discountTab === tier ? "#3b82f6" : "transparent",
                  color: discountTab === tier ? "#fff" : "#a1a1aa"
                }}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
              <th style={{ padding: "9px 12px" }}>Lisans Miktarı</th>
              <th style={{ padding: "9px 12px" }}>$ / lisans/yıl</th>
              <th style={{ padding: "9px 12px" }}>İndirim</th>
            </tr>
          </thead>
          <tbody>
            {VOLUME_DISCOUNTS[discountTab].map((row) => (
              <tr key={row.range} style={{ borderBottom: "1px solid #27272a" }}>
                <td style={{ padding: "10px 12px", color: "#fafafa", fontWeight: 500 }}>{row.range}</td>
                <td style={{ padding: "10px 12px", color: "#e4e4e7" }}>{row.price}</td>
                <td style={{ padding: "10px 12px" }}>
                  <span style={badgeStyle(row.discount === "%0" ? "#27272a" : "#14532d", row.discount === "%0" ? "#a1a1aa" : "#86efac")}>
                    {row.discount}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Ek Paketler */}
      <div>
        <h2 style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700 }}>Ek paketler</h2>
        <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 12 }}>
          Müşteri lisansına ek paket ekleyin. Ücret, lisansın kalan süresine göre hesaplanır.
        </div>
        <div className="card" style={{ padding: 18, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 14 }}>
          <div>
            <h3 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 600 }}>Oturum kaydı</h3>
            <div style={{ fontSize: 13, color: "#d4d4d8" }}>BT Takip Desk web viewer oturumlarını buluta kaydeder.</div>
            <div style={{ fontSize: 11, color: "#a1a1aa", marginTop: 4 }}>
              Fiyat, ödeme adımında lisansınızın kalan süresine göre hesaplanır.
            </div>
          </div>
          <button
            disabled={submittingOrder}
            onClick={() =>
              submitPurchaseOrder({
                planTier: licenseInfo?.planTier ?? "Enterprise",
                seats: 0,
                unitPriceUsd: 0,
                totalUsd: 0,
                orderType: "Ek Paket",
                addonName: "Oturum kaydı"
              })
            }
            style={primaryBtn}
          >
            Satın al
          </button>
        </div>
      </div>

      {/* Footer Trust Bar */}
      <div style={{ textAlign: "center", padding: "12px 0 6px", borderTop: "1px solid #27272a" }}>
        <div style={{ display: "flex", justifyContent: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
          <span style={badgeStyle("#27272a", "#e4e4e7")}>🔒 256-bit SSL</span>
          <span style={badgeStyle("#27272a", "#e4e4e7")}>PaynKolay</span>
          <span style={badgeStyle("#27272a", "#e4e4e7")}>Mastercard / Visa</span>
        </div>
        <div style={{ fontSize: 12, color: "#71717a" }}>
          Kredi kartı bilgileriniz şifrelenerek iletilir. İstediğiniz zaman iptal edebilirsiniz.
        </div>
      </div>
    </div>
  );
}

function SeatCalculator({
  open,
  onToggle,
  seats,
  minSeats,
  onChange
}: {
  open: boolean;
  onToggle: () => void;
  seats: number;
  minSeats: number;
  onChange: (n: number) => void;
}) {
  const presets = [50, 125, 250, 375, 500];
  return (
    <div style={{ border: "1px solid #27272a", borderRadius: 8, background: "#141416", overflow: "hidden" }}>
      <button
        type="button"
        onClick={onToggle}
        style={{
          width: "100%",
          background: "transparent",
          border: "none",
          padding: "9px 11px",
          color: "#d4d4d8",
          fontSize: 12,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          cursor: "pointer"
        }}
      >
        <span>Lisans Sayısını Ayarla · {seats} koltuk · mevcut {minSeats}</span>
        <span>{open ? "▲" : "▼"}</span>
      </button>
      {open && (
        <div style={{ padding: "10px 11px", borderTop: "1px solid #27272a", display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ fontSize: 11, color: "#a1a1aa" }}>Toplam koltuk (mevcut koltuklarınız dahil)</div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" onClick={() => onChange(Math.max(minSeats, seats - 5))} style={ghostBtn}>−</button>
            <input
              type="number"
              min={minSeats}
              max={1000}
              value={seats}
              onChange={(e) => onChange(Math.max(minSeats, Number(e.target.value) || minSeats))}
              style={{ ...inputStyle, textAlign: "center", padding: "5px 8px" }}
            />
            <button type="button" onClick={() => onChange(Math.min(1000, seats + 5))} style={ghostBtn}>+</button>
          </div>
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onChange(Math.max(minSeats, p))}
                style={{
                  ...ghostBtn,
                  padding: "3px 7px",
                  fontSize: 11,
                  borderColor: seats === p ? "#3b82f6" : "#27272a",
                  color: seats === p ? "#60a5fa" : "#a1a1aa"
                }}
              >
                {p}
              </button>
            ))}
          </div>
          <input
            type="range"
            min={Math.max(minSeats, 50)}
            max={500}
            value={Math.min(500, Math.max(Math.max(minSeats, 50), seats))}
            onChange={(e) => onChange(Number(e.target.value))}
            style={{ width: "100%" }}
          />
          <div style={{ fontSize: 11, color: "#71717a" }}>Mevcut {minSeats} koltuğun altına inilemez</div>
        </div>
      )}
    </div>
  );
}

function FeatureList({ items }: { items: string[] }) {
  return (
    <div style={{ borderTop: "1px solid #27272a", paddingTop: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "#d4d4d8", marginBottom: 8 }}>Dahil Özellikler</div>
      <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 }}>
        {items.map((f) => (
          <li key={f} style={{ fontSize: 12, color: "#a1a1aa", display: "flex", gap: 7 }}>
            <span style={{ color: "#22c55e" }}>✓</span>
            <span>{f}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatBox({ title, value, sub, right }: { title: string; value: string; sub?: string; right?: string }) {
  return (
    <div className="card" style={{ padding: "14px 16px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: 12, color: "#a1a1aa" }}>{title}</span>
        {right && <span style={{ fontSize: 12, color: "#71717a" }}>{right}</span>}
      </div>
      <div style={{ fontSize: 22, fontWeight: 700, color: "#fafafa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {value}
      </div>
      {sub && <div style={{ fontSize: 11, color: "#71717a", marginTop: 4 }}>{sub}</div>}
    </div>
  );
}

const primaryBtn: React.CSSProperties = {
  background: "#3b82f6",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  padding: "8px 14px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer"
};

const secondaryBtn: React.CSSProperties = {
  background: "#27272a",
  color: "#e4e4e7",
  border: "1px solid #3f3f46",
  borderRadius: 8,
  padding: "8px 14px",
  fontSize: 13,
  fontWeight: 500,
  cursor: "pointer"
};

const ghostBtn: React.CSSProperties = {
  background: "transparent",
  color: "#d4d4d8",
  border: "1px solid #27272a",
  borderRadius: 6,
  padding: "5px 10px",
  fontSize: 12,
  cursor: "pointer"
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#18181b",
  border: "1px solid #27272a",
  borderRadius: 8,
  padding: "8px 11px",
  color: "#fafafa",
  fontSize: 13,
  outline: "none"
};

const deskInfoBox: React.CSSProperties = {
  padding: "9px 11px",
  borderRadius: 8,
  background: "rgba(59,130,246,0.08)",
  border: "1px solid rgba(59,130,246,0.25)",
  fontSize: 11,
  color: "#93c5fd",
  lineHeight: 1.4
};

const badgeStyle = (bg: string, color: string): React.CSSProperties => ({
  display: "inline-block",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 600,
  background: bg,
  color
});

const toastStyle: React.CSSProperties = {
  position: "fixed",
  bottom: 20,
  right: 20,
  background: "#18181b",
  border: "1px solid #3b82f6",
  color: "#fafafa",
  padding: "10px 16px",
  borderRadius: 8,
  fontSize: 13,
  zIndex: 80,
  boxShadow: "0 10px 25px rgba(0,0,0,0.4)"
};
