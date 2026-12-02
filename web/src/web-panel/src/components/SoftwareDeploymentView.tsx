"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary } from "../types/api";

export type SoftwarePageMode = "packages" | "deployments" | "maintenance" | "smart-groups" | "bundles" | "report";

interface SwPackage {
  id: string;
  name: string;
  version: string;
  slug: string;
  description: string;
  category: string;
  installerType: string;
  silentArgs: string;
  tags: string;
  fileName: string;
  createdAtUtc: string;
}

interface SwDeployment {
  id: string;
  packageName: string;
  packageVersion: string;
  mode: string;
  targetDeviceIds: string[];
  status: string;
  lastOutput?: string;
  createdBy: string;
  createdAtUtc: string;
}

interface MaintWindow {
  id: string;
  name: string;
  scope: string;
  days: string[];
  startTime: string;
  endTime: string;
  enabled: boolean;
}

interface SmartGroup {
  id: string;
  name: string;
  context: string;
  description: string;
  rules: string[];
}

interface SwBundle {
  id: string;
  name: string;
  description: string;
  packageNames: string[];
  failurePolicy: string;
  deployCount: number;
}

const CATALOG_PACKAGES = [
  { name: "Google Chrome", version: "131.0", slug: "google-chrome", category: "Tarayıcı", size: "108 MB" },
  { name: "7-Zip", version: "24.09", slug: "7-zip", category: "Yardımcı Araç", size: "1.6 MB" },
  { name: "WinRAR", version: "7.01", slug: "winrar", category: "Yardımcı Araç", size: "3.7 MB" },
  { name: "RustDesk", version: "1.3.5", slug: "rustdesk", category: "Uzak Erişim", size: "18 MB" }
];

const WEEK_DAYS = ["Pzt", "Sal", "Çrş", "Prş", "Cum", "Cmt", "Paz"];

