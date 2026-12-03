"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { Organization } from "../types/api";

export function AgentInstallerView({
  apiBase,
  isSuperAdmin,
  defaultCustomerToken,
  orgs,
  onOpenUploadModal
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  defaultCustomerToken?: string;
  orgs: Organization[];
  onOpenUploadModal: () => void;
}) {
  const [osTab, setOsTab] = useState<"windows" | "macos" | "linux">("windows");
  const [winType, setWinType] = useState<"agent" | "desktop">("agent");
  const [macArch, setMacArch] = useState<"arm64" | "x64">("arm64");
  const [selectedToken, setSelectedToken] = useState(defaultCustomerToken || orgs[0]?.customerToken || "");
  const [showScriptModal, setShowScriptModal] = useState(false);
  const [scriptShell, setScriptShell] = useState<"ps" | "bash">("ps");
  const [showShareModal, setShowShareModal] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState("");
  const [uninstallKey, setUninstallKey] = useState("");
  const [showUninstallKey, setShowUninstallKey] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);

  const selectedOrgName = orgs.find((o) => o.customerToken === selectedToken)?.name || "Genel";

  useEffect(() => {
    if (!isSuperAdmin) return;
    setUninstallKey("");
    const qs = selectedToken ? `?customerToken=${encodeURIComponent(selectedToken)}` : "";
    authFetch(`${apiBase}/api/admin/uninstall-key${qs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.key) setUninstallKey(d.key);
      })
      .catch(() => {});
  }, [apiBase, isSuperAdmin, selectedToken]);

  const rotateUninstallKey = async () => {
    setRotatingKey(true);
    try {
      const qs = selectedToken ? `?customerToken=${encodeURIComponent(selectedToken)}` : "";
      const r = await authFetch(`${apiBase}/api/admin/uninstall-key/rotate${qs}`, { method: "POST" });
      if (r.ok) {
        const d = await r.json();
        if (d?.key) {
          setUninstallKey(d.key);
          setShowUninstallKey(true);
          setCopiedMsg(`${selectedOrgName} için yeni kaldırma şifresi üretildi.`);
          setTimeout(() => setCopiedMsg(""), 3000);
        }
      }
    } finally {
      setRotatingKey(false);
    }
  };

  const origin = typeof window !== "undefined" ? window.location.origin : "https://envanter.medicom.net.tr";
  const platformId =
    osTab === "windows"
      ? winType === "agent"
        ? "win-x64-agent"
        : "win-x64"
      : osTab === "macos"
        ? macArch === "arm64"
          ? "osx-arm64"
          : "osx-x64"
        : "linux-x64";

  const tokenQs = selectedToken ? `?token=${encodeURIComponent(selectedToken)}` : "";
  const downloadUrl = `${apiBase || origin}/api/downloads/${platformId}${tokenQs}`;
  const publicDownloadUrl = `${origin}/api/downloads/${platformId}${tokenQs}`;

  const winAgentDownloadUrl = `${origin}/api/downloads/win-x64-agent${tokenQs}`;

  const psScript = `[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$url = "${winAgentDownloadUrl}"
$zip = "$env:TEMP\\bt-takip-agent.zip"
$dir = "$env:TEMP\\bt-takip-agent"
Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
if (Test-Path $dir) { Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue }
Expand-Archive -Path $zip -DestinationPath $dir -Force
Get-ChildItem $dir | Unblock-File -ErrorAction SilentlyContinue
Start-Process -FilePath "$dir\\Agent.Service.exe" -ArgumentList "--install","--silent" -Verb RunAs -Wait
Get-Service BTTakipAgent -ErrorAction SilentlyContinue`;

  const bashScript =
    osTab === "macos"
      ? `curl -fsSL "${publicDownloadUrl}" -o /tmp/bt-takip-mac.zip && unzip -o /tmp/bt-takip-mac.zip -d /tmp/bt-takip-mac && sudo bash /tmp/bt-takip-mac/KURULUM-MAC.command`
      : `curl -fsSL "${publicDownloadUrl}" -o /tmp/bt-takip-linux.zip && unzip -o /tmp/bt-takip-linux.zip -d /tmp/bt-takip-linux && sudo bash /tmp/bt-takip-linux/KURULUM-LINUX.sh`;

  const copyText = (txt: string, label: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopiedMsg(label);
    setTimeout(() => setCopiedMsg(""), 2500);
  };

  return (
    <div style={{ maxWidth: 960, margin: "0 auto", display: "flex", flexDirection: "column", gap: 18 }}>
      {/* Breadcrumb & Hero */}
      <div>
        <div style={{ fontSize: 11, color: "#71717a", marginBottom: 6 }}>Ajanlar / Ajan Yükleyici</div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
          <div>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 999, background: "rgba(37,99,235,0.2)", color: "#60a5fa", letterSpacing: 0.4 }}>
              V1.1.0 KARARLI SÜRÜM
            </span>
            <h1 style={{ margin: "10px 0 6px", fontSize: 26, fontWeight: 800, color: "#fafafa", letterSpacing: -0.4 }}>
              Yüksek Performanslı Ajanları Hassasiyetle Dağıtın.
            </h1>
            <p style={{ margin: 0, fontSize: 13.5, color: "#a1a1aa", maxWidth: 680 }}>
              Windows, macOS ve Linux ortamları için arka plan servisi tabanlı otomasyon. Firma token&apos;ı indirilen ZIP paketine otomatik gömülür.
            </p>
          </div>
          {isSuperAdmin && (
            <button onClick={onOpenUploadModal} className="btn-dark">
              ⬆ Sunucuya Paket Yükle
            </button>
          )}
        </div>
      </div>

      {copiedMsg && (
        <div style={{ padding: "8px 12px", borderRadius: 8, background: "#14532d", color: "#4ade80", fontSize: 12.5, fontWeight: 600 }}>
          ✓ {copiedMsg}
        </div>
      )}

      {/* SuperAdmin-Only Agent Uninstall Protection Key */}
      {isSuperAdmin && (
        <div className="card" style={{ padding: "14px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", borderColor: "#7f1d1d" }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: "#fca5a5" }}>
              🔒 {selectedOrgName} — Ajan Kaldırma Şifresi (İşletmeye Özel)
            </div>
            <div style={{ fontSize: 11.5, color: "#a1a1aa", marginTop: 2 }}>
              Bu şifre yalnızca <strong>{selectedOrgName}</strong> işletmesindeki tüm cihazların ajanlarını kaldırmak için geçerlidir (diğer işletmelerde çalışmaz).
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <code style={{ background: "#141417", border: "1px solid #2e2e33", padding: "6px 12px", borderRadius: 7, fontSize: 13.5, fontWeight: 700, color: "#fafafa", letterSpacing: 1 }}>
              {uninstallKey ? (showUninstallKey ? uninstallKey : "MDC-••••-••••") : "Yükleniyor..."}
            </code>
            <button onClick={() => setShowUninstallKey((v) => !v)} className="btn-dark" style={{ fontSize: 12 }}>
              {showUninstallKey ? "Gizle" : "👁 Göster"}
            </button>
            {uninstallKey && (
              <button onClick={() => copyText(uninstallKey, "SuperAdmin kaldırma şifresi kopyalandı.")} className="btn-dark" style={{ fontSize: 12 }}>
                📋 Kopyala
              </button>
            )}
            <button disabled={rotatingKey} onClick={rotateUninstallKey} className="btn-dark" style={{ fontSize: 12, color: "#fbbf24" }}>
              {rotatingKey ? "⏳..." : "🔄 Yeni Şifre Üret"}
            </button>
          </div>
        </div>
      )}

      {/* Company Selector (for auto-embedded agent-config.json) */}
      {isSuperAdmin && orgs.length > 0 && (
        <div className="card" style={{ padding: "12px 16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div style={{ fontSize: 12.5, color: "#a1a1aa" }}>
            <strong style={{ color: "#fafafa" }}>Hedef Firma:</strong> İndirilen pakete <code>agent-config.json</code> otomatik gömülür.
          </div>
          <select value={selectedToken} onChange={(e) => setSelectedToken(e.target.value)} className="input-dark" style={{ minWidth: 260 }}>
            <option value="">-- Atanmamış (Genel) --</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.customerToken}>{o.name} ({o.customerToken})</option>
            ))}
          </select>
        </div>
      )}

      {/* OS Switcher Tabs */}
      <div style={{ display: "flex", gap: 8 }}>
        {([
          { id: "windows", label: "⊞ Windows" },
          { id: "macos", label: " macOS" },
          { id: "linux", label: "🐧 Linux" }
        ] as const).map((t) => (
          <button
            key={t.id}
            onClick={() => setOsTab(t.id)}
            style={{
              padding: "9px 18px",
              borderRadius: 8,
              border: osTab === t.id ? "1px solid #3b82f6" : "1px solid #27272a",
              background: osTab === t.id ? "rgba(37,99,235,0.18)" : "#18181b",
              color: osTab === t.id ? "#fafafa" : "#a1a1aa",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Main Download Card */}
      <div className="card" style={{ padding: 22, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 18 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 18, color: "#fafafa" }}>
            {osTab === "windows"
              ? winType === "agent"
                ? "Windows 64-bit — Arka Plan Servisi (Önerilen)"
                : "Windows 64-bit — Masaüstü Uygulaması"
              : osTab === "macos"
                ? macArch === "arm64"
                  ? "macOS Apple Silicon (M1–M6+)"
                  : "macOS Intel (x64)"
                : "Linux 64-bit (Ubuntu / Debian / Pardus)"}
          </h3>
          <div style={{ fontSize: 12, fontFamily: "monospace", color: "#71717a", marginTop: 4 }}>
            YAPI: {platformId.toUpperCase()}_v1.1.0 • Kurulum:{" "}
            {osTab === "windows" ? "KURULUM-SERVIS.bat" : osTab === "macos" ? "KURULUM-MAC.command" : "sudo bash KURULUM-LINUX.sh"}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
            {osTab === "windows" && (
              <>
                <button onClick={() => setWinType("agent")} className="btn-dark" style={{ borderColor: winType === "agent" ? "#3b82f6" : "#2e2e33" }}>
                  Arka Plan Servisi (~29 MB)
                </button>
                <button onClick={() => setWinType("desktop")} className="btn-dark" style={{ borderColor: winType === "desktop" ? "#3b82f6" : "#2e2e33" }}>
                  Masaüstü Arayüzlü (~43 MB)
                </button>
              </>
            )}
            {osTab === "macos" && (
              <>
                <button onClick={() => setMacArch("arm64")} className="btn-dark" style={{ borderColor: macArch === "arm64" ? "#3b82f6" : "#2e2e33" }}>
                  ARM64 (Apple Silicon)
                </button>
                <button onClick={() => setMacArch("x64")} className="btn-dark" style={{ borderColor: macArch === "x64" ? "#3b82f6" : "#2e2e33" }}>
                  x64 (Intel)
                </button>
              </>
            )}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8, alignItems: "flex-end" }}>
          <a
            href={downloadUrl}
            style={{
              background: "#2563eb",
              color: "#ffffff",
              textDecoration: "none",
              padding: "11px 22px",
              borderRadius: 8,
              fontSize: 14,
              fontWeight: 700
            }}
          >
            ⬇ Kurulumu İndir
          </a>
          <span style={{ fontSize: 11, color: "#71717a" }}>SHA256 doğrulamalı • Otomatik config gömülü</span>
        </div>
      </div>

      {/* Dağıtım Seçenekleri */}
      <div>
        <h2 style={{ margin: "0 0 10px", fontSize: 16, color: "#fafafa" }}>Dağıtım Seçenekleri</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
          <div className="card" style={{ padding: 18, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#fafafa", marginBottom: 4 }}>⌘ Script ile Dağıtım</div>
              <div style={{ fontSize: 12.5, color: "#a1a1aa" }}>
                PowerShell veya Terminal üzerinden tek komutla indirip arka plan servisini sessizce kurun.
              </div>
            </div>
            <div>
              <button
                onClick={() => {
                  setScriptShell(osTab === "windows" ? "ps" : "bash");
                  setShowScriptModal(true);
                }}
                className="btn-dark"
                style={{ fontSize: 12, fontWeight: 600 }}
              >
                BETİĞİ GÖRÜNTÜLE
              </button>
            </div>
          </div>

          <div className="card" style={{ padding: 18, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: "#fafafa", marginBottom: 4 }}>🔗 İndirme Linki Paylaş</div>
              <div style={{ fontSize: 12.5, color: "#a1a1aa" }}>
                Müşteriye veya personele WhatsApp ya da e-posta ile firma token&apos;ı gömülü hazır indirme bağlantısı gönderin.
              </div>
            </div>
            <div>
              <button onClick={() => setShowShareModal(true)} className="btn-dark" style={{ fontSize: 12, fontWeight: 600 }}>
                URL OLUŞTUR
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Feature Strip */}
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, padding: "12px 16px", background: "#141417", borderRadius: 10, border: "1px solid #26262a", fontSize: 12, color: "#a1a1aa" }}>
        <span>🔒 Güvenli Bağlantı (HTTPS/WSS)</span>
        <span>⚡ Gerçek Zamanlı İzleme</span>
        <span>🛡 Arka Plan Servisi (7/24)</span>
        <span>🪶 Hafif Çalışma (~25–45 MB RAM)</span>
      </div>

      {/* Modal: Script ile Dağıtım */}
      {showScriptModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 640, padding: 22, display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Script ile Dağıtım</h3>
              <button onClick={() => setShowScriptModal(false)} className="btn-dark">✕</button>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => setScriptShell("ps")} className="btn-dark" style={{ borderColor: scriptShell === "ps" ? "#3b82f6" : "#2e2e33" }}>PowerShell (Windows)</button>
              <button onClick={() => setScriptShell("bash")} className="btn-dark" style={{ borderColor: scriptShell === "bash" ? "#3b82f6" : "#2e2e33" }}>bash / zsh (macOS &amp; Linux)</button>
            </div>
            <div style={{ background: "#09090b", border: "1px solid #27272a", borderRadius: 8, overflow: "hidden" }}>
              <div style={{ padding: "7px 12px", background: "#18181b", borderBottom: "1px solid #27272a", display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#a1a1aa" }}>
                <span>{scriptShell === "ps" ? "Yönetici: Windows PowerShell" : "Terminal: bash / zsh"}</span>
                <button onClick={() => copyText(scriptShell === "ps" ? psScript : bashScript, "Komut panoya kopyalandı")} className="btn-dark" style={{ padding: "2px 8px", fontSize: 11 }}>
                  Kopyala
                </button>
              </div>
              <pre style={{ margin: 0, padding: 14, fontSize: 12, color: "#4ade80", overflowX: "auto", whiteSpace: "pre-wrap" }}>
                {scriptShell === "ps" ? psScript : bashScript}
              </pre>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setShowScriptModal(false)} className="btn-dark">Kapat</button>
              <button onClick={() => copyText(scriptShell === "ps" ? psScript : bashScript, "Komut panoya kopyalandı")} className="btn-accent">
                Komutu kopyala
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: İndirme Linki Paylaş */}
      {showShareModal && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 540, padding: 22, display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>İndirme Linki Paylaş</h3>
              <button onClick={() => setShowShareModal(false)} className="btn-dark">✕</button>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Herkese Açık İndirme Linki</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input readOnly value={publicDownloadUrl} className="input-dark" style={{ flex: 1, fontFamily: "monospace", fontSize: 11.5 }} />
                <button onClick={() => copyText(publicDownloadUrl, "İndirme linki kopyalandı")} className="btn-dark">Linki Kopyala</button>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#a1a1aa" }}>Şununla paylaş:</span>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`BT Takip Ajan Kurulum Linki: ${publicDownloadUrl}`)}`}
                target="_blank"
                rel="noreferrer"
                className="btn-dark"
                style={{ textDecoration: "none", color: "#4ade80" }}
              >
                WhatsApp
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent("BT Takip Ajan Kurulum Linki")}&body=${encodeURIComponent(`Kurulum paketi: ${publicDownloadUrl}`)}`}
                className="btn-dark"
                style={{ textDecoration: "none", color: "#60a5fa" }}
              >
                E-posta
              </a>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button onClick={() => setShowShareModal(false)} className="btn-dark">Kapat</button>
              <button onClick={() => copyText(publicDownloadUrl, "İndirme linki kopyalandı")} className="btn-accent">Linki Kopyala</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
