"use client";

import React, { useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary, Ticket } from "../types/api";

export type TicketPageMode = "list" | "create" | "history" | "contacts";

const TICKET_TYPE_GROUPS: { group: string; items: string[] }[] = [
  { group: "Donanım", items: ["Donanım Arızası", "Ekipman Talebi", "Donanım Yükseltme", "Çevre Birimi Sorunu", "Cihaz Değişimi"] },
  { group: "Yazılım", items: ["Yazılım Kurulumu", "Yazılım Güncellemesi", "Lisans Yönetimi", "Yazılım Yapılandırma", "Uygulama Hatası"] },
  { group: "Ağ", items: ["Ağ Bağlantısı", "VPN Erişimi", "Bant Genişliği Sorunu", "Güvenlik Duvarı Yapılandırma", "Ağ Erişim Talebi"] },
  { group: "Güvenlik", items: ["Güvenlik Olayı", "Erişim Talebi", "Yetki Değişikliği", "Şifre Sıfırlama", "Güvenlik Politikası Sorusu"] },
  { group: "Sistem", items: ["Sistem Kesilmesi", "Performans Sorunu", "Yedekleme/Geri Yükleme", "Veritabanı Sorunu", "Entegrasyon Sorunu"] },
  { group: "Kullanıcı Hesabı", items: ["Hesap Oluşturma", "Hesap Düzenleme", "Hesap Deaktifasyon"] },
  { group: "Altyapı", items: ["Sunucu Sorunu", "Depolama Sorunu", "Bulut Servisi Sorunu", "Sanallaştırma Sorunu", "Altyapı Bakımı"] },
  { group: "Diğer", items: ["Eğitim Talebi", "Dokümantasyon Talebi", "Danışmanlık Talebi", "Özellik Talebi", "Genel Soru"] }
];

const STATUS_COLS = ["Yeni", "Devam Ediyor", "Çözüldü", "Kapandı"];