export function SoftwareDeploymentView({
  apiBase,
  mode,
  devices,
  isSuperAdmin,
  companyFilter
}: {
  apiBase: string;
  mode: SoftwarePageMode;
  devices: DeviceSummary[];
  isSuperAdmin: boolean;
  companyFilter: string;
}) {
  const [pkgTab, setPkgTab] = useState<"catalog" | "mine">("catalog");
  const [pkgView, setPkgView] = useState<"card" | "table">("card");
  const [search, setSearch] = useState("");
  const [myPackages, setMyPackages] = useState<SwPackage[]>([]);
  const [deployments, setDeployments] = useState<SwDeployment[]>([]);
  const [windows, setWindows] = useState<MaintWindow[]>([]);
  const [groups, setGroups] = useState<SmartGroup[]>([]);
  const [bundles, setBundles] = useState<SwBundle[]>([]);
  const [selectedDeploy, setSelectedDeploy] = useState<SwDeployment | null>(null);
  const [toast, setToast] = useState("");

  // Modals
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [pName, setPName] = useState("");
  const [pVer, setPVer] = useState("");
  const [pSlug, setPSlug] = useState("");
  const [pDesc, setPDesc] = useState("");
  const [pCat, setPCat] = useState("Yardımcı Araç");
  const [pType, setPType] = useState("EXE");
  const [pArgs, setPArgs] = useState("/S");

  const [showDeployModal, setShowDeployModal] = useState<{ pkgName: string; pkgVer: string; mode: string } | null>(null);
  const [deployTargets, setDeployTargets] = useState<string[]>([]);

  const [showMaintModal, setShowMaintModal] = useState(false);
  const [mName, setMName] = useState("");
  const [mDays, setMDays] = useState<string[]>(["Pzt", "Sal", "Çrş", "Prş", "Cum"]);
  const [mStart, setMStart] = useState("22:00");
  const [mEnd, setMEnd] = useState("04:00");

  const [showGroupModal, setShowGroupModal] = useState(false);
  const [gName, setGName] = useState("");
  const [gDesc, setGDesc] = useState("");
  const [gRule, setGRule] = useState("");

  const [showBundleModal, setShowBundleModal] = useState(false);
  const [bName, setBName] = useState("");
  const [bDesc, setBDesc] = useState("");
  const [bPkgs, setBPkgs] = useState<string[]>([]);
  const [bPolicy, setBPolicy] = useState<"continue" | "stop">("continue");

  // Report state
  const [repGenerated, setRepGenerated] = useState(false);

  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 2500);
  };

  const loadAll = async () => {
    const [pR, dR, mR, gR, bR] = await Promise.all([
      authFetch(`${apiBase}/api/software/packages${scopeQs}`),
      authFetch(`${apiBase}/api/software/deployments${scopeQs}`),
      authFetch(`${apiBase}/api/software/maintenance-windows${scopeQs}`),
      authFetch(`${apiBase}/api/software/smart-groups${scopeQs}`),
      authFetch(`${apiBase}/api/software/bundles${scopeQs}`)
    ]);
    if (pR.ok) setMyPackages(await pR.json());
    if (dR.ok) setDeployments(await dR.json());
    if (mR.ok) setWindows(await mR.json());
    if (gR.ok) setGroups(await gR.json());
    if (bR.ok) setBundles(await bR.json());
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, scopeQs]);

  const dispatchDeployment = async () => {
    if (!showDeployModal || deployTargets.length === 0) return;
    const r = await authFetch(`${apiBase}/api/software/deployments${scopeQs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packageName: showDeployModal.pkgName,
        packageVersion: showDeployModal.pkgVer,
        mode: showDeployModal.mode,
        targetDeviceIds: deployTargets,
        status: "Kuyrukta"
      })
    });
    if (r.ok) {
      const created = await r.json().catch(() => null);
      setShowDeployModal(null);
      setDeployTargets([]);
      flash(`${showDeployModal.pkgName}: ${created?.status || "dağıtım gönderildi"}`);
      loadAll();
    }
  };

  // ===================== 1. PAKET TARAYICISI (KATALOG) =====================
  if (mode === "packages") {
    const list =
      pkgTab === "catalog"
        ? CATALOG_PACKAGES.filter((p) => !search.trim() || p.name.toLowerCase().includes(search.toLowerCase()))
        : myPackages
            .filter((p) => !search.trim() || p.name.toLowerCase().includes(search.toLowerCase()))
            .map((p) => ({ name: p.name, version: p.version, slug: p.slug, category: p.category, size: p.installerType }));

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Yazılım Dağıtımı</div>
            <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Paket Tarayıcısı</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Yazılım paketlerini görüntüleyin, yükleyin ve yönetin.</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {toast && <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "5px 10px", borderRadius: 7 }}>✓ {toast}</span>}
            <button onClick={() => setShowUploadModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
              ⬆ Paket Yükle
            </button>
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => setPkgTab("catalog")} className="btn-dark" style={{ borderColor: pkgTab === "catalog" ? "#3b82f6" : "#2e2e33" }}>
              BT Takip Kataloğu ({CATALOG_PACKAGES.length})
            </button>
            <button onClick={() => setPkgTab("mine")} className="btn-dark" style={{ borderColor: pkgTab === "mine" ? "#3b82f6" : "#2e2e33" }}>
              Kendi Paketlerim ({myPackages.length})
            </button>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Paket ara..." className="input-dark" style={{ width: 200 }} />
            <button onClick={() => setPkgView("card")} className="btn-dark" style={{ borderColor: pkgView === "card" ? "#3b82f6" : "#2e2e33" }}>Kart</button>
            <button onClick={() => setPkgView("table")} className="btn-dark" style={{ borderColor: pkgView === "table" ? "#3b82f6" : "#2e2e33" }}>Tablo</button>
          </div>
        </div>

        {pkgView === "card" ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 12 }}>
            {list.map((p) => (
              <div key={p.slug + p.version} className="card" style={{ padding: 16, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 12 }}>
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                    <strong style={{ fontSize: 14, color: "#fafafa" }}>{p.name}</strong>
                    <span style={{ fontSize: 11, fontFamily: "monospace", color: "#60a5fa" }}>v{p.version}</span>
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                    <span style={{ fontSize: 10.5, padding: "2px 7px", borderRadius: 5, background: "#27272a", color: "#d4d4d8" }}>{p.category}</span>
                    <span style={{ fontSize: 10.5, padding: "2px 7px", borderRadius: 5, background: "#14532d", color: "#4ade80" }}>{p.size}</span>
                  </div>
                </div>
                <button
                  onClick={() => setShowDeployModal({ pkgName: p.name, pkgVer: p.version, mode: "Hızlı Dağıtım" })}
                  className="btn-accent"
                  style={{ width: "100%" }}
                >
                  Dağıt
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="card" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                  <th style={{ padding: 10 }}>Paket</th>
                  <th style={{ padding: 10 }}>Sürüm</th>
                  <th style={{ padding: 10 }}>Kategori</th>
                  <th style={{ padding: 10 }}>Boyut</th>
                  <th style={{ padding: 10, textAlign: "right" }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {list.map((p) => (
                  <tr key={p.slug + p.version} style={{ borderBottom: "1px solid #242429" }}>
                    <td style={{ padding: 10, fontWeight: 600 }}>{p.name}</td>
                    <td style={{ padding: 10, fontFamily: "monospace", color: "#60a5fa" }}>v{p.version}</td>
                    <td style={{ padding: 10 }}>{p.category}</td>
                    <td style={{ padding: 10 }}>{p.size}</td>
                    <td style={{ padding: 10, textAlign: "right" }}>
                      <button onClick={() => setShowDeployModal({ pkgName: p.name, pkgVer: p.version, mode: "Hızlı Dağıtım" })} className="btn-accent" style={{ padding: "4px 10px", fontSize: 12 }}>
                        Dağıt
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Modal: Paket Yükle */}
        {showUploadModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 480, padding: 20, display: "grid", gap: 10 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Paket Yükle</h3>
              <input value={pName} onChange={(e) => setPName(e.target.value)} placeholder="Paket Adı *" className="input-dark" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input value={pVer} onChange={(e) => setPVer(e.target.value)} placeholder="Versiyon * (örn. 1.2.3)" className="input-dark" />
                <input value={pSlug} onChange={(e) => setPSlug(e.target.value)} placeholder="Tanımlayıcı * (örn. google-chrome)" className="input-dark" />
              </div>
              <textarea value={pDesc} onChange={(e) => setPDesc(e.target.value)} placeholder="Paketin kısa açıklaması..." rows={2} className="input-dark" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <select value={pCat} onChange={(e) => setPCat(e.target.value)} className="input-dark">
                  <option value="Yardımcı Araç">Yardımcı Araç</option>
                  <option value="Tarayıcı">Tarayıcı</option>
                  <option value="Verimlilik">Verimlilik</option>
                  <option value="Güvenlik">Güvenlik</option>
                </select>
                <select value={pType} onChange={(e) => setPType(e.target.value)} className="input-dark">
                  <option value="EXE">EXE</option>
                  <option value="MSI">MSI</option>
                  <option value="PKG">PKG (macOS)</option>
                  <option value="DEB">DEB (Linux)</option>
                </select>
              </div>
              <input value={pArgs} onChange={(e) => setPArgs(e.target.value)} placeholder="Sessiz Kurulum Parametreleri * (örn. /S, /qn)" className="input-dark" />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowUploadModal(false)} className="btn-dark">İptal</button>
                <button
                  disabled={!pName.trim() || !pVer.trim() || !pArgs.trim()}
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/software/packages${scopeQs}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: pName.trim(), version: pVer.trim(), slug: pSlug.trim() || pName.trim().toLowerCase().replace(/\s+/g, "-"), description: pDesc, category: pCat, installerType: pType, silentArgs: pArgs })
                    });
                    setPName("");
                    setPVer("");
                    setShowUploadModal(false);
                    setPkgTab("mine");
                    flash("Paket kataloğa eklendi");
                    loadAll();
                  }}
                  className="btn-accent"
                >
                  Yükle
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Dağıt */}
        {showDeployModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 460, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>{showDeployModal.pkgName} v{showDeployModal.pkgVer} — Dağıt</h3>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 12, color: "#a1a1aa" }}>Kurulum yapılacak hedef cihazları seçin ({deployTargets.length} seçili):</span>
                <button
                  type="button"
                  onClick={() => setDeployTargets(devices.filter((d) => d.isOnline).map((d) => d.deviceId))}
                  className="btn-dark"
                  style={{ fontSize: 11, padding: "4px 8px" }}
                >
                  Tüm Çevrimiçileri Seç
                </button>
              </div>
              <div style={{ maxHeight: 220, overflowY: "auto", display: "grid", gap: 6 }}>
                {devices.map((d) => (
                  <label key={d.deviceId} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, padding: 6, background: "#141417", borderRadius: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={deployTargets.includes(d.deviceId)}
                      onChange={(e) => setDeployTargets((prev) => (e.target.checked ? [...prev, d.deviceId] : prev.filter((x) => x !== d.deviceId)))}
                    />
                    <span>
                      {d.companyName ? `[${d.companyName}] ` : ""}{d.hostname} ({d.isOnline ? "Çevrimiçi" : "Çevrimdışı"})
                    </span>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => { setShowDeployModal(null); setDeployTargets([]); }} className="btn-dark">İptal</button>
                <button disabled={deployTargets.length === 0} onClick={dispatchDeployment} className="btn-accent" style={{ opacity: deployTargets.length === 0 ? 0.5 : 1 }}>
                  Dağıtımı Başlat
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 2. DAĞITIMLAR =====================
  if (mode === "deployments") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Yazılım Dağıtımı &gt; Dağıtımlar</div>
            <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Paket Dağıtımları</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Paketleri ajanlara dağıtın ve kurulum ilerlemesini takip edin.</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={loadAll} className="btn-dark">🔄 Yenile</button>
            <button onClick={() => setShowDeployModal({ pkgName: "Google Chrome", pkgVer: "131.0", mode: "Hızlı Dağıtım" })} className="btn-accent">⚡ Hızlı Dağıtım</button>
            <button onClick={() => setShowDeployModal({ pkgName: "Google Chrome", pkgVer: "131.0", mode: "Ringli Dağıtım" })} className="btn-dark">🎯 Ringli Dağıtım</button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.3fr", gap: 14 }}>
          <div className="card" style={{ padding: 14 }}>
            {deployments.length === 0 ? (
              <div style={{ padding: 24, textAlign: "center", color: "#71717a", fontSize: 13 }}>Dağıtım bulunamadı.</div>
            ) : (
              deployments.map((d) => (
                <div
                  key={d.id}
                  onClick={() => setSelectedDeploy(d)}
                  style={{ padding: 10, borderBottom: "1px solid #242429", cursor: "pointer", background: selectedDeploy?.id === d.id ? "#27272c" : "transparent", borderRadius: 6 }}
                >
                  <div style={{ fontWeight: 600, color: "#fafafa" }}>{d.packageName} v{d.packageVersion}</div>
                  <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{d.mode} • {d.targetDeviceIds.length} cihaz • {d.status}</div>
                </div>
              ))
            )}
          </div>
          <div className="card" style={{ padding: 18 }}>
            {!selectedDeploy ? (
              <div style={{ textAlign: "center", padding: 30, color: "#71717a", fontSize: 13 }}>Detayları görmek için bir dağıtım seçin.</div>
            ) : (
              <div style={{ display: "grid", gap: 8, fontSize: 13 }}>
                <h3 style={{ margin: 0 }}>{selectedDeploy.packageName} v{selectedDeploy.packageVersion}</h3>
                <div>Mod: <strong>{selectedDeploy.mode}</strong></div>
                <div>Durum: <strong style={{ color: "#4ade80" }}>{selectedDeploy.status}</strong></div>
                <div>Hedef Sayısı: {selectedDeploy.targetDeviceIds.length} cihaz</div>
                <div>Başlatan: {selectedDeploy.createdBy}</div>
                <div>Tarih: {new Date(selectedDeploy.createdAtUtc).toLocaleString("tr-TR")}</div>
                {selectedDeploy.lastOutput && (
                  <div style={{ marginTop: 6, padding: 10, borderRadius: 6, background: "#141417", border: "1px solid #2a2a2e", fontFamily: "monospace", fontSize: 12, color: "#d4d4d8", whiteSpace: "pre-wrap" }}>
                    {selectedDeploy.lastOutput}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {showDeployModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>{showDeployModal.mode} — Paket Seç</h3>
              <select
                value={showDeployModal.pkgName}
                onChange={(e) => {
                  const found = CATALOG_PACKAGES.find((p) => p.name === e.target.value);
                  setShowDeployModal({ ...showDeployModal, pkgName: e.target.value, pkgVer: found?.version || showDeployModal.pkgVer });
                }}
                className="input-dark"
              >
                {CATALOG_PACKAGES.map((p) => (
                  <option key={p.slug} value={p.name}>{p.name} (v{p.version})</option>
                ))}
              </select>
              <div style={{ maxHeight: 180, overflowY: "auto", display: "grid", gap: 6 }}>
                {devices.map((d) => (
                  <label key={d.deviceId} style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 12.5, padding: 6, background: "#141417", borderRadius: 6, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={deployTargets.includes(d.deviceId)}
                      onChange={(e) => setDeployTargets((prev) => (e.target.checked ? [...prev, d.deviceId] : prev.filter((x) => x !== d.deviceId)))}
                    />
                    <span>{d.companyName ? `[${d.companyName}] ` : ""}{d.hostname} ({d.isOnline ? "Çevrimiçi" : "Çevrimdışı"})</span>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => { setShowDeployModal(null); setDeployTargets([]); }} className="btn-dark">İptal</button>
                <button disabled={deployTargets.length === 0} onClick={dispatchDeployment} className="btn-accent" style={{ opacity: deployTargets.length === 0 ? 0.5 : 1 }}>Başlat</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 3. BAKIM PENCERELERİ =====================
  if (mode === "maintenance") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Yazılım Dağıtımı &gt; Bakım Pencereleri</div>
            <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Bakım Pencereleri</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Cihazlarınıza dağıtım yapılmasının engelleneceği saat aralıklarını tanımlayın.</div>
          </div>
          <button onClick={() => setShowMaintModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Pencere
          </button>
        </div>

        <div className="card" style={{ padding: 16 }}>
          {windows.length === 0 ? (
            <div style={{ textAlign: "center", padding: 26, color: "#71717a", fontSize: 13 }}>Henüz bakım penceresi yok.</div>
          ) : (
            windows.map((w) => (
              <div key={w.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <div>
                  <strong style={{ color: "#fafafa" }}>{w.name}</strong> — {w.startTime}–{w.endTime} ({w.days.join(", ")})
                </div>
                <button
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/software/maintenance-windows/${w.id}`, { method: "DELETE" });
                    loadAll();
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

        {showMaintModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 12 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Bakım Penceresi</h3>
              <input value={mName} onChange={(e) => setMName(e.target.value)} placeholder="Pencere Adı *" className="input-dark" />
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                {WEEK_DAYS.map((d) => (
                  <label key={d} style={{ display: "flex", gap: 4, fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={mDays.includes(d)} onChange={() => setMDays((p) => (p.includes(d) ? p.filter((x) => x !== d) : [...p, d]))} />
                    {d}
                  </label>
                ))}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <input type="time" value={mStart} onChange={(e) => setMStart(e.target.value)} className="input-dark" />
                <input type="time" value={mEnd} onChange={(e) => setMEnd(e.target.value)} className="input-dark" />
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowMaintModal(false)} className="btn-dark">İptal</button>
                <button
                  onClick={async () => {
                    if (!mName.trim()) return;
                    await authFetch(`${apiBase}/api/software/maintenance-windows${scopeQs}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: mName.trim(), days: mDays, startTime: mStart, endTime: mEnd, enabled: true })
                    });
                    setMName("");
                    setShowMaintModal(false);
                    loadAll();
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

  // ===================== 4. AKILLI GRUPLAR =====================
  if (mode === "smart-groups") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Yazılım Dağıtımı &gt; Akıllı Gruplar</div>
            <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Akıllı Gruplar</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Cihazları kurallara göre dinamik olarak gruplayın.</div>
          </div>
          <button onClick={() => setShowGroupModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Akıllı Grup
          </button>
        </div>

        <div className="card" style={{ padding: 14, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <span style={{ fontSize: 12, color: "#a1a1aa" }}>Hazır Şablonlar:</span>
          {["Eski Sürüm Kullananlar", "Uzun Süre Çevrimdışı", "Departman Bazlı", "Düşük Donanım"].map((tpl) => (
            <button
              key={tpl}
              onClick={() => {
                setGName(tpl);
                setGRule(tpl);
                setShowGroupModal(true);
              }}
              className="btn-dark"
              style={{ fontSize: 11.5 }}
            >
              + {tpl}
            </button>
          ))}
        </div>

        <div className="card" style={{ padding: 16 }}>
          {groups.length === 0 ? (
            <div style={{ textAlign: "center", padding: 26, color: "#71717a", fontSize: 13 }}>Henüz akıllı grup tanımlanmadı.</div>
          ) : (
            groups.map((g) => (
              <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <div>
                  <strong style={{ color: "#fafafa" }}>{g.name}</strong> — <span style={{ color: "#a1a1aa" }}>{g.description || g.rules.join(", ")}</span>
                </div>
                <button
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/software/smart-groups/${g.id}`, { method: "DELETE" });
                    loadAll();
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

        {showGroupModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 440, padding: 20, display: "grid", gap: 11 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Akıllı Grup</h3>
              <input value={gName} onChange={(e) => setGName(e.target.value)} placeholder="Grup Adı *" className="input-dark" />
              <input value={gDesc} onChange={(e) => setGDesc(e.target.value)} placeholder="Açıklama" className="input-dark" />
              <input value={gRule} onChange={(e) => setGRule(e.target.value)} placeholder="Eşleşme Kuralı (örn. RAM < 8GB)" className="input-dark" />
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowGroupModal(false)} className="btn-dark">İptal</button>
                <button
                  onClick={async () => {
                    if (!gName.trim()) return;
                    await authFetch(`${apiBase}/api/software/smart-groups${scopeQs}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: gName.trim(), description: gDesc, rules: gRule ? [gRule] : [] })
                    });
                    setGName("");
                    setGRule("");
                    setShowGroupModal(false);
                    loadAll();
                  }}
                  className="btn-accent"
                >
                  Oluştur
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 5. KURULUM PROFİLLERİ (PAKET DEMETLERİ) =====================
  if (mode === "bundles") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div>
            <div style={{ fontSize: 11, color: "#71717a" }}>Yazılım Dağıtımı &gt; Kurulum Profilleri</div>
            <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Kurulum Profilleri (Paket Demetleri)</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Birden fazla paketi tek seferde paralel dağıtın.</div>
          </div>
          <button onClick={() => setShowBundleModal(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Bundle
          </button>
        </div>

        <div className="card" style={{ padding: 16 }}>
          {bundles.length === 0 ? (
            <div style={{ textAlign: "center", padding: 26, color: "#71717a", fontSize: 13 }}>Henüz bir kurulum profili oluşturmadınız.</div>
          ) : (
            bundles.map((b) => (
              <div key={b.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <div>
                  <strong style={{ color: "#fafafa" }}>{b.name}</strong> — {b.packageNames.join(", ")}
                </div>
                <button
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/software/bundles/${b.id}`, { method: "DELETE" });
                    loadAll();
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

        {showBundleModal && (
          <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
            <div className="card" style={{ width: "100%", maxWidth: 460, padding: 20, display: "grid", gap: 11 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Yeni Bundle</h3>
              <input value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Profil Adı * (örn. Yeni Personel Kurulumu)" className="input-dark" />
              <textarea value={bDesc} onChange={(e) => setBDesc(e.target.value)} placeholder="Açıklama" rows={2} className="input-dark" />
              <div style={{ fontSize: 12, color: "#a1a1aa" }}>Paketler:</div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                {CATALOG_PACKAGES.map((p) => (
                  <label key={p.slug} style={{ display: "flex", gap: 6, fontSize: 12, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={bPkgs.includes(p.name)}
                      onChange={(e) => setBPkgs((prev) => (e.target.checked ? [...prev, p.name] : prev.filter((x) => x !== p.name)))}
                    />
                    {p.name}
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", gap: 14, fontSize: 12 }}>
                <label style={{ cursor: "pointer" }}>
                  <input type="radio" checked={bPolicy === "continue"} onChange={() => setBPolicy("continue")} /> Diğerleri devam etsin
                </label>
                <label style={{ cursor: "pointer" }}>
                  <input type="radio" checked={bPolicy === "stop"} onChange={() => setBPolicy("stop")} /> Hepsini durdur
                </label>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                <button onClick={() => setShowBundleModal(false)} className="btn-dark">İptal</button>
                <button
                  disabled={!bName.trim() || bPkgs.length === 0}
                  onClick={async () => {
                    await authFetch(`${apiBase}/api/software/bundles${scopeQs}`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ name: bName.trim(), description: bDesc, packageNames: bPkgs, failurePolicy: bPolicy })
                    });
                    setBName("");
                    setBPkgs([]);
                    setShowBundleModal(false);
                    loadAll();
                  }}
                  className="btn-accent"
                >
                  Oluştur
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ===================== 6. DAĞITIM RAPORU =====================
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div>
        <div style={{ fontSize: 11, color: "#71717a" }}>Yazılım Dağıtımı &gt; Dağıtım Raporu</div>
        <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Dağıtım Raporu</h1>
        <div style={{ fontSize: 12, color: "#a1a1aa" }}>Son 30 gün için dağıtım özetini oluşturup CSV olarak dışa aktarabilirsiniz.</div>
      </div>

      <div className="card" style={{ padding: 14, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button onClick={() => setRepGenerated(true)} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          Rapor Oluştur
        </button>
        <button
          disabled={!repGenerated}
          onClick={() => {
            const csv = [["Paket", "Sürüm", "Mod", "Cihaz Sayısı", "Durum", "Tarih"], ...deployments.map((d) => [d.packageName, d.packageVersion, d.mode, String(d.targetDeviceIds.length), d.status, new Date(d.createdAtUtc).toLocaleString("tr-TR")])]
              .map((r) => r.join(","))
              .join("\n");
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
            a.download = "dagitim-raporu.csv";
            a.click();
          }}
          className="btn-dark"
          style={{ opacity: repGenerated ? 1 : 0.45 }}
        >
          ⬇ Excel / CSV İndir
        </button>
      </div>

      <div className="card" style={{ padding: 18 }}>
        {!repGenerated ? (
          <div style={{ textAlign: "center", padding: 24, color: "#71717a", fontSize: 13 }}>
            Henüz rapor oluşturulmadı. &quot;Rapor Oluştur&quot; butonuna basın.
          </div>
        ) : deployments.length === 0 ? (
          <div style={{ textAlign: "center", padding: 24, color: "#71717a", fontSize: 13 }}>Bu tarih aralığında dağıtım kaydı yok.</div>
        ) : (
          deployments.map((d) => (
            <div key={d.id} style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <span><strong>{d.packageName} v{d.packageVersion}</strong> ({d.mode}) — {d.targetDeviceIds.length} cihaz</span>
              <span style={{ color: "#4ade80" }}>{d.status}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
