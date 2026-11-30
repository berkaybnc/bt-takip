"use client";

import React, { useState } from "react";
import { authFetch } from "../lib/authFetch";
import {
  CredentialSummary,
  DeviceSummary,
  ManualAsset,
  Organization,
  SoftwareLicense,
  Ticket,
  WarrantyRecord
} from "../types/api";

export function AgentsListView({
  devices,
  searchText,
  onSelectAgent,
  onRemoteConnect,
  onRefreshInventory
}: {
  devices: DeviceSummary[];
  searchText: string;
  onSelectAgent: (d: DeviceSummary) => void;
  onRemoteConnect: (remoteId: string, hostname: string) => void;
  onRefreshInventory: (deviceId: string) => void;
}) {
  const [statusFilter, setStatusFilter] = useState<"all" | "online" | "offline">("all");
  const [platformFilter, setPlatformFilter] = useState<string>("all");

  const online = devices.filter((d) => d.isOnline).length;
  const offline = devices.length - online;
  const critical = devices.filter((d) => d.cpuUsagePercent >= 90 || d.ramUsagePercent >= 90 || d.diskUsagePercent >= 90).length;

  const filtered = devices.filter((d) => {
    if (statusFilter === "online" && !d.isOnline) return false;
    if (statusFilter === "offline" && d.isOnline) return false;
    if (platformFilter !== "all" && d.osName !== platformFilter) return false;
    if (searchText.trim()) {
      const q = searchText.toLowerCase();
      return (
        d.hostname.toLowerCase().includes(q) ||
        d.activeUser.toLowerCase().includes(q) ||
        d.remoteId.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const platforms = [...new Set(devices.map((d) => d.osName))];

  return (
    <div>
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Ajanlar</div>
        <h1 style={{ margin: "4px 0 2px", fontSize: 22 }}>Ajanlar</h1>
        <div style={{ fontSize: 12, color: "#a1a1aa" }}>Tüm ajanları yönetin ve izleyin</div>
      </div>

      {/* 5 KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 12, marginBottom: 16 }}>
        <MiniKpi label="Ajanlar" value={`${devices.length}`} />
        <MiniKpi label="Çevrimiçi" value={`${online}`} color="#4ade80" />
        <MiniKpi label="Çevrimdışı" value={`${offline}`} color="#f87171" />
        <MiniKpi label="Kritik" value={`${critical}`} color="#f59e0b" />
        <MiniKpi label="Kayıtlı" value={`${devices.length}`} color="#60a5fa" />
      </div>

      {/* Filters */}
      <div className="card" style={{ padding: 14, marginBottom: 14, display: "flex", gap: 10, flexWrap: "wrap" }}>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "all" | "online" | "offline")} className="input-dark">
          <option value="all">Tüm Durumlar</option>
          <option value="online">Çevrimiçi</option>
          <option value="offline">Çevrimdışı</option>
        </select>
        <select value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)} className="input-dark">
          <option value="all">Tüm Platformlar</option>
          {platforms.map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
              <th style={{ padding: 11 }}>Durum</th>
              <th style={{ padding: 11 }}>Ajan</th>
              <th style={{ padding: 11 }}>Firma</th>
              <th style={{ padding: 11 }}>Kullanıcı</th>
              <th style={{ padding: 11 }}>Platform</th>
              <th style={{ padding: 11 }}>Versiyon</th>
              <th style={{ padding: 11 }}>Desk ID</th>
              <th style={{ padding: 11 }}>CPU</th>
              <th style={{ padding: 11 }}>Bellek</th>
              <th style={{ padding: 11 }}>Disk</th>
              <th style={{ padding: 11 }}>Son Görülme</th>
              <th style={{ padding: 11 }}>İşlemler</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={12} style={{ padding: 28, textAlign: "center", color: "#71717a" }}>
                  Kriterlere uygun ajan bulunamadı.
                </td>
              </tr>
            ) : (
              filtered.map((d) => (
                <tr key={d.deviceId} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 11 }}>
                    <span style={{ color: d.isOnline ? "#4ade80" : "#f87171", fontWeight: 600 }}>
                      ● {d.isOnline ? "Çevrimiçi" : "Çevrimdışı"}
                    </span>
                  </td>
                  <td style={{ padding: 11 }}>
                    <button
                      onClick={() => onSelectAgent(d)}
                      style={{ background: "none", border: "none", color: "#fafafa", fontWeight: 600, cursor: "pointer", padding: 0, textDecoration: "underline" }}
                    >
                      {d.hostname}
                    </button>
                  </td>
                  <td style={{ padding: 11, color: "#f97316", fontSize: 12, fontWeight: 600 }}>{d.companyName || "-"}</td>
                  <td style={{ padding: 11, color: "#a1a1aa" }}>{d.activeUser}</td>
                  <td style={{ padding: 11 }}>{d.osName}</td>
                  <td style={{ padding: 11, color: "#a1a1aa" }}>v{d.agentVersion}</td>
                  <td style={{ padding: 11, fontFamily: "monospace", color: "#60a5fa" }}>{d.remoteId}</td>
                  <td style={{ padding: 11 }}>{d.cpuUsagePercent.toFixed(1)}%</td>
                  <td style={{ padding: 11 }}>{d.ramUsagePercent.toFixed(1)}%</td>
                  <td style={{ padding: 11 }}>{d.diskUsagePercent.toFixed(1)}%</td>
                  <td style={{ padding: 11, fontSize: 12, color: "#71717a" }}>{new Date(d.lastSeenUtc).toLocaleTimeString("tr-TR")}</td>
                  <td style={{ padding: 11, display: "flex", gap: 6 }}>
                    <button onClick={() => onSelectAgent(d)} className="btn-dark">Detay</button>
                    <button onClick={() => onRemoteConnect(d.remoteId, d.hostname)} className="btn-accent">RustDesk</button>
                    <button onClick={() => onRefreshInventory(d.deviceId)} className="btn-dark" title="Envanteri Yenile">↻</button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TicketsView({
  apiBase,
  tickets,
  onReload
}: {
  apiBase: string;
  tickets: Ticket[];
  onReload: () => void;
}) {
  const [mode, setMode] = useState<"board" | "list">("board");
  const [showForm, setShowForm] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);
  const [title, setTitle] = useState("");
  const [hostname, setHostname] = useState("");
  const [priority, setPriority] = useState("Orta");
  const [description, setDescription] = useState("");

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await authFetch(`${apiBase}/api/tickets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, hostname: hostname || "Genel", priority, description })
    });
    setTitle("");
    setDescription("");
    setShowForm(false);
    onReload();
  };

  const updateStatus = async (id: string, status: string) => {
    await authFetch(`${apiBase}/api/tickets/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    if (selectedTicket?.id === id) {
      setSelectedTicket({ ...selectedTicket, status });
    }
    onReload();
  };

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Destek Talepleri</div>
          <h1 style={{ margin: "4px 0 0", fontSize: 22 }}>Destek Talepleri ({tickets.length})</h1>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => setMode("list")} className="btn-dark" style={{ borderColor: mode === "list" ? "#e87a1e" : "#323238" }}>☰ Liste</button>
          <button onClick={() => setMode("board")} className="btn-dark" style={{ borderColor: mode === "board" ? "#e87a1e" : "#323238" }}>▦ Pano (Kanban)</button>
          <button onClick={() => setShowForm((v) => !v)} className="btn-accent">+ Yeni Talep</button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={createTicket} className="card" style={{ padding: 16, marginBottom: 16, display: "grid", gap: 10 }}>
          <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr", gap: 10 }}>
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Talep başlığı" className="input-dark" required />
            <input value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="Cihaz / Host Adı" className="input-dark" />
            <select value={priority} onChange={(e) => setPriority(e.target.value)} className="input-dark">
              <option value="Düşük">Düşük</option>
              <option value="Orta">Orta</option>
              <option value="Yüksek">Yüksek</option>
              <option value="Kritik">Kritik</option>
            </select>
          </div>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Sorunun detaylı açıklaması..." className="input-dark" rows={3} />
          <div>
            <button type="submit" className="btn-accent">Talebi Oluştur</button>
          </div>
        </form>
      )}

      {/* Selected Ticket Full Detail Drawer */}
      {selectedTicket && (
        <div className="card" style={{ padding: 18, marginBottom: 16, borderColor: "#e87a1e" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 12, color: "#f97316", fontWeight: 600 }}>
                Talep #{selectedTicket.id} • {selectedTicket.priority} • {selectedTicket.hostname}
              </div>
              <h3 style={{ margin: "4px 0 0", fontSize: 17, color: "#fafafa" }}>{selectedTicket.title}</h3>
            </div>
            <button onClick={() => setSelectedTicket(null)} className="btn-dark">✕ Kapat</button>
          </div>
          <div style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 14, fontSize: 13, color: "#e4e4e7", whiteSpace: "pre-wrap", marginBottom: 12 }}>
            {selectedTicket.description?.trim() ? selectedTicket.description : "Açıklama girilmemiş."}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: "#71717a" }}>
            <span>Oluşturulma: {new Date(selectedTicket.createdAtUtc).toLocaleString("tr-TR")}</span>
            <select value={selectedTicket.status} onChange={(e) => updateStatus(selectedTicket.id, e.target.value)} className="input-dark" style={{ padding: "5px 10px" }}>
              <option value="Yeni">Yeni</option>
              <option value="Devam Ediyor">Devam Ediyor</option>
              <option value="Çözüldü">Çözüldü</option>
              <option value="Kapandı">Kapandı</option>
            </select>
          </div>
        </div>
      )}

      {mode === "board" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          {["Yeni", "Devam Ediyor", "Çözüldü", "Kapandı"].map((col) => (
            <div key={col} className="card" style={{ padding: 12, background: "#161618" }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 10, color: "#a1a1aa" }}>
                {col} ({tickets.filter((t) => t.status === col).length})
              </div>
              {tickets
                .filter((t) => t.status === col)
                .map((t) => (
                  <div key={t.id} className="card" style={{ padding: 11, marginBottom: 8, fontSize: 12 }}>
                    <div
                      onClick={() => setSelectedTicket(t)}
                      style={{ fontWeight: 600, marginBottom: 4, color: "#fafafa", cursor: "pointer", textDecoration: "underline" }}
                    >
                      #{t.id} — {t.title}
                    </div>
                    <div style={{ color: "#71717a", marginBottom: 6 }}>{t.hostname} • {t.priority}</div>
                    {t.description?.trim() && (
                      <div style={{ color: "#d4d4d8", fontSize: 11.5, background: "#141417", padding: "6px 8px", borderRadius: 6, marginBottom: 8, whiteSpace: "pre-wrap" }}>
                        {t.description}
                      </div>
                    )}
                    <select value={t.status} onChange={(e) => updateStatus(t.id, e.target.value)} className="input-dark" style={{ width: "100%", padding: "4px 6px", fontSize: 11 }}>
                      <option value="Yeni">Yeni</option>
                      <option value="Devam Ediyor">Devam Ediyor</option>
                      <option value="Çözüldü">Çözüldü</option>
                      <option value="Kapandı">Kapandı</option>
                    </select>
                  </div>
                ))}
            </div>
          ))}
        </div>
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 10 }}>ID</th>
                <th style={{ padding: 10 }}>Başlık</th>
                <th style={{ padding: 10 }}>Açıklama</th>
                <th style={{ padding: 10 }}>Cihaz</th>
                <th style={{ padding: 10 }}>Öncelik</th>
                <th style={{ padding: 10 }}>Durum</th>
              </tr>
            </thead>
            <tbody>
              {tickets.map((t) => (
                <tr key={t.id} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 10, fontFamily: "monospace" }}>#{t.id}</td>
                  <td style={{ padding: 10, fontWeight: 600 }}>
                    <button onClick={() => setSelectedTicket(t)} style={{ background: "none", border: "none", color: "#fafafa", fontWeight: 600, cursor: "pointer", padding: 0, textDecoration: "underline" }}>
                      {t.title}
                    </button>
                  </td>
                  <td style={{ padding: 10, color: "#d4d4d8", maxWidth: 340, whiteSpace: "pre-wrap" }}>{t.description || "-"}</td>
                  <td style={{ padding: 10 }}>{t.hostname}</td>
                  <td style={{ padding: 10 }}>{t.priority}</td>
                  <td style={{ padding: 10 }}>
                    <select value={t.status} onChange={(e) => updateStatus(t.id, e.target.value)} className="input-dark" style={{ padding: "4px 6px", fontSize: 12 }}>
                      <option value="Yeni">Yeni</option>
                      <option value="Devam Ediyor">Devam Ediyor</option>
                      <option value="Çözüldü">Çözüldü</option>
                      <option value="Kapandı">Kapandı</option>
                    </select>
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

export function InventoryView({
  apiBase,
  assets,
  isTrash,
  onReload
}: {
  apiBase: string;
  assets: ManualAsset[];
  isTrash: boolean;
  onReload: () => void;
}) {
  const [name, setName] = useState("");
  const [deviceType, setDeviceType] = useState("Masaüstü Bilgisayar");
  const [serialNumber, setSerialNumber] = useState("");
  const [department, setDepartment] = useState("BT");

  const addAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await authFetch(`${apiBase}/api/assets`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, deviceType, serialNumber, department })
    });
    setName("");
    setSerialNumber("");
    onReload();
  };

  const deleteAsset = async (id: string) => {
    await authFetch(`${apiBase}/api/assets/${id}`, { method: "DELETE" });
    onReload();
  };

  const restoreAsset = async (id: string) => {
    await authFetch(`${apiBase}/api/assets/${id}/restore`, { method: "POST" });
    onReload();
  };

  return (
    <div>
      <h1 style={{ margin: "0 0 14px", fontSize: 22 }}>
        {isTrash ? `Çöp Kutusu — 30 Günlük (${assets.length})` : `Varlık Envanteri (${assets.length})`}
      </h1>

      {!isTrash && (
        <form onSubmit={addAsset} className="card" style={{ padding: 14, marginBottom: 14, display: "grid", gridTemplateColumns: "2fr 1.5fr 1.5fr 1fr auto", gap: 10 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Varlık Adı (örn. HP Switch 24p)" className="input-dark" required />
          <select value={deviceType} onChange={(e) => setDeviceType(e.target.value)} className="input-dark">
            {["Masaüstü Bilgisayar", "Dizüstü Bilgisayar", "Sanal Sunucu", "Fiziksel Sunucu", "Router", "Switch", "Firewall", "Yazıcı", "Telefon", "Tablet", "UPS", "Diğer"].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <input value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} placeholder="Seri Numarası" className="input-dark" />
          <input value={department} onChange={(e) => setDepartment(e.target.value)} placeholder="Departman" className="input-dark" />
          <button type="submit" className="btn-accent">+ Yeni Envanter</button>
        </form>
      )}

      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
              <th style={{ padding: 10 }}>Varlık Etiketi</th>
              <th style={{ padding: 10 }}>Ad</th>
              <th style={{ padding: 10 }}>Tür</th>
              <th style={{ padding: 10 }}>Seri No</th>
              <th style={{ padding: 10 }}>Departman</th>
              <th style={{ padding: 10 }}>İşlemler</th>
            </tr>
          </thead>
          <tbody>
            {assets.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: 24, textAlign: "center", color: "#71717a" }}>Kayıt yok.</td>
              </tr>
            ) : (
              assets.map((a) => (
                <tr key={a.id} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 10, fontFamily: "monospace", color: "#f97316" }}>{a.assetTag}</td>
                  <td style={{ padding: 10, fontWeight: 600 }}>{a.name}</td>
                  <td style={{ padding: 10 }}>{a.deviceType}</td>
                  <td style={{ padding: 10, color: "#a1a1aa" }}>{a.serialNumber || "-"}</td>
                  <td style={{ padding: 10 }}>{a.department}</td>
                  <td style={{ padding: 10, display: "flex", gap: 8 }}>
                    {!isTrash ? (
                      <>
                        <a href={`${apiBase}/api/assets/${a.id}/label.svg`} target="_blank" className="btn-dark" style={{ textDecoration: "none" }}>
                          🏷 50×25mm Etiket
                        </a>
                        <button onClick={() => deleteAsset(a.id)} className="btn-dark" style={{ color: "#f87171" }}>Sil</button>
                      </>
                    ) : (
                      <button onClick={() => restoreAsset(a.id)} className="btn-accent">Geri Yükle</button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function VaultView({
  apiBase,
  items,
  onReload
}: {
  apiBase: string;
  items: CredentialSummary[];
  onReload: () => void;
}) {
  const [title, setTitle] = useState("");
  const [targetHost, setTargetHost] = useState("");
  const [protocol, setProtocol] = useState("RDP");
  const [username, setUsername] = useState("");
  const [plainSecret, setPlainSecret] = useState("");
  const [revealed, setRevealed] = useState<Record<string, string>>({});

  const addItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !plainSecret.trim()) return;
    await authFetch(`${apiBase}/api/vault`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, targetHost, protocol, username, plainSecret, notes: "" })
    });
    setTitle("");
    setTargetHost("");
    setUsername("");
    setPlainSecret("");
    onReload();
  };

  const revealSecret = async (id: string) => {
    const res = await authFetch(`${apiBase}/api/vault/${id}/reveal`, { method: "POST" });
    if (res.ok) {
      const data = await res.json();
      setRevealed((prev) => ({ ...prev, [id]: data.secret }));
      onReload();
    }
  };

  return (
    <div>
      <h1 style={{ margin: "0 0 14px", fontSize: 22 }}>Cihaz Kimlik Bilgileri — AES-256-GCM Şifre Kasası ({items.length})</h1>

      <form onSubmit={addItem} className="card" style={{ padding: 14, marginBottom: 14, display: "grid", gridTemplateColumns: "1.5fr 1.5fr 0.8fr 1fr 1fr auto", gap: 8 }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Başlık (örn. DC01 RDP)" className="input-dark" required />
        <input value={targetHost} onChange={(e) => setTargetHost(e.target.value)} placeholder="Host / IP" className="input-dark" />
        <select value={protocol} onChange={(e) => setProtocol(e.target.value)} className="input-dark">
          <option value="RDP">RDP</option>
          <option value="SSH">SSH</option>
          <option value="Web">Web</option>
          <option value="Database">DB</option>
        </select>
        <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Kullanıcı" className="input-dark" />
        <input type="password" value={plainSecret} onChange={(e) => setPlainSecret(e.target.value)} placeholder="Parola" className="input-dark" required />
        <button type="submit" className="btn-accent">+ Kaydet</button>
      </form>

      <div className="card" style={{ padding: 14 }}>
        {items.length === 0 ? (
          <p style={{ color: "#71717a", fontSize: 13 }}>Henüz kayıtlı kimlik bilgisi yok.</p>
        ) : (
          items.map((v) => (
            <div key={v.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <div>
                <strong>{v.title}</strong> ({v.protocol}://{v.targetHost}) • Kullanıcı: <code>{v.username}</code> • Erişim: {v.accessCount}
                {revealed[v.id] && (
                  <span style={{ marginLeft: 12, background: "#14532d", color: "#4ade80", padding: "2px 8px", borderRadius: 6, fontFamily: "monospace" }}>
                    {revealed[v.id]}
                  </span>
                )}
              </div>
              <button onClick={() => revealSecret(v.id)} className="btn-dark">👁 Şifreyi Göster</button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OrganizationsAndLicensesView({
  apiBase,
  isSuperAdmin,
  orgs,
  warranties,
  licenses,
  onReload
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  orgs: Organization[];
  warranties: WarrantyRecord[];
  licenses: SoftwareLicense[];
  onReload: () => void;
}) {
  const [companyName, setCompanyName] = useState("");
  const [planTier, setPlanTier] = useState("Standard");
  const [maxDevices, setMaxDevices] = useState("25");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [createdInfo, setCreatedInfo] = useState("");

  const createOrgWithAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!companyName.trim() || !adminEmail.trim() || !adminPassword.trim()) return;
    const res = await authFetch(`${apiBase}/api/organizations/with-admin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        companyName,
        planTier,
        maxDevices: Number(maxDevices) || 25,
        adminEmail,
        adminFullName: `${companyName} Yöneticisi`,
        adminPassword
      })
    });
    if (res.ok) {
      const data = await res.json();
      setCreatedInfo(`Firma oluşturuldu! Firma Sahibi Girişi: ${adminEmail} • Kurum Token: ${data.organization.customerToken}`);
      setCompanyName("");
      setAdminEmail("");
      setAdminPassword("");
      onReload();
    }
  };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div className="card" style={{ padding: 18 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 18 }}>
          {isSuperAdmin ? `Firmalar & Firma Admin Panelleri (${orgs.length})` : "Firmanız & Lisans Bilgileri"}
        </h2>

        {isSuperAdmin && (
          <form onSubmit={createOrgWithAdmin} style={{ display: "grid", gap: 10, marginBottom: 16, padding: 14, background: "#141417", border: "1px solid #27272a", borderRadius: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>+ Yeni Firma ve Firma Yöneticisi Hesabı Oluştur</div>
            <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr 0.7fr 1.4fr 1fr auto", gap: 8 }}>
              <input value={companyName} onChange={(e) => setCompanyName(e.target.value)} placeholder="Firma Adı (örn. ABC Makina)" className="input-dark" required />
              <select value={planTier} onChange={(e) => setPlanTier(e.target.value)} className="input-dark">
                <option value="Free">Free</option>
                <option value="Basic">Basic</option>
                <option value="Standard">Standard</option>
                <option value="Enterprise">Enterprise</option>
              </select>
              <input type="number" value={maxDevices} onChange={(e) => setMaxDevices(e.target.value)} placeholder="Koltuk" className="input-dark" />
              <input type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="Firma Admin E-posta" className="input-dark" required />
              <input type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} placeholder="Admin Şifre" className="input-dark" required />
              <button type="submit" className="btn-accent">Oluştur</button>
            </div>
            {createdInfo && <div style={{ fontSize: 12, color: "#4ade80" }}>✓ {createdInfo}</div>}
          </form>
        )}

        {orgs.length === 0 ? (
          <p style={{ color: "#71717a", fontSize: 13 }}>Henüz firma eklenmedi. Yukarıdan yeni bir firma ve yönetici hesabı oluşturabilirsiniz.</p>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
            {orgs.map((o) => (
              <div key={o.id} style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 12, fontSize: 13 }}>
                <div style={{ fontWeight: 700, color: "#fff" }}>{o.name}</div>
                <div style={{ color: "#a1a1aa", fontSize: 12 }}>{o.planTier} • {o.maxDevices} koltuk</div>
                <div style={{ fontFamily: "monospace", fontSize: 11, color: "#f97316", marginTop: 6, wordBreak: "break-all" }}>
                  Token: {o.customerToken}
                </div>
                <a
                  href={`${apiBase}/api/downloads/config?token=${encodeURIComponent(o.customerToken)}`}
                  className="btn-dark"
                  style={{ display: "inline-block", marginTop: 8, textDecoration: "none", fontSize: 11 }}
                >
                  ⬇ Bu Firma İçin agent-config.json İndir
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 }}>
        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Yazılım Lisansları ({licenses.length})</h3>
          {licenses.length === 0 ? <p style={{ color: "#71717a", fontSize: 13 }}>Kayıtlı yazılım lisansı yok.</p> : licenses.map((l) => (
            <div key={l.id} style={{ padding: "6px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <strong>{l.softwareName}</strong> ({l.tier}) • {l.totalSeats} koltuk • {l.daysRemaining} gün kaldı
            </div>
          ))}
        </div>

        <div className="card" style={{ padding: 18 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 15 }}>Donanım Garantileri ({warranties.length})</h3>
          {warranties.length === 0 ? <p style={{ color: "#71717a", fontSize: 13 }}>Kayıtlı garanti yok.</p> : warranties.map((w) => (
            <div key={w.id} style={{ padding: "6px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
              <strong>{w.assetName}</strong> ({w.vendor}) • {w.status} ({w.daysRemaining} gün)
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function MiniKpi({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="card" style={{ padding: "12px 14px" }}>
      <div style={{ fontSize: 12, color: "#71717a" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
