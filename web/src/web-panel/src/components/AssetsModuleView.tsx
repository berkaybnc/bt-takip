"use client";

import React, { useState } from "react";
import { authFetch } from "../lib/authFetch";
import { downloadExcelTable, downloadMultiSheetExcel } from "../lib/excelExport";
import {
  CredentialSummary,
  DeviceSummary,
  ManualAsset,
  SoftwareLicense,
  WarrantyRecord
} from "../types/api";

export type AssetPageMode = "inventory" | "trash" | "licenses" | "warranties" | "vault";

const ASSET_TYPES = ["Bilgisayar", "Dizüstü", "Tablet", "Sunucu", "Ağ Cihazı", "Yönlendirici", "Anahtar", "Monitör", "Yazıcı", "Tarayıcı"];
const ASSET_STATUSES = ["Aktif", "Bakımda", "Onarımda", "Emekli", "Rezerve", "İmha Edildi"];
const PROTOCOLS: { id: string; port: number }[] = [
  { id: "RDP", port: 3389 },
  { id: "SSH", port: 22 },
  { id: "HTTPS", port: 443 },
  { id: "HTTP", port: 80 },
  { id: "VNC", port: 5900 },
  { id: "TELNET", port: 23 },
  { id: "OTHER", port: 0 }
];