export function TicketsModuleView({
  apiBase,
  mode,
  tickets,
  devices,
  currentUserEmail,
  onNavigate,
  onReload
}: {
  apiBase: string;
  mode: TicketPageMode;
  tickets: Ticket[];
  devices: DeviceSummary[];
  currentUserEmail: string;
  onNavigate: (next: TicketPageMode) => void;
  onReload: () => void;
}) {
  // List state
  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null);

  // Create form state
  const [title, setTitle] = useState("");
  const [priority, setPriority] = useState("Orta");
  const [category, setCategory] = useState("Genel Soru");
  const [hostname, setHostname] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // History state
  const [histDays, setHistDays] = useState<1 | 7 | 30>(30);

  // Contacts search
  const [contactSearch, setContactSearch] = useState("");

  const exportTicketsCsv = (rows: Ticket[]) => {
    const csv = [
      ["ID", "Başlık", "Cihaz", "Tip", "Öncelik", "Durum", "Tarih"],
      ...rows.map((t) => [t.id, t.title, t.hostname, t.category, t.priority, t.status, new Date(t.createdAtUtc).toLocaleString("tr-TR")])
    ]
      .map((r) => r.map((c) => `"${String(c || "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "destek-talepleri.csv";
    a.click();
  };

  const updateStatus = async (id: string, status: string) => {
    await authFetch(`${apiBase}/api/tickets/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    if (selectedTicket?.id === id) setSelectedTicket({ ...selectedTicket, status });
    onReload();
  };

  const createTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    setSubmitting(true);
    try {
      const fullDesc = dueDate ? `${description.trim()}\n\nVade Tarihi: ${dueDate}` : description.trim();
      await authFetch(`${apiBase}/api/tickets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          hostname: hostname || "Genel",
          category,
          priority,
          description: fullDesc
        })
      });
      setTitle("");
      setDescription("");
      setDueDate("");
      onReload();
      onNavigate("list");
    } finally {
      setSubmitting(false);
    }
  };

  // ===================== 2. YENİ TALEP =====================
  if (mode === "create") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Destek Talepleri &gt; Yeni Talep</div>
          <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Yeni Destek Talebi</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>Yeni bir destek talebi oluşturun</div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1.55fr 1fr", gap: 16, alignItems: "start" }}>
          <form onSubmit={createTicket} className="card" style={{ padding: 20, display: "grid", gap: 14 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                <label style={{ color: "#d4d4d8" }}>Başlık *</label>
                <span style={{ color: "#71717a" }}>{title.length}/100</span>
              </div>
              <input maxLength={100} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Talep başlığını girin" className="input-dark" style={{ width: "100%" }} required />
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 6 }}>Öncelik *</label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                {["Düşük", "Orta", "Yüksek", "Kritik"].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriority(p)}
                    style={{
                      padding: "8px 10px",
                      borderRadius: 7,
                      border: priority === p ? "1px solid #3b82f6" : "1px solid #27272a",
                      background: priority === p ? "rgba(37,99,235,0.2)" : "#141417",
                      color: priority === p ? "#fafafa" : "#a1a1aa",
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: "pointer"
                    }}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Tip *</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                  {TICKET_TYPE_GROUPS.map((g) => (
                    <optgroup key={g.group} label={g.group}>
                      {g.items.map((item) => (
                        <option key={item} value={item}>{item}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>İlişkili Cihaz (Opsiyonel)</label>
                <select value={hostname} onChange={(e) => setHostname(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                  <option value="">Genel</option>
                  {devices.map((d) => (
                    <option key={d.deviceId} value={d.hostname}>{d.hostname} ({d.activeUser})</option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Vade Tarihi (Opsiyonel)</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="input-dark" />
              <div style={{ fontSize: 11, color: "#71717a", marginTop: 3 }}>Bu tarih geldiğinde ilgili kişiye hatırlatma düşülür.</div>
            </div>

            <div>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                <label style={{ color: "#d4d4d8" }}>Açıklama *</label>
                <span style={{ color: "#71717a" }}>{description.length}/2000</span>
              </div>
              <textarea
                maxLength={2000}
                rows={5}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Sorunu detaylı olarak açıklayın..."
                className="input-dark"
                style={{ width: "100%" }}
                required
              />
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => onNavigate("list")} className="btn-dark">İptal</button>
              <button type="submit" disabled={submitting} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "9px 18px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
                {submitting ? "Oluşturuluyor..." : "Talebi Oluştur"}
              </button>
            </div>
          </form>

          {/* Right Live Preview Card */}
          <div className="card" style={{ padding: 18, display: "grid", gap: 10 }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "#71717a", textTransform: "uppercase" }}>Önizleme</div>
            <div style={{ fontSize: 16, fontWeight: 700, color: title ? "#fafafa" : "#52525b" }}>
              {title || "Talep başlığı..."}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 6, background: "#431407", color: "#fb923c", fontWeight: 600 }}>{priority}</span>
              <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 6, background: "#1e293b", color: "#93c5fd", fontWeight: 600 }}>{category}</span>
              {hostname && <span style={{ fontSize: 11, padding: "2px 8px", borderRadius: 6, background: "#27272a", color: "#d4d4d8" }}>🖥 {hostname}</span>}
            </div>
            <div style={{ fontSize: 12.5, color: description ? "#d4d4d8" : "#52525b", whiteSpace: "pre-wrap", minHeight: 70 }}>
              {description || "Talep açıklaması..."}
            </div>
            <div style={{ paddingTop: 10, borderTop: "1px solid #26262a", fontSize: 11.5, color: "#71717a", display: "flex", justifyContent: "space-between" }}>
              <span>{currentUserEmail}</span>
              <span>{new Date().toLocaleDateString("tr-TR")}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ===================== 3. TALEP GEÇMİŞİ =====================
  if (mode === "history") {
    const cutoff = Date.now() - histDays * 86400000;
    const histRows = tickets.filter((t) => new Date(t.createdAtUtc).getTime() >= cutoff);
    const todayCount = tickets.filter((t) => Date.now() - new Date(t.createdAtUtc).getTime() < 86400000).length;
    const weekCount = tickets.filter((t) => Date.now() - new Date(t.createdAtUtc).getTime() < 7 * 86400000).length;

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <button onClick={() => onNavigate("list")} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontSize: 12 }}>
              ← Destek Talepleri
            </button>
            <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Talep Geçmişi</h1>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>Tüm talep işlemlerinin kaydı</div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={onReload} className="btn-dark">↻ Yenile</button>
            <button onClick={() => exportTicketsCsv(histRows)} className="btn-dark">⬇ CSV Dışa Aktar</button>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          <TicketKpi label="Filtreye uyan kayıt" value={histRows.length} />
          <TicketKpi label="Bugünkü hareket" value={todayCount} color="#60a5fa" />
          <TicketKpi label="Son 7 gün" value={weekCount} color="#4ade80" />
          <TicketKpi label="Toplam talep" value={tickets.length} color="#f59e0b" />
        </div>

        <div style={{ display: "flex", gap: 6 }}>
          {([
            { d: 1, label: "Bugün" },
            { d: 7, label: "7 gün" },
            { d: 30, label: "30 gün" }
          ] as const).map((p) => (
            <button key={p.d} onClick={() => setHistDays(p.d)} className="btn-dark" style={{ borderColor: histDays === p.d ? "#3b82f6" : "#2e2e33" }}>
              {p.label}
            </button>
          ))}
        </div>

        <div className="card" style={{ padding: 16 }}>
          {histRows.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: "#71717a", fontSize: 13 }}>Geçmiş bilgisi yok</div>
          ) : (
            histRows.map((t) => (
              <div key={t.id} style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <div>
                  <strong style={{ color: "#fafafa" }}>[{t.id}] {t.title}</strong>
                  <div style={{ fontSize: 12, color: "#a1a1aa" }}>{t.hostname} • {t.category} • Durum: <strong>{t.status}</strong></div>
                </div>
                <span style={{ fontSize: 11.5, color: "#71717a" }}>{new Date(t.createdAtUtc).toLocaleString("tr-TR")}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // ===================== 4. TALEP SAHİPLERİ =====================
  if (mode === "contacts") {
    const contactMap = new Map<string, { name: string; count: number; lastDate: string }>();
    tickets.forEach((t) => {
      const key = t.hostname || "Genel";
      const cur = contactMap.get(key);
      if (!cur) contactMap.set(key, { name: key, count: 1, lastDate: t.createdAtUtc });
      else cur.count++;
    });
    const contacts = [...contactMap.values()].filter((c) => !contactSearch.trim() || c.name.toLowerCase().includes(contactSearch.toLowerCase()));

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Talep Sahipleri</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
            Ajan veya panel üzerinden talep açan kişi ve cihazların iletişim bilgileri. İlk talepte otomatik oluşur.
          </div>
        </div>
        <input
          value={contactSearch}
          onChange={(e) => setContactSearch(e.target.value)}
          placeholder="Ad, e-posta, bilgisayar veya oturum adı ile ara"
          className="input-dark"
          style={{ maxWidth: 380 }}
        />
        <div className="card" style={{ padding: 16 }}>
          {contacts.length === 0 ? (
            <div style={{ padding: 24, textAlign: "center", color: "#71717a", fontSize: 13 }}>
              Henüz talep açan kimse yok. Bir kullanıcı ilk talebini açtığında burada görünecektir.
            </div>
          ) : (
            contacts.map((c) => (
              <div key={c.name} style={{ display: "flex", justifyContent: "space-between", padding: "10px 0", borderBottom: "1px solid #242429", fontSize: 13 }}>
                <strong style={{ color: "#fafafa" }}>👤 {c.name}</strong>
                <span style={{ color: "#a1a1aa" }}>{c.count} talep • Son: {new Date(c.lastDate).toLocaleDateString("tr-TR")}</span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // ===================== 1. TALEP LİSTESİ =====================
  const filtered = tickets.filter((t) => {
    if (statusFilter !== "all" && t.status !== statusFilter) return false;
    if (priorityFilter !== "all" && t.priority !== priorityFilter) return false;
    if (search.trim() && !`${t.title} ${t.description} ${t.hostname} ${t.category}`.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Destek Talepleri</h1>
        <div style={{ display: "flex", gap: 8 }}>
          <button onClick={() => exportTicketsCsv(filtered)} className="btn-dark">⬇ Dışa aktar</button>
          <button onClick={() => onNavigate("create")} style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
            + Yeni Talep
          </button>
        </div>
      </div>

      {/* Status Pills */}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {[
          { id: "all", label: "Tümü", count: tickets.length },
          { id: "Yeni", label: "Açık", count: tickets.filter((t) => t.status === "Yeni").length },
          { id: "Devam Ediyor", label: "Devam Eden", count: tickets.filter((t) => t.status === "Devam Ediyor").length },
          { id: "Çözüldü", label: "Çözüldü", count: tickets.filter((t) => t.status === "Çözüldü").length },
          { id: "Kapandı", label: "Kapalı", count: tickets.filter((t) => t.status === "Kapandı").length }
        ].map((p) => (
          <button
            key={p.id}
            onClick={() => setStatusFilter(p.id)}
            className="btn-dark"
            style={{ borderColor: statusFilter === p.id ? "#3b82f6" : "#2e2e33", fontSize: 12 }}
          >
            {p.label} <span style={{ color: "#71717a", marginLeft: 4 }}>{p.count}</span>
          </button>
        ))}
      </div>

      {/* Toolbar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Taleplerde ara..." className="input-dark" style={{ width: 230 }} />
          {["all", "Kritik", "Yüksek", "Orta", "Düşük"].map((pr) => (
            <button
              key={pr}
              onClick={() => setPriorityFilter(pr)}
              className="btn-dark"
              style={{ fontSize: 11.5, padding: "5px 9px", borderColor: priorityFilter === pr ? "#f97316" : "#2e2e33" }}
            >
              {pr === "all" ? "Tüm Öncelikler" : pr}
            </button>
          ))}
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          <button onClick={() => setViewMode("board")} className="btn-dark" style={{ borderColor: viewMode === "board" ? "#3b82f6" : "#2e2e33" }}>Pano</button>
          <button onClick={() => setViewMode("list")} className="btn-dark" style={{ borderColor: viewMode === "list" ? "#3b82f6" : "#2e2e33" }}>Liste</button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 36, textAlign: "center", color: "#71717a" }}>
          <div style={{ marginBottom: 12 }}>Seçilen filtrede talep bulunamadı.</div>
          <button onClick={() => onNavigate("create")} className="btn-accent">+ Yeni Talep</button>
        </div>
      ) : viewMode === "board" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 12 }}>
          {STATUS_COLS.map((col) => {
            const colItems = filtered.filter((t) => t.status === col);
            return (
              <div key={col} className="card" style={{ padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "#fafafa", display: "flex", justifyContent: "space-between" }}>
                  <span>{col}</span>
                  <span style={{ color: "#71717a" }}>{colItems.length}</span>
                </div>
                {colItems.map((t) => (
                  <div
                    key={t.id}
                    onClick={() => setSelectedTicket(t)}
                    style={{ background: "#141417", border: "1px solid #27272a", borderRadius: 8, padding: 10, cursor: "pointer" }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>{t.title}</div>
                    {t.description && (
                      <div style={{ fontSize: 11.5, color: "#a1a1aa", marginTop: 4, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>
                        {t.description}
                      </div>
                    )}
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, color: "#71717a", marginTop: 8 }}>
                      <span>{t.hostname}</span>
                      <span style={{ color: "#fb923c" }}>{t.priority}</span>
                    </div>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 12 }}>
                <th style={{ padding: 10 }}>ID</th>
                <th style={{ padding: 10 }}>Başlık</th>
                <th style={{ padding: 10 }}>Cihaz</th>
                <th style={{ padding: 10 }}>Tip</th>
                <th style={{ padding: 10 }}>Öncelik</th>
                <th style={{ padding: 10 }}>Durum</th>
                <th style={{ padding: 10 }}>Tarih</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id} onClick={() => setSelectedTicket(t)} style={{ borderBottom: "1px solid #242429", cursor: "pointer" }}>
                  <td style={{ padding: 10, fontFamily: "monospace", color: "#71717a" }}>{t.id}</td>
                  <td style={{ padding: 10, fontWeight: 600, color: "#fafafa" }}>{t.title}</td>
                  <td style={{ padding: 10, color: "#60a5fa" }}>{t.hostname}</td>
                  <td style={{ padding: 10, color: "#a1a1aa" }}>{t.category}</td>
                  <td style={{ padding: 10, color: "#fb923c" }}>{t.priority}</td>
                  <td style={{ padding: 10 }}>{t.status}</td>
                  <td style={{ padding: 10, color: "#71717a" }}>{new Date(t.createdAtUtc).toLocaleDateString("tr-TR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail Modal */}
      {selectedTicket && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.72)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, padding: 16 }}>
          <div className="card" style={{ width: "100%", maxWidth: 520, padding: 22, display: "grid", gap: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>[{selectedTicket.id}] {selectedTicket.title}</h3>
              <button onClick={() => setSelectedTicket(null)} className="btn-dark">✕</button>
            </div>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>
              Cihaz: <strong style={{ color: "#fafafa" }}>{selectedTicket.hostname}</strong> • Tip: {selectedTicket.category} • Öncelik: {selectedTicket.priority}
            </div>
            <div style={{ padding: 12, background: "#141417", borderRadius: 8, fontSize: 13, color: "#e4e4e7", whiteSpace: "pre-wrap" }}>
              {selectedTicket.description || "Açıklama girilmemiş."}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {STATUS_COLS.map((st) => (
                <button
                  key={st}
                  onClick={() => updateStatus(selectedTicket.id, st)}
                  className="btn-dark"
                  style={{ borderColor: selectedTicket.status === st ? "#3b82f6" : "#2e2e33" }}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TicketKpi({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <div className="card" style={{ padding: "14px 16px" }}>
      <div style={{ fontSize: 11.5, color: "#a1a1aa" }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, color: color || "#fafafa", marginTop: 4 }}>{value}</div>
    </div>
  );
}
