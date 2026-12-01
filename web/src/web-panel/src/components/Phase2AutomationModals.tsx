"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";

interface ScheduledReportItem {
  id: string;
  name: string;
  reportType: string;
  frequency: string;
  sendHourUtc: number;
  recipients: string[];
  enabled: boolean;
  lastRunUtc?: string | null;
  lastStatus?: string | null;
}

interface NotificationPrefs {
  performance: boolean;
  security: boolean;
  system: boolean;
  software: boolean;
  management: boolean;
  tickets: boolean;
  digestFrequency: string;
  cpuThreshold: number;
  ramThreshold: number;
  diskThreshold: number;
}

export function ScheduledReportsModal({
  apiBase,
  isSuperAdmin,
  companyFilter,
  onClose
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  companyFilter: string;
  onClose: () => void;
}) {
  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const [tab, setTab] = useState<"schedules" | "smtp">("schedules");
  const [jobs, setJobs] = useState<ScheduledReportItem[]>([]);
  const [name, setName] = useState("");
  const [reportType, setReportType] = useState("Genel Envanter");
  const [frequency, setFrequency] = useState("Haftalık");
  const [hour, setHour] = useState(6);
  const [recipients, setRecipients] = useState("");
  const [msg, setMsg] = useState("");

  // SMTP
  const [host, setHost] = useState("");
  const [port, setPort] = useState(587);
  const [enableSsl, setEnableSsl] = useState(true);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [fromAddress, setFromAddress] = useState("");
  const [testEmail, setTestEmail] = useState("");

  const loadAll = async () => {
    const [jr, sr] = await Promise.all([
      authFetch(`${apiBase}/api/scheduled-reports${scopeQs}`),
      authFetch(`${apiBase}/api/smtp`)
    ]);
    if (jr.ok) setJobs(await jr.json());
    if (sr.ok) {
      const s = await sr.json();
      setHost(s.host || "");
      setPort(s.port || 587);
      setEnableSsl(s.enableSsl ?? true);
      setUsername(s.username || "");
      setFromAddress(s.fromAddress || "");
    }
  };

  useEffect(() => { loadAll(); }, []);

  const createJob = async () => {
    const recList = recipients.split(",").map((x) => x.trim()).filter(Boolean);
    if (recList.length === 0) { setMsg("En az bir alıcı e-posta girin."); return; }
    const r = await authFetch(`${apiBase}/api/scheduled-reports${scopeQs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: name.trim() || reportType,
        reportType,
        frequency,
        sendHourUtc: hour,
        recipients: recList,
        enabled: true
      })
    });
    if (r.ok) {
      setName("");
      setRecipients("");
      setMsg("Zamanlanmış rapor kaydedildi.");
      await loadAll();
    }
  };

  const runJob = async (id: string) => {
    const r = await authFetch(`${apiBase}/api/scheduled-reports/${id}/run`, { method: "POST" });
    const d = await r.json().catch(() => null);
    setMsg(r.ok ? (d?.message || "Gönderildi.") : (d?.error || "Gönderim başarısız."));
    await loadAll();
  };

  const deleteJob = async (id: string) => {
    await authFetch(`${apiBase}/api/scheduled-reports/${id}`, { method: "DELETE" });
    await loadAll();
  };

  const saveSmtp = async () => {
    const r = await authFetch(`${apiBase}/api/smtp`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ host, port, enableSsl, username, password, fromAddress, fromName: "BT Takip" })
    });
    if (r.ok) {
      setPassword("");
      setMsg("SMTP ayarları kaydedildi.");
    }
  };

  const sendTest = async () => {
    const r = await authFetch(`${apiBase}/api/smtp/test`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ toEmail: testEmail })
    });
    const d = await r.json().catch(() => null);
    setMsg(r.ok ? (d?.message || "Test e-postası gönderildi.") : (d?.error || "Test başarısız."));
  };

  return (
    <div style={backdrop}>
      <div style={{ ...card, maxWidth: 680, maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
        <div style={header}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>⏰ Zamanlanmış Raporlar &amp; SMTP</h3>
          <button onClick={onClose} style={xBtn}>✕</button>
        </div>

        <div style={{ display: "flex", gap: 8, padding: "10px 20px", borderBottom: "1px solid #27272a" }}>
          <button onClick={() => setTab("schedules")} style={tabBtn(tab === "schedules")}>Zamanlanmış Görevler ({jobs.length})</button>
          {isSuperAdmin && <button onClick={() => setTab("smtp")} style={tabBtn(tab === "smtp")}>SMTP Ayarları</button>}
        </div>

        <div style={{ padding: 20, overflowY: "auto", display: "flex", flexDirection: "column", gap: 14 }}>
          {msg && <div style={{ padding: 10, borderRadius: 8, background: "rgba(59,130,246,0.12)", border: "1px solid rgba(59,130,246,0.35)", color: "#93c5fd", fontSize: 12 }}>{msg}</div>}

          {tab === "schedules" ? (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Görev Adı (örn. Haftalık Envanter)" style={inputStyle} />
                <select value={reportType} onChange={(e) => setReportType(e.target.value)} style={inputStyle}>
                  <option value="Genel Envanter">Genel Envanter</option>
                  <option value="Sistem Performansı">Sistem Performansı</option>
                  <option value="Güvenlik Olayları">Güvenlik Olayları</option>
                  <option value="Garanti & Lisans">Garanti &amp; Lisans</option>
                </select>
                <select value={frequency} onChange={(e) => setFrequency(e.target.value)} style={inputStyle}>
                  <option value="Günlük">Günlük</option>
                  <option value="Haftalık">Haftalık</option>
                  <option value="Aylık">Aylık</option>
                </select>
                <input type="number" min={0} max={23} value={hour} onChange={(e) => setHour(Number(e.target.value))} placeholder="Gönderim Saati (UTC 0-23)" style={inputStyle} />
              </div>
              <input value={recipients} onChange={(e) => setRecipients(e.target.value)} placeholder="Alıcı E-postalar (virgülle ayırın: a@firma.com, b@firma.com)" style={inputStyle} />
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button onClick={createJob} style={primaryBtn}>+ Zamanlama Ekle</button>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
                {jobs.map((j) => (
                  <div key={j.id} style={{ padding: 12, borderRadius: 8, background: "#141416", border: "1px solid #27272a", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                    <div style={{ fontSize: 12 }}>
                      <div style={{ fontWeight: 600, color: "#fafafa", fontSize: 13 }}>{j.name} · <span style={{ color: "#60a5fa" }}>{j.reportType}</span></div>
                      <div style={{ color: "#a1a1aa", marginTop: 2 }}>{j.frequency} (UTC {String(j.sendHourUtc).padStart(2, "0")}:00) · Alıcılar: {j.recipients.join(", ")}</div>
                      {j.lastStatus && <div style={{ color: "#71717a", marginTop: 2 }}>Son Durum: {j.lastStatus}</div>}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <button onClick={() => runJob(j.id)} style={secondaryBtn}>▶ Şimdi Gönder</button>
                      <button onClick={() => deleteJob(j.id)} style={{ ...secondaryBtn, color: "#f87171" }}>Sil</button>
                    </div>
                  </div>
                ))}
                {jobs.length === 0 && <div style={{ textAlign: "center", color: "#71717a", fontSize: 12, padding: 16 }}>Henüz zamanlanmış rapor yok.</div>}
              </div>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "grid", gridTemplateColumns: "2fr 1fr", gap: 10 }}>
                <input value={host} onChange={(e) => setHost(e.target.value)} placeholder="SMTP Sunucu (örn. smtp.office365.com)" style={inputStyle} />
                <input type="number" value={port} onChange={(e) => setPort(Number(e.target.value))} placeholder="Port (587)" style={inputStyle} />
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <input value={username} onChange={(e) => setUsername(e.target.value)} placeholder="SMTP Kullanıcı Adı" style={inputStyle} />
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="SMTP Şifre (değiştirmek için yazın)" style={inputStyle} />
              </div>
              <input value={fromAddress} onChange={(e) => setFromAddress(e.target.value)} placeholder="Gönderen E-posta (örn. bildirim@medicom.net.tr)" style={inputStyle} />
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#d4d4d8" }}>
                <input type="checkbox" checked={enableSsl} onChange={(e) => setEnableSsl(e.target.checked)} />
                SSL / STARTTLS Etkin
              </label>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 4 }}>
                <button onClick={saveSmtp} style={primaryBtn}>SMTP Kaydet</button>
                <input value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="Test alıcı e-posta (boş = kendi mailiniz)" style={{ ...inputStyle, flex: 1 }} />
                <button onClick={sendTest} style={secondaryBtn}>Test Gönder</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function NotificationPrefsModal({ apiBase, onClose }: { apiBase: string; onClose: () => void }) {
  const [prefs, setPrefs] = useState<NotificationPrefs>({
    performance: true, security: true, system: true, software: true, management: true, tickets: true,
    digestFrequency: "Günlük", cpuThreshold: 90, ramThreshold: 85, diskThreshold: 90
  });
  const [savedMsg, setSavedMsg] = useState("");

  useEffect(() => {
    authFetch(`${apiBase}/api/notifications/preferences`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setPrefs(d); });
  }, []);

  const save = async () => {
    const r = await authFetch(`${apiBase}/api/notifications/preferences`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(prefs)
    });
    if (r.ok) setSavedMsg("Bildirim tercihleriniz kaydedildi.");
  };

  return (
    <div style={backdrop}>
      <div style={{ ...card, maxWidth: 500 }}>
        <div style={header}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>⚙ Bildirim Tercihleri</h3>
          <button onClick={onClose} style={xBtn}>✕</button>
        </div>
        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
          {savedMsg && <div style={{ padding: 9, borderRadius: 8, background: "#14532d", color: "#86efac", fontSize: 12 }}>{savedMsg}</div>}

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
            {(
              [
                ["performance", "Performans Bildirimleri"],
                ["security", "Güvenlik Bildirimleri"],
                ["system", "Sistem Bildirimleri"],
                ["software", "Yazılım Bildirimleri"],
                ["management", "Yönetim (Lisans/Garanti)"],
                ["tickets", "Destek Talebi Bildirimleri"]
              ] as [keyof NotificationPrefs, string][]
            ).map(([k, label]) => (
              <label key={k} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#e4e4e7", cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[k])}
                  onChange={(e) => setPrefs((p) => ({ ...p, [k]: e.target.checked }))}
                />
                {label}
              </label>
            ))}
          </div>

          <div>
            <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 4 }}>E-posta Özet Sıklığı</label>
            <select value={prefs.digestFrequency} onChange={(e) => setPrefs((p) => ({ ...p, digestFrequency: e.target.value }))} style={inputStyle}>
              <option value="Yok">Yok</option>
              <option value="Günlük">Günlük</option>
              <option value="Haftalık">Haftalık</option>
            </select>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
            <div>
              <label style={{ display: "block", fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>CPU Eşik %</label>
              <input type="number" value={prefs.cpuThreshold} onChange={(e) => setPrefs((p) => ({ ...p, cpuThreshold: Number(e.target.value) }))} style={inputStyle} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>RAM Eşik %</label>
              <input type="number" value={prefs.ramThreshold} onChange={(e) => setPrefs((p) => ({ ...p, ramThreshold: Number(e.target.value) }))} style={inputStyle} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Disk Eşik %</label>
              <input type="number" value={prefs.diskThreshold} onChange={(e) => setPrefs((p) => ({ ...p, diskThreshold: Number(e.target.value) }))} style={inputStyle} />
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
            <button onClick={onClose} style={secondaryBtn}>Kapat</button>
            <button onClick={save} style={primaryBtn}>Kaydet</button>
          </div>
        </div>
      </div>
    </div>
  );
}

const backdrop: React.CSSProperties = { position: "fixed", inset: 0, background: "rgba(0,0,0,0.65)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 70, padding: 16 };
const card: React.CSSProperties = { width: "100%", background: "#18181b", border: "1px solid #27272a", borderRadius: 12, overflow: "hidden" };
const header: React.CSSProperties = { padding: "14px 20px", borderBottom: "1px solid #27272a", display: "flex", justifyContent: "space-between", alignItems: "center" };
const xBtn: React.CSSProperties = { background: "transparent", border: "none", color: "#a1a1aa", fontSize: 16, cursor: "pointer" };
const primaryBtn: React.CSSProperties = { background: "#3b82f6", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" };
const secondaryBtn: React.CSSProperties = { background: "#27272a", color: "#e4e4e7", border: "1px solid #3f3f46", borderRadius: 8, padding: "6px 11px", fontSize: 12, cursor: "pointer" };
const tabBtn = (active: boolean): React.CSSProperties => ({ background: active ? "#3b82f6" : "#27272a", color: "#fff", border: "none", borderRadius: 7, padding: "6px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" });
const inputStyle: React.CSSProperties = { width: "100%", background: "#141416", border: "1px solid #27272a", borderRadius: 8, padding: "8px 10px", color: "#fafafa", fontSize: 13, outline: "none" };