export function AssetsModuleView({
  apiBase,
  mode,
  devices,
  assets,
  deletedAssets,
  licenses,
  warranties,
  vaultItems,
  onSelectAgent,
  onReload
}: {
  apiBase: string;
  mode: AssetPageMode;
  devices: DeviceSummary[];
  assets: ManualAsset[];
  deletedAssets: ManualAsset[];
  licenses: SoftwareLicense[];
  warranties: WarrantyRecord[];
  vaultItems: CredentialSummary[];
  onSelectAgent: (d: DeviceSummary) => void;
  onReload: () => void;
}) {
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");

  // Inventory state
  const [invTypeFilter, setInvTypeFilter] = useState("all");
  const [invStatusFilter, setInvStatusFilter] = useState("all");
  const [invSourceFilter, setInvSourceFilter] = useState("all");
  const [showDeletedInv, setShowDeletedInv] = useState(mode === "trash");
  const [showAddAssetModal, setShowAddAssetModal] = useState(false);
  const [assetModalTab, setAssetModalTab] = useState<"basic" | "assign" | "specs" | "device" | "creds" | "notes" | "tag">("basic");
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [printFormat, setPrintFormat] = useState<"detail" | "roll" | "a4">("detail");
  const [showCustomFieldsModal, setShowCustomFieldsModal] = useState(false);
  const [customFields, setCustomFields] = useState<string[]>([]);
  const [newCustomField, setNewCustomField] = useState("");
  const [aName, setAName] = useState("");
  const [aType, setAType] = useState("Bilgisayar");
  const [aModel, setAModel] = useState("");
  const [aVendor, setAVendor] = useState("");
  const [aSerial, setASerial] = useState("");
  const [aStatus, setAStatus] = useState("Aktif");
  const [aAssigned, setAAssigned] = useState("");
  const [aDept, setADept] = useState("");
  const [aNotes, setANotes] = useState("");

  // License state
  const [licStatusFilter, setLicStatusFilter] = useState<"all" | "active" | "expiring" | "expired">("all");
  const [showAddLicModal, setShowAddLicModal] = useState(false);
  const [lName, setLName] = useState("");
  const [lVendor, setLVendor] = useState("");
  const [lKey, setLKey] = useState("");
  const [lType, setLType] = useState("Kutu / Retail");
  const [lSeats, setLSeats] = useState(1);
  const [lExpiry, setLExpiry] = useState("");
  const [lDeviceIds, setLDeviceIds] = useState<string[]>([]);
  const [lPurchaseDate, setLPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [lCompany, setLCompany] = useState("");
  const [lLocation, setLLocation] = useState("");
  const [lStorageLoc, setLStorageLoc] = useState("");
  const [lPerson, setLPerson] = useState("");
  const [lMsAccount, setLMsAccount] = useState("");
  const [lMsPassword, setLMsPassword] = useState("");
  const [lNotes, setLNotes] = useState("");
  const [lBirthDate, setLBirthDate] = useState("");

  // Warranty state
  const [warStatusFilter, setWarStatusFilter] = useState("all");
  const [showAddWarModal, setShowAddWarModal] = useState(false);
  const [wAgentMode, setWAgentMode] = useState<"single" | "multi">("single");
  const [wAgentName, setWAgentName] = useState("");
  const [wAssetName, setWAssetName] = useState("");
  const [wSerial, setWSerial] = useState("");
  const [wVendor, setWVendor] = useState("");
  const [wExpiry, setWExpiry] = useState("");

  // Vault state
  const [vaultProtoFilter, setVaultProtoFilter] = useState("all");
  const [showAddVaultModal, setShowAddVaultModal] = useState(false);
  const [vTitle, setVTitle] = useState("");
  const [vProto, setVProto] = useState("RDP");
  const [vHost, setVHost] = useState("");
  const [vPort, setVPort] = useState(3389);
  const [vUser, setVUser] = useState("");
  const [vSecret, setVSecret] = useState("");
  const [vShowSecret, setVShowSecret] = useState(false);
  const [vDesc, setVDesc] = useState("");
  const [vVis, setVVis] = useState<"Özel" | "Organizasyon" | "Paylaşımlı">("Organizasyon");
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, string>>({});

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2800);
  };

  // ===================== 1. ENVANTER (& ÇÖP KUTUSU) =====================
  if (mode === "inventory" || mode === "trash") {
    const isTrashView = mode === "trash" || showDeletedInv;

    // Combine real connected Agents + Manual Assets into unified inventory rows
    const unifiedRows = (() => {
      if (isTrashView) {
        return deletedAssets.map((a) => ({
          id: a.id,
          assetTag: a.assetTag,
          name: a.name,
          assignedUser: a.manufacturer || "-",
          type: a.deviceType || "Bilgisayar",
          source: "Manuel",
          cpu: "-",
          ram: "-",
          storage: "-",
          serial: a.serialNumber || "-",
          status: "Silindi",
          department: a.department || "-",
          agentName: "-",
          isManual: true,
          deviceObj: null as DeviceSummary | null
        }));
      }

      const fromAgents = devices.map((d, i) => {
        const inv = d.latestInventory;
        const totalDiskGb = Math.round((inv?.disks ?? []).reduce((s, dk) => s + (dk.totalGb || 0), 0));
        return {
          id: d.deviceId,
          assetTag: `MED-AG-${new Date().getFullYear()}-${String(i + 1).padStart(4, "0")}`,
          name: d.hostname,
          assignedUser: d.activeUser || "-",
          type: d.osName === "macOS" ? "Dizüstü" : "Bilgisayar",
          source: "Ajan",
          cpu: inv?.cpuModel ? inv.cpuModel.slice(0, 26) : `${inv?.cpuCores ?? "-"} Çekirdek`,
          ram: inv && inv.totalRamMb > 0 ? `${(inv.totalRamMb / 1024).toFixed(0)} GB` : "-",
          storage: totalDiskGb > 0 ? `${totalDiskGb} GB` : "-",
          serial: inv?.serialNumber || "-",
          status: d.isOnline ? "Aktif" : "Aktif",
          department: d.department || "-",
          agentName: d.hostname,
          isManual: false,
          deviceObj: d
        };
      });

      const fromManual = assets.map((a) => ({
        id: a.id,
        assetTag: a.assetTag,
        name: a.name,
        assignedUser: a.manufacturer || "-",
        type: a.deviceType || "Bilgisayar",
        source: "Manuel",
        cpu: "-",
        ram: "-",
        storage: "-",
        serial: a.serialNumber || "-",
        status: "Aktif",
        department: a.department || "-",
        agentName: "-",
        isManual: true,
        deviceObj: null as DeviceSummary | null
      }));

      return [...fromAgents, ...fromManual];
    })();

    const filtered = unifiedRows.filter((r) => {
      if (invTypeFilter !== "all" && r.type !== invTypeFilter) return false;
      if (invStatusFilter !== "all" && r.status !== invStatusFilter) return false;
      if (invSourceFilter !== "all" && r.source !== invSourceFilter) return false;
      if (search.trim() && !`${r.assetTag} ${r.name} ${r.assignedUser} ${r.serial} ${r.department}`.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });

    const exportInventoryCsv = () => {
      const trackedApps: { col: string; keywords: string[] }[] = [
        { col: "Office", keywords: ["microsoft 365", "microsoft office", "office ", "libreoffice", "wps office", "excel", "word"] },
        { col: "Creo", keywords: ["creo", "ptc creo", "pro/engineer"] },
        { col: "GStarCAD", keywords: ["gstarcad", "gstar cad"] },
        { col: "SolidWorks", keywords: ["solidworks", "solid works"] },
        { col: "AutoCAD", keywords: ["autocad", "autodesk autocad"] },
        { col: "NavisWorks", keywords: ["navisworks"] },
        { col: "Netsis", keywords: ["netsis"] },
        { col: "Logo Epheus", keywords: ["logo epheus", "epheus", "logo tiger", "logo go", "logo j-platform", "logo "] },
        { col: "Fluid Drive", keywords: ["fluid drive", "fluiddrive", "fluidsim"] },
        { col: "Festo Design", keywords: ["festo design", "festo"] },
        { col: "By Base", keywords: ["by base", "bybase", "bysoft"] },
        { col: "Bending Center Desginer Beta", keywords: ["bending center", "bendingcenter"] }
      ];

      const compactCpu = (raw?: string): string => {
        if (!raw) return "";
        if (/Family\s+\d+\s+Model\s+\d+/i.test(raw)) return "";
        return raw
          .replace(/\b\d+(th|nd|rd|st)\s+Gen\b/gi, "")
          .replace(/Intel\(R\)\s*Core\(TM\)/gi, "")
          .replace(/\b\d+-Core\b/gi, "")
          .replace(/Intel\(R\)|AMD|Core\(TM\)|Processor|CPU\s*@.*$|with\s+Radeon.*$|\(R\)|\(TM\)/gi, "")
          .replace(/\s+/g, " ")
          .trim();
      };

      const compactRam = (totalRamMb?: number, ramType?: string): string => {
        if (!totalRamMb || totalRamMb <= 0) return "";
        let gb = Math.round(totalRamMb / 1024);
        // Snap hardware-reserved OS RAM to physical stick size (e.g. 15 -> 16, 31 -> 32, 7 -> 8)
        const std = [4, 8, 12, 16, 24, 32, 48, 64, 96, 128, 256];
        const snapped = std.find((s) => Math.abs(s - gb) <= 1);
        if (snapped) gb = snapped;
        return ramType ? `${gb}GB ${ramType}` : `${gb}GB`;
      };

      const compactGpu = (raw?: string): string => {
        if (!raw || /bilinmiyor|microsoft basic|remote display|parsec|virtual/i.test(raw)) return "";
        return raw
          .replace(/NVIDIA\s*GeForce|NVIDIA|AMD\s*Radeon(\(TM\))?|Intel\(R\)|\(R\)|\(TM\)|Graphics|Series|Laptop\s+GPU/gi, "")
          .replace(/\s+/g, " ")
          .trim();
      };

      const compactDisks = (disks?: { totalGb: number }[]): string => {
        if (!disks || disks.length === 0) return "";
        const valid = disks.filter((dk) => Number.isFinite(dk.totalGb) && dk.totalGb >= 20);
        if (valid.length === 0) return "";
        return valid
          .map((dk) => {
            if (dk.totalGb >= 900) {
              const tb = dk.totalGb / 1000;
              return `${tb >= 1.8 ? Math.round(tb) : Number(tb.toFixed(1)).toString().replace(/\.0$/, "")}TB`;
            }
            return `${Math.round(dk.totalGb)}GB`;
          })
          .join("+");
      };

      const compactOs = (osName?: string, licStatus?: string): string => {
        let base = (osName || "-").replace(/\s*\([^)]*\)/g, "").replace(/\b2[1-9]H[12]\b/gi, "").replace(/\s+/g, " ").trim();
        if (!base) base = "-";
        if (licStatus && /lisansl[ıi]/i.test(licStatus)) return `${base} (Lisanslı)`;
        if (licStatus && /lisanss[ıi]z|bildirim/i.test(licStatus)) return `${base} (Lisanssız)`;
        return base;
      };

      const detectPcType = (d?: DeviceSummary | null): string => {
        const inv = d?.latestInventory;
        if (inv?.chassisType && inv.chassisType !== "-") return inv.chassisType;
        const mdl = `${inv?.model || ""} ${inv?.manufacturer || ""}`.toLowerCase();
        if (/book|laptop|latitude|thinkpad|ideapad|zenbook|vivobook|probook|elitebook|pavilion|inspiron|vostro|yoga|surface/i.test(mdl))
          return "Laptop";
        if ((inv?.osName || d?.osName || "").toLowerCase().includes("server")) return "Sunucu";
        return "Masaüstü";
      };

      const resolveManualUser = (d?: DeviceSummary | null): string => {
        if (d?.assignedUser && d.assignedUser.trim()) return d.assignedUser.trim();
        const act = (d?.activeUser || "").trim();
        if (!act || act === "-" || act.endsWith("$") || /^(system|root|nt authority|local service|network service|administrator|admin)$/i.test(act))
          return "-";
        if (d?.hostname && act.toLowerCase() === d.hostname.toLowerCase()) return "-";
        return act;
      };

      const isSystemOrDriverApp = (name: string, publisher?: string): boolean => {
        const n = name.toLowerCase();
        const p = (publisher || "").toLowerCase();
        const sysNamePatterns = [
          "microsoft visual c++",
          "microsoft .net",
          "windows sdk",
          "windows software development",
          "microsoft edge webview",
          "microsoft update",
          "security update",
          "update for ",
          "hotfix",
          "microsoft onedrive",
          "teams meeting add-in",
          "windows pc health",
          "clickonce",
          "visual studio",
          "iis ",
          "windows subsystem",
          "powershell",
          "intel(r) ",
          "intel ",
          "nvidia graphics",
          "nvidia audio",
          "nvidia physx",
          "nvidia frameview",
          "nvidia usbc",
          "realtek",
          "amd chipset",
          "amd software",
          "vulkan",
          "directx",
          "openal",
          "bonjour",
          "apple application support",
          "apple mobile device",
          "dell supportassist",
          "dell command",
          "hp support",
          "hp documentation",
          "lenovo vantage",
          "lenovo system",
          "asus system",
          "microsoft gameinput",
          "xbox",
          "cortana",
          "bing",
          "msxml",
          "odbc driver",
          "ole db",
          "vss writer",
          "runtime",
          "redistributable",
          "driver",
          "bt takip"
        ];
        if (sysNamePatterns.some((pat) => n.includes(pat))) return true;
        if (/kb\d{5,}/i.test(n)) return true;
        if (p.includes("microsoft corporation") && !/(office|365|visio|project|sql server|power bi|teams)/i.test(n)) return true;
        return false;
      };

      // ===== 1. SEKME: Bilgisayarlar =====
      const pcHeaders = [
        "PC İsmi",
        "Kullanıcı",
        "Eski Kullanıcı",
        "Lokasyon",
        "Departman",
        "Mail",
        "Hesap Türü",
        "PC Tipi",
        "Pc Özellikleri",
        "Mac Adresi",
        "İşletim Sistemi",
        "Office",
        "Antivirüs",
        "Notlar",
        "Creo",
        "GStarCAD",
        "SolidWorks",
        "AutoCAD",
        "NavisWorks",
        "Netsis",
        "Logo Epheus",
        "Fluid Drive",
        "Festo Design",
        "By Base",
        "Bending Center Desginer Beta",
        "Diğer Programlar",
        "BIOS Sürümü"
      ];

      const agentRows = filtered.filter((r) => !r.isManual);
      const pcRows: (string | number)[][] = [];
      const extraDeviceLicRows: (string | number)[][] = [];
      const msSeen = new Set<string>();
      const msRows: (string | number)[][] = [];

      const addMsAccount = (acct?: string, pwd?: string) => {
        const clean = (acct || "").trim();
        if (!clean || clean === "-" || msSeen.has(clean.toLowerCase())) return;
        msSeen.add(clean.toLowerCase());
        msRows.push([clean, (pwd || "").trim() || "-"]);
      };

      for (const r of agentRows) {
        const d = r.deviceObj;
        const inv = d?.latestInventory;
        const primaryNic =
          inv?.networkInterfaces?.find((n) => n.status === "Up" && n.ipAddress && !n.ipAddress.startsWith("169.254.")) ??
          inv?.networkInterfaces?.[0];

        const pcSpecs = inv
          ? [
              compactCpu(inv.cpuModel),
              compactGpu(inv.gpuModel),
              compactRam(inv.totalRamMb, inv.ramType),
              compactDisks(inv.disks)
            ]
              .filter(Boolean)
              .join(" ")
          : "-";

        const ipLoc = d?.location ? [d.location.city, d.location.country].filter(Boolean).join(", ") : "";
        const locationText = d?.physicalLocation?.trim() || ipLoc || "-";
        const osText = compactOs(inv?.osName || d?.osName, inv?.osLicenseStatus);
        const userDisplay = resolveManualUser(d);

        const swList = inv?.installedSoftware ?? [];
        const deviceAssignedLics = d
          ? licenses.filter((l) => (l.assignedDeviceIds ?? []).includes(d.deviceId))
          : [];
        const matchedNames = new Set<string>();
        const appValues: Record<string, string> = {};

        for (const app of trackedApps) {
          const hit = swList.find((s) => app.keywords.some((kw) => s.name.toLowerCase().includes(kw)));
          const assignedLic = deviceAssignedLics.find((l) =>
            app.keywords.some((kw) => l.softwareName.toLowerCase().includes(kw)) ||
            l.softwareName.toLowerCase().includes(app.col.toLowerCase())
          );

          let baseVal = "Yok";
          if (app.col === "Office" && inv?.officeLicenseInfo && inv.officeLicenseInfo !== "-") {
            baseVal = inv.officeLicenseInfo;
            if (hit) matchedNames.add(hit.name);
          } else if (hit) {
            matchedNames.add(hit.name);
            baseVal = hit.version && hit.version !== "-" && hit.version !== "Installed"
              ? `Var (${hit.version})`
              : "Var";
          }

          if (assignedLic && assignedLic.licenseKey && assignedLic.licenseKey !== "-") {
            appValues[app.col] = baseVal === "Yok"
              ? `Lisanslı (Key: ${assignedLic.licenseKey})`
              : `${baseVal} | Key: ${assignedLic.licenseKey}`;
          } else if (hit?.licenseInfo && baseVal !== "Yok" && app.col !== "Office") {
            appValues[app.col] = `${baseVal} | ${hit.licenseInfo}`;
          } else {
            appValues[app.col] = baseVal;
          }
        }

        const otherApps = swList
          .filter((s) => !matchedNames.has(s.name) && !isSystemOrDriverApp(s.name, s.publisher))
          .map((s) => s.name.trim())
          .filter((v, idx, arr) => v && arr.indexOf(v) === idx)
          .slice(0, 45)
          .join(", ");

        const avRaw = (d?.antivirusStatus || "").trim();
        const avDisplay =
          !avRaw || avRaw === "Unknown" || avRaw === "Tespit Edilemedi"
            ? (osText.toLowerCase().includes("windows") ? "Windows Defender" : "-")
            : osText.toLowerCase().includes("windows") && !avRaw.toLowerCase().includes("defender")
              ? `Windows Defender + ${avRaw}`
              : avRaw;

        pcRows.push([
          r.name,
          userDisplay,
          d?.previousUser || "-",
          locationText,
          r.department,
          d?.userEmail || "-",
          d?.accountType || "-",
          detectPcType(d),
          pcSpecs || "-",
          primaryNic?.macAddress || "-",
          osText,
          appValues["Office"],
          avDisplay,
          d?.notes || "-",
          appValues["Creo"],
          appValues["GStarCAD"],
          appValues["SolidWorks"],
          appValues["AutoCAD"],
          appValues["NavisWorks"],
          appValues["Netsis"],
          appValues["Logo Epheus"],
          appValues["Fluid Drive"],
          appValues["Festo Design"],
          appValues["By Base"],
          appValues["Bending Center Desginer Beta"],
          otherApps || "-",
          inv?.biosVersion || "-"
        ]);

        const officeLic =
          deviceAssignedLics.find((l) =>
            ["office", "microsoft", "365", "word", "excel"].some((kw) => l.softwareName.toLowerCase().includes(kw)) ||
            Boolean(l.microsoftAccount)
          ) ?? deviceAssignedLics[0];

        const msAcctForDev = officeLic?.microsoftAccount || d?.microsoftAccount || "";
        const msPwdForDev = officeLic?.accountPassword || d?.microsoftPassword || "";
        addMsAccount(msAcctForDev, msPwdForDev);

        const devDate = d?.lastSeenUtc ? new Date(d.lastSeenUtc).toLocaleDateString("tr-TR") : new Date().toLocaleDateString("tr-TR");
        const devOwner = userDisplay !== "-" ? userDisplay : r.name;

        // 1) Auto-include device's Windows OS Product Key in Lisanslar sheet (if real key & not already in manual licenses)
        const osKey = (inv?.osProductKey || "").trim();
        const isRealOsKey =
          osKey.length >= 10 &&
          !osKey.toLowerCase().includes("tespit edilemedi") &&
          !osKey.toLowerCase().includes("anahtarı yok");
        const osKeyAlreadyManual = isRealOsKey && licenses.some((l) => (l.licenseKey || "").trim().toLowerCase() === osKey.toLowerCase());
        if (isRealOsKey && !osKeyAlreadyManual) {
          extraDeviceLicRows.push([
            devDate,
            d?.companyName || "-",
            locationText,
            inv?.osLicenseStatus && inv.osLicenseStatus !== "-" ? `Windows (${inv.osLicenseStatus})` : "Windows OS",
            r.name,
            devOwner,
            compactOs(inv?.osName || d?.osName, inv?.osLicenseStatus),
            d?.microsoftAccount || d?.userEmail || "-",
            d?.microsoftPassword || "-",
            osKey,
            d?.notes || "-",
            "-"
          ]);
        }

        // 2) Auto-include device's Office / Microsoft account info in Lisanslar sheet if no manual Office license row exists
        if (!officeLic && (d?.microsoftAccount || (inv?.officeLicenseInfo && inv.officeLicenseInfo !== "-"))) {
          const officeKeyMatch = (inv?.officeLicenseInfo || "").match(/Key:\s*([A-Z0-9.-]+)/i);
          extraDeviceLicRows.push([
            devDate,
            d?.companyName || "-",
            locationText,
            "Office (Cihaz)",
            r.name,
            devOwner,
            inv?.officeLicenseInfo && inv.officeLicenseInfo !== "-" ? inv.officeLicenseInfo : "Microsoft Office",
            d?.microsoftAccount || "-",
            d?.microsoftPassword || "-",
            officeKeyMatch ? officeKeyMatch[1] : "-",
            d?.notes || "-",
            "-"
          ]);
        }
      }

      // ===== 2. SEKME: Lisanslar =====
      const licHeaders = [
        "Tarih",
        "Firma",
        "Konum",
        "Lisans Tipi",
        "Saklandığı Yer",
        "İsim",
        "Yazılım Sürümü",
        "Microsoft Hesabı",
        "Şifre",
        "Key",
        "Not",
        "Doğum Tarihi"
      ];
      const licRows = [
        ...licenses.map((l) => {
          const firstDev = (l.assignedDeviceIds ?? [])
            .map((id) => devices.find((d) => d.deviceId === id))
            .find(Boolean);
          const owner = l.assignedPerson || (firstDev ? resolveManualUser(firstDev) : "-") || firstDev?.hostname || "-";
          const msAcct = l.microsoftAccount || firstDev?.microsoftAccount || "";
          const msPwd = l.accountPassword || firstDev?.microsoftPassword || "";
          addMsAccount(msAcct, msPwd);

          return [
            l.purchaseDate || (l.expiryDate ? new Date(l.expiryDate).toLocaleDateString("tr-TR") : "-"),
            l.companyName || firstDev?.companyName || "-",
            l.location || firstDev?.physicalLocation || firstDev?.location?.city || "-",
            l.tier || l.billingCycle || "-",
            l.storageLocation || firstDev?.hostname || "-",
            owner !== "-" ? owner : firstDev?.hostname || "-",
            l.softwareName || "-",
            msAcct || "-",
            msPwd || "-",
            l.licenseKey || "-",
            l.notes || "-",
            l.birthDate || "-"
          ];
        }),
        ...extraDeviceLicRows
      ];

      // ===== 3. SEKME: Microsoft Giriş Bilgileri =====
      const msHeaders = ["HESAP ADI", "ŞİFRE"];

      const cadStatusOptions = ["Var (Lisanslı)", "Var (Lisanssız)", "Yok"];
      const pcDropdowns = [
        { colIndex: 6, options: ["IMAP", "POP3", "Exchange / M365", "Webmail", "Kullanılmıyor"] }, // Hesap Türü
        { colIndex: 7, options: ["Laptop", "Masaüstü", "Sunucu", "All-in-One"] }, // PC Tipi
        { colIndex: 10, options: ["Windows 11 Pro", "Windows 11 Home", "Windows 10 Pro", "Windows 10 Home", "Windows Server 2022", "macOS", "Linux"] }, // İşletim Sistemi
        {
          colIndex: 11,
          options: [
            "Office İş 2010",
            "Office İş 2016",
            "Office İş 2019",
            "Office İş 2021",
            "Office İş 2024",
            "Office Pro Plus 2016",
            "Office Pro Plus 2019",
            "Office Pro Plus 2021",
            "Office Standart 2016",
            "Office 365",
            "Webmail",
            "Kullanılmıyor"
          ]
        }, // Office
        { colIndex: 12, options: ["Windows Defender", "Windows Defender + ESET", "Windows Defender + Kaspersky", "Windows Defender + Bitdefender", "Windows Defender + Sophos", "Yok"] }, // Antivirüs
        ...[14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24].map((idx) => ({ colIndex: idx, options: cadStatusOptions }))
      ];

      const licDropdowns = [
        { colIndex: 3, options: ["OEM", "Kutu / Retail", "Dijital / ESD", "Yıllık Abonelik", "Kurumsal / Volume", "Windows OS"] }, // Lisans Tipi
        { colIndex: 4, options: ["Kutu", "Klasör", "Mail", "Bulut", "Cihaz Üzerinde"] } // Saklandığı Yer
      ];

      void downloadMultiSheetExcel("firma-tam-envanteri.xlsx", [
        { name: "Bilgisayarlar", headers: pcHeaders, rows: pcRows, dropdowns: pcDropdowns },
        { name: "Lisanslar", headers: licHeaders, rows: licRows, dropdowns: licDropdowns },
        { name: "Microsoft Giriş Bilgileri", headers: msHeaders, rows: msRows }
      ]);
      flash("Açılır listeli 3 sekmeli Envanter Excel'i indirildi");
    };

    const submitAsset = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!aName.trim()) return;
      const r = await authFetch(`${apiBase}/api/assets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: aName.trim(),
          deviceType: aType,
          model: aModel.trim(),
          vendor: aVendor.trim(),
          serialNumber: aSerial.trim(),
          assignedTo: aAssigned.trim(),
          department: aDept.trim(),
          notes: aNotes.trim()
        })
      });
      if (r.ok) {
        setAName("");
        setAModel("");
        setAVendor("");
        setASerial("");
        setAAssigned("");
        setADept("");
        setANotes("");
        setShowAddAssetModal(false);
        flash("Yeni envanter kaydı eklendi");
        onReload();
      }
    };

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Varlıklar / {isTrashView ? "Çöp Kutusu" : "Envanter"}</div>
            <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>
              {isTrashView ? "Silinmiş Envanter" : "Envanter"}
            </h1>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {toast && <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "5px 10px", borderRadius: 7 }}>✓ {toast}</span>}
            {mode !== "trash" && (
              <button
                onClick={() => setShowDeletedInv((v) => !v)}
                className="btn-dark"
                style={{ borderColor: showDeletedInv ? "#ef4444" : "#323238" }}
              >
                🗑 Silinmiş ({deletedAssets.length})
              </button>
            )}
            <button onClick={exportInventoryCsv} style={{ background: "#16a34a", border: "none", color: "#fff", padding: "7px 12px", borderRadius: 7, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
              ⬇ Excel İndir (.xlsx)
            </button>
            <button onClick={() => setShowPrintModal(true)} className="btn-dark">
              🖨 Etiket yazdır ({filtered.length})
            </button>
            <button onClick={() => setShowCustomFieldsModal(true)} className="btn-dark">
              ⚙ Özel Alanlar
            </button>
            <button
              onClick={() => {
                setAssetModalTab("basic");
                setShowAddAssetModal(true);
              }}
              style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
            >
              + Yeni Envanter
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Envanter ara..." className="input-dark" style={{ width: 220 }} />
          <select value={invTypeFilter} onChange={(e) => setInvTypeFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Türler</option>
            {ASSET_TYPES.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <select value={invStatusFilter} onChange={(e) => setInvStatusFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Durumlar</option>
            {ASSET_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <select value={invSourceFilter} onChange={(e) => setInvSourceFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Kaynaklar</option>
            <option value="Ajan">Ajan</option>
            <option value="Manuel">Manuel</option>
            <option value="Ağ Keşfi">Ağ Keşfi</option>
            <option value="Çevre Birimi">Çevre Birimi</option>
          </select>
        </div>

        {/* Table */}
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
                <th style={{ padding: 10 }}>Varlık Etiketi</th>
                <th style={{ padding: 10 }}>Ad</th>
                <th style={{ padding: 10 }}>Zimmetli Kullanıcı</th>
                <th style={{ padding: 10 }}>Tür</th>
                <th style={{ padding: 10 }}>Kaynak</th>
                <th style={{ padding: 10 }}>CPU</th>
                <th style={{ padding: 10 }}>RAM</th>
                <th style={{ padding: 10 }}>Depolama</th>
                <th style={{ padding: 10 }}>Seri Numarası</th>
                <th style={{ padding: 10 }}>Durum</th>
                <th style={{ padding: 10 }}>Departman</th>
                <th style={{ padding: 10, textAlign: "right" }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={12} style={{ padding: 28, textAlign: "center", color: "#71717a" }}>Envanter kaydı bulunamadı.</td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 10, fontFamily: "monospace", color: "#60a5fa", whiteSpace: "nowrap" }}>
                      {r.assetTag}
                      {r.isManual && !isTrashView && (
                        <a href={`${apiBase}/api/assets/${r.id}/label.svg`} target="_blank" rel="noreferrer" title="QR Etiket" style={{ marginLeft: 6, color: "#a1a1aa", textDecoration: "none" }}>
                          ⊞
                        </a>
                      )}
                    </td>
                    <td style={{ padding: 10, fontWeight: 600, color: "#fafafa" }}>
                      {r.deviceObj ? (
                        <button onClick={() => onSelectAgent(r.deviceObj!)} style={{ background: "none", border: "none", color: "#fafafa", fontWeight: 600, cursor: "pointer", padding: 0 }}>
                          {r.name}
                        </button>
                      ) : (
                        r.name
                      )}
                    </td>
                    <td style={{ padding: 10, color: "#d4d4d8" }}>{r.assignedUser}</td>
                    <td style={{ padding: 10 }}>
                      <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 999, background: "rgba(37,99,235,0.22)", color: "#93c5fd", fontWeight: 600 }}>
                        {r.type}
                      </span>
                    </td>
                    <td style={{ padding: 10 }}>
                      <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 999, background: r.source === "Ajan" ? "rgba(147,51,234,0.25)" : "#27272a", color: r.source === "Ajan" ? "#d8b4fe" : "#d4d4d8", fontWeight: 600 }}>
                        {r.source}
                      </span>
                    </td>
                    <td style={{ padding: 10, color: "#a1a1aa" }}>{r.cpu}</td>
                    <td style={{ padding: 10, fontFamily: "monospace" }}>{r.ram}</td>
                    <td style={{ padding: 10, fontFamily: "monospace" }}>{r.storage}</td>
                    <td style={{ padding: 10, fontFamily: "monospace", color: "#a1a1aa" }}>{r.serial}</td>
                    <td style={{ padding: 10, color: r.status === "Aktif" ? "#4ade80" : "#f87171", fontWeight: 600 }}>{r.status}</td>
                    <td style={{ padding: 10, color: "#a1a1aa" }}>{r.department}</td>
                    <td style={{ padding: 10, textAlign: "right", whiteSpace: "nowrap" }}>
                      {r.deviceObj ? (
                        <button onClick={() => onSelectAgent(r.deviceObj!)} className="btn-dark" style={{ fontSize: 11, padding: "4px 8px" }}>
                          Görüntüle
                        </button>
                      ) : isTrashView ? (
                        <button
                          onClick={async () => {
                            await authFetch(`${apiBase}/api/assets/${r.id}/restore`, { method: "POST" });
                            flash("Envanter geri yüklendi");
                            onReload();
                          }}
                          className="btn-dark"
                          style={{ fontSize: 11, padding: "4px 8px", color: "#4ade80" }}
                        >
                          Geri Yükle
                        </button>
                      ) : (
                        <button
                          onClick={async () => {
                            await authFetch(`${apiBase}/api/assets/${r.id}`, { method: "DELETE" });
                            flash("Envanter silinmişlere taşındı");
                            onReload();
                          }}
                          className="btn-dark"
                          style={{ fontSize: 11, padding: "4px 8px", color: "#f87171" }}
                        >
                          Sil
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <div style={{ padding: "8px 12px", borderTop: "1px solid #242429", fontSize: 11.5, color: "#71717a" }}>
            {filtered.length > 0 ? `1–${filtered.length} / ${filtered.length}` : "0 / 0"}
          </div>
        </div>

        {/* Modal: Yeni Envanter (7 Tabs) */}
        {showAddAssetModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <form onSubmit={submitAsset} className="card" style={{ width: "100%", maxWidth: 620, padding: 22, display: "grid", gap: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <h3 style={{ margin: 0, fontSize: 17 }}>Yeni Envanter</h3>
                <button type="button" onClick={() => setShowAddAssetModal(false)} className="btn-dark">✕</button>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", borderBottom: "1px solid #26262a", paddingBottom: 8 }}>
                {([
                  ["basic", "Temel Bilgiler"],
                  ["assign", "Atama"],
                  ["specs", "Teknik Özellikler"],
                  ["device", "Cihaza Özel"],
                  ["creds", "Kimlik Bilgileri"],
                  ["notes", "Notlar"],
                  ["tag", "Varlık Etiketi"]
                ] as const).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAssetModalTab(id)}
                    className="btn-dark"
                    style={{ fontSize: 11.5, padding: "4px 9px", borderColor: assetModalTab === id ? "#3b82f6" : "#2e2e33" }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {assetModalTab === "basic" && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <input value={aName} onChange={(e) => setAName(e.target.value)} placeholder="Ad *" className="input-dark" required />
                  <select value={aType} onChange={(e) => setAType(e.target.value)} className="input-dark">
                    {ASSET_TYPES.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                  <input value={aModel} onChange={(e) => setAModel(e.target.value)} placeholder="Model *" className="input-dark" />
                  <input value={aVendor} onChange={(e) => setAVendor(e.target.value)} placeholder="Üretici *" className="input-dark" />
                  <input value={aSerial} onChange={(e) => setASerial(e.target.value)} placeholder="Seri Numarası *" className="input-dark" />
                  <select value={aStatus} onChange={(e) => setAStatus(e.target.value)} className="input-dark">
                    {ASSET_STATUSES.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              )}
              {assetModalTab === "assign" && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <input value={aAssigned} onChange={(e) => setAAssigned(e.target.value)} placeholder="Zimmetli / Atanan Kişi" className="input-dark" />
                  <input value={aDept} onChange={(e) => setADept(e.target.value)} placeholder="Departman" className="input-dark" />
                </div>
              )}
              {assetModalTab === "specs" && <div style={{ fontSize: 12.5, color: "#a1a1aa" }}>Özel teknik özellikler (CPU, RAM, Disk) ajan bağlı cihazlarda otomatik toplanır.</div>}
              {assetModalTab === "device" && <div style={{ fontSize: 12.5, color: "#a1a1aa" }}>OS, İşlemci, Bellek, Depolama ve Ekran Kartı bilgileri kaydedildikten sonra cihaz kartında görünür.</div>}
              {assetModalTab === "creds" && <div style={{ fontSize: 12.5, color: "#93c5fd" }}>ⓘ Kimlik bilgilerini &quot;Cihaz Kimlik Bilgileri&quot; sayfasından AES-256-GCM şifrelemeyle yönetebilirsiniz.</div>}
              {assetModalTab === "notes" && <textarea value={aNotes} onChange={(e) => setANotes(e.target.value)} placeholder="Notlar..." rows={4} className="input-dark" />}
              {assetModalTab === "tag" && <div style={{ fontSize: 12.5, color: "#a1a1aa" }}>Varlık etiketi (MED-2026-XXXX) kaydetme sonrasında otomatik oluşturulacaktır.</div>}

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button type="button" onClick={() => setShowAddAssetModal(false)} className="btn-dark">İptal</button>
                <button type="submit" style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 16px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                  Kaydet
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Modal: Etiket Yazdır */}
        {showPrintModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 460, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Etiket Yazdır</h3>
              {(
                [
                  ["detail", "Detaylı Liste", "QR kod + tüm envanter bilgileri"],
                  ["roll", "Etiket Yazıcı (Rulo - 50x25mm)", "Zebra, DYMO, Brother vb. etiket yazıcılar için"],
                  ["a4", "A4 Kağıt (3x7 Grid - 21 etiket/sayfa)", "Avery L7160 uyumlu standart yazıcılar için"]
                ] as const
              ).map(([id, title, sub]) => (
                <label key={id} style={{ display: "flex", gap: 10, padding: 10, borderRadius: 8, background: "#141417", border: printFormat === id ? "1px solid #3b82f6" : "1px solid #27272a", cursor: "pointer" }}>
                  <input type="radio" checked={printFormat === id} onChange={() => setPrintFormat(id)} />
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>{title}</div>
                    <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{sub}</div>
                  </div>
                </label>
              ))}
              <div style={{ fontSize: 12, color: "#a1a1aa" }}>{filtered.length} etiket basılacak</div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowPrintModal(false)} className="btn-dark">Kapat</button>
                <button
                  onClick={() => {
                    setShowPrintModal(false);
                    window.print();
                  }}
                  className="btn-accent"
                >
                  🖨 Yazdır
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Özel Alanlar */}
        {showCustomFieldsModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Özel Envanter Alanları</h3>
              <div style={{ fontSize: 12, color: "#a1a1aa" }}>Envanter öğeleriniz için özel alanlar tanımlayın</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input value={newCustomField} onChange={(e) => setNewCustomField(e.target.value)} placeholder="Alan adı (örn. Fatura No)" className="input-dark" style={{ flex: 1 }} />
                <button
                  onClick={() => {
                    if (newCustomField.trim()) {
                      setCustomFields((p) => [...p, newCustomField.trim()]);
                      setNewCustomField("");
                    }
                  }}
                  className="btn-accent"
                >
                  Alan Ekle
                </button>
              </div>
              {customFields.length === 0 ? (
                <div style={{ fontSize: 12.5, color: "#71717a" }}>Henüz özel alan tanımlanmadı.</div>
              ) : (
                customFields.map((f, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, padding: "6px 8px", background: "#141417", borderRadius: 6 }}>
                    <span>{f}</span>
                    <button onClick={() => setCustomFields((p) => p.filter((_, idx) => idx !== i))} style={{ background: "none", border: "none", color: "#f87171", cursor: "pointer" }}>✕</button>
                  </div>
                ))
              )}
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button onClick={() => setShowCustomFieldsModal(false)} className="btn-dark">Kapat</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 2. YAZILIM LİSANSLARI =====================
  if (mode === "licenses") {
    const daysUntil = (iso: string) => Math.ceil((new Date(iso).getTime() - Date.now()) / 86400000);
    const activeLics = licenses.filter((l) => daysUntil(l.expiryDate) > 30);
    const expiringLics = licenses.filter((l) => {
      const d = daysUntil(l.expiryDate);
      return d >= 0 && d <= 30;
    });
    const expiredLics = licenses.filter((l) => daysUntil(l.expiryDate) < 0);

    const filtered = licenses.filter((l) => {
      const d = daysUntil(l.expiryDate);
      if (licStatusFilter === "active" && d <= 30) return false;
      if (licStatusFilter === "expiring" && !(d >= 0 && d <= 30)) return false;
      if (licStatusFilter === "expired" && d >= 0) return false;
      if (search.trim() && !`${l.softwareName} ${l.tier} ${l.billingCycle} ${l.licenseKey}`.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Varlıklar / Yazılım Lisansları</div>
            <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Yazılım Lisansları</h1>
          </div>
          <button onClick={() => setShowAddLicModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Lisans
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          <ClickKpi active={licStatusFilter === "all"} label="Toplam" value={licenses.length} color="#60a5fa" onClick={() => setLicStatusFilter("all")} />
          <ClickKpi active={licStatusFilter === "active"} label="Aktif" value={activeLics.length} color="#4ade80" onClick={() => setLicStatusFilter("active")} />
          <ClickKpi active={licStatusFilter === "expiring"} label="Süresi Yaklaşıyor" value={expiringLics.length} color="#f59e0b" onClick={() => setLicStatusFilter("expiring")} />
          <ClickKpi active={licStatusFilter === "expired"} label="Süresi Dolmuş" value={expiredLics.length} color="#f87171" onClick={() => setLicStatusFilter("expired")} />
        </div>

        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Lisans, makine veya kullanıcı ara..." className="input-dark" style={{ maxWidth: 320 }} />

        <div className="card" style={{ padding: 16 }}>
          {filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: 30, color: "#71717a" }}>
              <div style={{ marginBottom: 10 }}>Yazılım lisansı bulunamadı</div>
              <button onClick={() => setShowAddLicModal(true)} className="btn-accent">+ Yeni Lisans</button>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 9 }}>Yazılım</th>
                  <th style={{ padding: 9 }}>Lisans Anahtarı</th>
                  <th style={{ padding: 9 }}>Atanan Cihaz (Firma)</th>
                  <th style={{ padding: 9 }}>Sağlayıcı / Tür</th>
                  <th style={{ padding: 9 }}>Koltuk</th>
                  <th style={{ padding: 9 }}>Bitiş Tarihi</th>
                  <th style={{ padding: 9, textAlign: "right" }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => {
                  const assignedDevs = (l.assignedDeviceIds ?? [])
                    .map((id) => devices.find((d) => d.deviceId === id))
                    .filter(Boolean) as DeviceSummary[];
                  return (
                  <tr key={l.id} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 9, fontWeight: 600 }}>{l.softwareName}</td>
                    <td style={{ padding: 9, fontFamily: "monospace", fontSize: 12, color: "#93c5fd" }}>{l.licenseKey || "-"}</td>
                    <td style={{ padding: 9, fontSize: 12 }}>
                      {assignedDevs.length === 0 ? (
                        <span style={{ color: "#71717a" }}>Atanmadı</span>
                      ) : (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                          {assignedDevs.map((d) => (
                            <span key={d.deviceId} style={{ background: "#141417", border: "1px solid #27272a", padding: "2px 7px", borderRadius: 5, color: "#e4e4e7" }}>
                              🏢 {d.companyName || "Firma"} · <strong>{d.hostname}</strong>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: 9, color: "#a1a1aa" }}>{l.tier || "-"} · {l.billingCycle || "-"}</td>
                    <td style={{ padding: 9, fontFamily: "monospace" }}>{assignedDevs.length}/{l.totalSeats}</td>
                    <td style={{ padding: 9 }}>{new Date(l.expiryDate).toLocaleDateString("tr-TR")}</td>
                    <td style={{ padding: 9, textAlign: "right" }}>
                      <button
                        onClick={async () => {
                          await authFetch(`${apiBase}/api/licenses/${l.id}`, { method: "DELETE" });
                          onReload();
                        }}
                        className="btn-dark"
                        style={{ color: "#f87171", fontSize: 11.5 }}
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

        {showAddLicModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 560, maxHeight: "90vh", overflowY: "auto", padding: 20, display: "grid", gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Lisans (Excel &amp; Microsoft Hesap Bilgileri Dahil)</h3>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={lName} onChange={(e) => setLName(e.target.value)} placeholder="Yazılım Sürümü * (örn. Office 2021 H&B)" className="input-dark" />
                <input value={lType} onChange={(e) => setLType(e.target.value)} placeholder="Lisans Tipi (OEM / Kutu / Retail)" className="input-dark" />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, color: "#a1a1aa", display: "block", marginBottom: 3 }}>Tarih</label>
                  <input type="date" value={lPurchaseDate} onChange={(e) => setLPurchaseDate(e.target.value)} className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "#a1a1aa", display: "block", marginBottom: 3 }}>Firma</label>
                  <input value={lCompany} onChange={(e) => setLCompany(e.target.value)} placeholder="Firma adı" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "#a1a1aa", display: "block", marginBottom: 3 }}>Konum</label>
                  <input value={lLocation} onChange={(e) => setLLocation(e.target.value)} placeholder="Ofis / Şube" className="input-dark" style={{ width: "100%" }} />
                </div>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={lStorageLoc} onChange={(e) => setLStorageLoc(e.target.value)} placeholder="Saklandığı Yer (Kutu / Klasör / Bulut)" className="input-dark" />
                <input value={lPerson} onChange={(e) => setLPerson(e.target.value)} placeholder="İsim (Kullanıcı Adı Soyadı)" className="input-dark" />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={lMsAccount} onChange={(e) => setLMsAccount(e.target.value)} placeholder="Microsoft Hesabı (örn. office1@firma.com)" className="input-dark" />
                <input value={lMsPassword} onChange={(e) => setLMsPassword(e.target.value)} placeholder="Microsoft Hesap Şifresi" className="input-dark" />
              </div>
              <input value={lKey} onChange={(e) => setLKey(e.target.value)} placeholder="Key (25 Haneli Ürün Anahtarı)" className="input-dark" style={{ fontFamily: "monospace" }} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, color: "#a1a1aa", display: "block", marginBottom: 3 }}>Doğum Tarihi</label>
                  <input value={lBirthDate} onChange={(e) => setLBirthDate(e.target.value)} placeholder="GG.AA.YYYY" className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "#a1a1aa", display: "block", marginBottom: 3 }}>Bitiş Tarihi (opsiyonel)</label>
                  <input type="date" value={lExpiry} onChange={(e) => setLExpiry(e.target.value)} className="input-dark" style={{ width: "100%" }} />
                </div>
                <div>
                  <label style={{ fontSize: 11, color: "#a1a1aa", display: "block", marginBottom: 3 }}>Koltuk Adedi</label>
                  <input type="number" value={lSeats} onChange={(e) => setLSeats(Number(e.target.value) || 1)} className="input-dark" style={{ width: "100%" }} />
                </div>
              </div>
              <input value={lNotes} onChange={(e) => setLNotes(e.target.value)} placeholder="Not (isteğe bağlı)" className="input-dark" />
              <div>
                <label style={{ fontSize: 11.5, color: "#a1a1aa", display: "block", marginBottom: 4 }}>
                  Hangi İşletme / Cihaza Atanacak? ({lDeviceIds.length} seçili — Eşleştirme &amp; Bilgisayarlar sekmesine otomatik işlenir)
                </label>
                <div style={{ maxHeight: 135, overflowY: "auto", background: "#141417", border: "1px solid #27272a", borderRadius: 7, padding: 8, display: "grid", gap: 5 }}>
                  {devices.length === 0 ? (
                    <span style={{ fontSize: 12, color: "#71717a" }}>Kayıtlı cihaz bulunamadı.</span>
                  ) : (
                    devices.map((d) => {
                      const checked = lDeviceIds.includes(d.deviceId);
                      return (
                        <label key={d.deviceId} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#e4e4e7", cursor: "pointer" }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const nextIds = checked ? lDeviceIds.filter((x) => x !== d.deviceId) : [...lDeviceIds, d.deviceId];
                              setLDeviceIds(nextIds);
                              if (!checked) {
                                if (!lCompany && d.companyName) setLCompany(d.companyName);
                                if (!lLocation && (d.physicalLocation || d.location?.city)) setLLocation(d.physicalLocation || d.location?.city || "");
                                if (!lPerson && (d.assignedUser || d.activeUser)) setLPerson(d.assignedUser || d.activeUser || "");
                                if (!lMsAccount && d.microsoftAccount) setLMsAccount(d.microsoftAccount);
                                if (!lMsPassword && d.microsoftPassword) setLMsPassword(d.microsoftPassword);
                              }
                            }}
                          />
                          <span>
                            <span style={{ color: "#93c5fd" }}>[{d.companyName || "Firma"}]</span>{" "}
                            <strong>{d.hostname}</strong>{" "}
                            <span style={{ color: "#71717a", fontSize: 11 }}>({d.activeUser})</span>
                          </span>
                        </label>
                      );
                    })
                  )}
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowAddLicModal(false)} className="btn-dark">İptal</button>
                <button
                  disabled={!lName.trim()}
                  onClick={async () => {
                    const expIso = lExpiry
                      ? new Date(lExpiry).toISOString()
                      : new Date(Date.now() + 3650 * 86400 * 1000).toISOString();
                    await authFetch(`${apiBase}/api/licenses`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        softwareName: lName.trim(),
                        licenseKey: lKey.trim() || "-",
                        tier: lType.trim() || "Standart",
                        billingCycle: lVendor.trim() || "Tek Seferlik",
                        totalSeats: lSeats,
                        assignedDeviceIds: lDeviceIds,
                        purchaseDate: lPurchaseDate,
                        companyName: lCompany.trim(),
                        location: lLocation.trim(),
                        storageLocation: lStorageLoc.trim(),
                        assignedPerson: lPerson.trim(),
                        microsoftAccount: lMsAccount.trim(),
                        accountPassword: lMsPassword.trim(),
                        notes: lNotes.trim(),
                        birthDate: lBirthDate.trim(),
                        expiryDate: expIso
                      })
                    });
                    setLName("");
                    setLKey("");
                    setLCompany("");
                    setLLocation("");
                    setLStorageLoc("");
                    setLPerson("");
                    setLMsAccount("");
                    setLMsPassword("");
                    setLNotes("");
                    setLBirthDate("");
                    setLDeviceIds([]);
                    setShowAddLicModal(false);
                    onReload();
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

  // ===================== 3. DONANIM GARANTİLERİ =====================
  if (mode === "warranties") {
    const activeW = warranties.filter((w) => w.daysRemaining > 30);
    const expiringW = warranties.filter((w) => w.daysRemaining >= 0 && w.daysRemaining <= 30);
    const expiredW = warranties.filter((w) => w.daysRemaining < 0);

    const filtered = warranties.filter((w) => {
      if (warStatusFilter === "active" && w.daysRemaining <= 30) return false;
      if (warStatusFilter === "expiring" && !(w.daysRemaining >= 0 && w.daysRemaining <= 30)) return false;
      if (warStatusFilter === "expired" && w.daysRemaining >= 0) return false;
      if (search.trim() && !`${w.assetName} ${w.serialNumber} ${w.vendor}`.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Varlıklar / Donanım Garantileri</div>
            <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Donanım Garantileri</h1>
          </div>
          <button onClick={() => setShowAddWarModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Garanti
          </button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          <ClickKpi active={warStatusFilter === "all"} label="Toplam" value={warranties.length} color="#fafafa" onClick={() => setWarStatusFilter("all")} />
          <ClickKpi active={warStatusFilter === "active"} label="Aktif" value={activeW.length} color="#4ade80" onClick={() => setWarStatusFilter("active")} />
          <ClickKpi active={warStatusFilter === "expiring"} label="Süresi Yaklaşıyor" value={expiringW.length} color="#f59e0b" onClick={() => setWarStatusFilter("expiring")} />
          <ClickKpi active={warStatusFilter === "expired"} label="Süresi Dolmuş" value={expiredW.length} color="#f87171" onClick={() => setWarStatusFilter("expired")} />
        </div>

        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Garanti ara..." className="input-dark" style={{ maxWidth: 300 }} />

        <div className="card" style={{ padding: 16 }}>
          {filtered.length === 0 ? (
            <div style={{ textAlign: "center", padding: 30, color: "#71717a" }}>
              <div style={{ marginBottom: 10 }}>Donanım garantisi bulunamadı</div>
              <button onClick={() => setShowAddWarModal(true)} className="btn-accent">+ Yeni Garanti</button>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 9 }}>Donanım</th>
                  <th style={{ padding: 9 }}>Seri No</th>
                  <th style={{ padding: 9 }}>Sağlayıcı</th>
                  <th style={{ padding: 9 }}>Bitiş</th>
                  <th style={{ padding: 9 }}>Kalan Gün</th>
                  <th style={{ padding: 9, textAlign: "right" }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((w) => (
                  <tr key={w.id} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 9, fontWeight: 600 }}>{w.assetName}</td>
                    <td style={{ padding: 9, fontFamily: "monospace", color: "#a1a1aa" }}>{w.serialNumber}</td>
                    <td style={{ padding: 9 }}>{w.vendor}</td>
                    <td style={{ padding: 9 }}>{new Date(w.expiryDate).toLocaleDateString("tr-TR")}</td>
                    <td style={{ padding: 9, color: w.daysRemaining < 0 ? "#f87171" : w.daysRemaining <= 30 ? "#f59e0b" : "#4ade80", fontWeight: 600 }}>
                      {w.daysRemaining} gün
                    </td>
                    <td style={{ padding: 9, textAlign: "right" }}>
                      <button
                        onClick={async () => {
                          await authFetch(`${apiBase}/api/warranties/${w.id}`, { method: "DELETE" });
                          onReload();
                        }}
                        className="btn-dark"
                        style={{ color: "#f87171", fontSize: 11.5 }}
                      >
                        Sil
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {showAddWarModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 460, padding: 20, display: "grid", gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Garanti</h3>
              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={() => setWAgentMode("single")} className="btn-dark" style={{ borderColor: wAgentMode === "single" ? "#3b82f6" : "#2e2e33" }}>Tekli Ajan</button>
                <button onClick={() => setWAgentMode("multi")} className="btn-dark" style={{ borderColor: wAgentMode === "multi" ? "#3b82f6" : "#2e2e33" }}>Çoklu</button>
              </div>
              <select
                value={wAgentName}
                onChange={(e) => {
                  setWAgentName(e.target.value);
                  const dev = devices.find((d) => d.hostname === e.target.value);
                  if (dev) {
                    setWAssetName(dev.hostname);
                    setWSerial(dev.latestInventory?.serialNumber || "");
                    setWVendor(dev.latestInventory?.manufacturer || "");
                  }
                }}
                className="input-dark"
              >
                <option value="">Ajan seçin (opsiyonel)</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.hostname}>{d.hostname}</option>
                ))}
              </select>
              <input value={wAssetName} onChange={(e) => setWAssetName(e.target.value)} placeholder="Donanım Adı *" className="input-dark" />
              <input value={wSerial} onChange={(e) => setWSerial(e.target.value)} placeholder="Seri Numarası *" className="input-dark" />
              <input value={wVendor} onChange={(e) => setWVendor(e.target.value)} placeholder="Sağlayıcı *" className="input-dark" />
              <div>
                <label style={{ fontSize: 11.5, color: "#a1a1aa", display: "block", marginBottom: 4 }}>Garanti Bitiş Tarihi *</label>
                <input type="date" value={wExpiry} onChange={(e) => setWExpiry(e.target.value)} className="input-dark" style={{ width: "100%" }} />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowAddWarModal(false)} className="btn-dark">İptal</button>
                <button
                  disabled={!wAssetName.trim() || !wExpiry}
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/warranties`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        assetName: wAssetName.trim(),
                        serialNumber: wSerial.trim() || "-",
                        vendor: wVendor.trim() || "-",
                        coverageLevel: "Standart Garanti",
                        expiryDate: new Date(wExpiry).toISOString()
                      })
                    });
                    setWAssetName("");
                    setWSerial("");
                    setShowAddWarModal(false);
                    onReload();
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

  // ===================== 4. CİHAZ KİMLİK BİLGİLERİ (VAULT) =====================
  const filteredVault = vaultItems.filter(
    (v) =>
      (vaultProtoFilter === "all" || v.protocol === vaultProtoFilter) &&
      (!search.trim() || `${v.title} ${v.targetHost} ${v.username} ${v.protocol}`.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Varlıklar / Cihaz Kimlik Bilgileri</div>
          <h1 style={{ margin: "2px 0 6px", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Cihaz Kimlik Bilgileri</h1>
          <div style={{ display: "flex", gap: 8 }}>
            <span style={{ fontSize: 11, padding: "2px 9px", borderRadius: 999, background: "rgba(37,99,235,0.22)", color: "#93c5fd", fontWeight: 600 }}>{vaultItems.length} toplam</span>
            <span style={{ fontSize: 11, padding: "2px 9px", borderRadius: 999, background: "rgba(20,83,45,0.45)", color: "#86efac", fontWeight: 600 }}>AES-256-GCM Şifreli</span>
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          {toast && <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "5px 10px", borderRadius: 7 }}>✓ {toast}</span>}
          <button onClick={() => setShowAddVaultModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Kimlik Bilgisi
          </button>
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Kimlik bilgisi ara..." className="input-dark" style={{ width: 240 }} />
        <select value={vaultProtoFilter} onChange={(e) => setVaultProtoFilter(e.target.value)} className="input-dark">
          <option value="all">Tüm Protokoller</option>
          {PROTOCOLS.map((p) => (
            <option key={p.id} value={p.id}>{p.id}</option>
          ))}
        </select>
      </div>

      <div className="card" style={{ padding: 16 }}>
        {filteredVault.length === 0 ? (
          <div style={{ textAlign: "center", padding: 30, color: "#71717a" }}>
            <div style={{ marginBottom: 10 }}>Kimlik bilgisi bulunamadı</div>
            <button onClick={() => setShowAddVaultModal(true)} className="btn-accent">+ Yeni Kimlik Bilgisi</button>
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 9 }}>Ad</th>
                <th style={{ padding: 9 }}>Protokol</th>
                <th style={{ padding: 9 }}>URL / IP</th>
                <th style={{ padding: 9 }}>Kullanıcı Adı</th>
                <th style={{ padding: 9 }}>Şifre</th>
                <th style={{ padding: 9, textAlign: "right" }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filteredVault.map((v) => (
                <tr key={v.id} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 9, fontWeight: 600, color: "#fafafa" }}>{v.title}</td>
                  <td style={{ padding: 9 }}>
                    <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 6, background: "#1e293b", color: "#93c5fd", fontFamily: "monospace" }}>{v.protocol}</span>
                  </td>
                  <td style={{ padding: 9, fontFamily: "monospace", color: "#60a5fa" }}>{v.targetHost}</td>
                  <td style={{ padding: 9, fontFamily: "monospace" }}>{v.username}</td>
                  <td style={{ padding: 9, fontFamily: "monospace", color: revealedSecrets[v.id] ? "#4ade80" : "#71717a" }}>
                    {revealedSecrets[v.id] || "••••••••••••"}
                  </td>
                  <td style={{ padding: 9, textAlign: "right", whiteSpace: "nowrap" }}>
                    <button
                      onClick={async () => {
                        const r = await authFetch(`${apiBase}/api/vault/${v.id}/reveal`, { method: "POST" });
                        if (r.ok) {
                          const data = await r.json();
                          setRevealedSecrets((p) => ({ ...p, [v.id]: data.secret }));
                          navigator.clipboard?.writeText(data.secret).catch(() => {});
                          flash("Şifre çözüldü ve panoya kopyalandı");
                        }
                      }}
                      className="btn-dark"
                      style={{ fontSize: 11.5, marginRight: 6 }}
                    >
                      👁 Göster
                    </button>
                    <button
                      onClick={async () => {
                        await authFetch(`${apiBase}/api/vault/${v.id}`, { method: "DELETE" });
                        onReload();
                      }}
                      className="btn-dark"
                      style={{ fontSize: 11.5, color: "#f87171" }}
                    >
                      Sil
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showAddVaultModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 500, padding: 20, display: "grid", gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Kimlik Bilgisi</h3>
            <input value={vTitle} onChange={(e) => setVTitle(e.target.value)} placeholder="Ad * (örn. Muhasebe Sunucusu)" className="input-dark" />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr 0.7fr", gap: 8 }}>
              <select
                value={vProto}
                onChange={(e) => {
                  setVProto(e.target.value);
                  const found = PROTOCOLS.find((p) => p.id === e.target.value);
                  if (found) setVPort(found.port);
                }}
                className="input-dark"
              >
                {PROTOCOLS.map((p) => (
                  <option key={p.id} value={p.id}>{p.id}</option>
                ))}
              </select>
              <input value={vHost} onChange={(e) => setVHost(e.target.value)} placeholder="URL / IP *" className="input-dark" />
              <input type="number" value={vPort} onChange={(e) => setVPort(Number(e.target.value))} placeholder="Port" className="input-dark" />
            </div>
            <input value={vUser} onChange={(e) => setVUser(e.target.value)} placeholder="Kullanıcı Adı *" className="input-dark" />
            <div style={{ display: "flex", gap: 6 }}>
              <input type={vShowSecret ? "text" : "password"} value={vSecret} onChange={(e) => setVSecret(e.target.value)} placeholder="Şifre *" className="input-dark" style={{ flex: 1 }} />
              <button type="button" onClick={() => setVShowSecret((v) => !v)} className="btn-dark">{vShowSecret ? "🙈" : "👁"}</button>
            </div>
            <textarea value={vDesc} onChange={(e) => setVDesc(e.target.value)} placeholder="Açıklama" rows={2} className="input-dark" />
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {(["Özel", "Organizasyon", "Paylaşımlı"] as const).map((vis) => (
                <button
                  key={vis}
                  type="button"
                  onClick={() => setVVis(vis)}
                  className="btn-dark"
                  style={{ fontSize: 11.5, borderColor: vVis === vis ? "#3b82f6" : "#2e2e33" }}
                >
                  {vis}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setShowAddVaultModal(false)} className="btn-dark">İptal</button>
              <button
                disabled={!vTitle.trim() || !vHost.trim() || !vUser.trim() || !vSecret.trim()}
                onClick={async () => {
                  await authFetch(`${apiBase}/api/vault`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      title: vTitle.trim(),
                      protocol: vProto,
                      targetHost: vPort > 0 ? `${vHost.trim()}:${vPort}` : vHost.trim(),
                      username: vUser.trim(),
                      plainSecret: vSecret,
                      notes: `${vVis}${vDesc ? ` • ${vDesc}` : ""}`
                    })
                  });
                  setVTitle("");
                  setVHost("");
                  setVUser("");
                  setVSecret("");
                  setShowAddVaultModal(false);
                  flash("Kimlik bilgisi AES-256-GCM ile şifrelenerek kaydedildi");
                  onReload();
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

function ClickKpi({ active, label, value, color, onClick }: { active: boolean; label: string; value: number; color: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="card"
      style={{
        padding: "14px 16px",
        textAlign: "left",
        cursor: "pointer",
        border: active ? "1px solid #3b82f6" : "1px solid #26262a"
      }}
    >
      <div style={{ fontSize: 12, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color, marginTop: 4 }}>{value}</div>
    </button>
  );
}
