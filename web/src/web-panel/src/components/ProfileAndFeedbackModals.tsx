"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { AuthUser } from "../types/api";

interface UploadedMeta {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

interface FeedbackItem {
  id: string;
  userEmail: string;
  userName: string;
  priority: string;
  message: string;
  attachments: UploadedMeta[];
  status: string;
  createdAtUtc: string;
}

export function Security2FAModal({
  apiBase,
  user,
  onUserUpdated,
  onClose
}: {
  apiBase: string;
  user: AuthUser;
  onUserUpdated: (updated: AuthUser) => void;
  onClose: () => void;
}) {
  const [setupData, setSetupData] = useState<{ secretBase32: string; otpAuthUri: string } | null>(null);
  const [code, setCode] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const startSetup = async () => {
    setError("");
    setBusy(true);
    try {
      const r = await authFetch(`${apiBase}/api/auth/2fa/setup`, { method: "POST" });
      if (r.ok) setSetupData(await r.json());
    } finally {
      setBusy(false);
    }
  };

  const verifyAndEnable = async () => {
    setError("");
    setBusy(true);
    try {
      const r = await authFetch(`${apiBase}/api/auth/2fa/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code })
      });
      if (!r.ok) {
        const d = await r.json().catch(() => null);
        setError(d?.error || "Kod doğrulanamadı.");
        return;
      }
      onUserUpdated({ ...user, twoFactorEnabled: true });
      setSetupData(null);
      setCode("");
      setStatusMsg("İki faktörlü doğrulama (2FA) başarıyla etkinleştirildi.");
    } finally {
      setBusy(false);
    }
  };

  const disable2FA = async () => {
    setError("");
    setBusy(true);
    try {
      const r = await authFetch(`${apiBase}/api/auth/2fa/disable`, { method: "POST" });
      if (r.ok) {
        onUserUpdated({ ...user, twoFactorEnabled: false });
        setStatusMsg("İki faktörlü doğrulama devre dışı bırakıldı.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={backdrop}>
      <div style={{ ...card, maxWidth: 480 }}>
        <div style={header}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>🔐 Profil &amp; İki Faktörlü Doğrulama (2FA)</h3>
          <button onClick={onClose} style={xBtn}>✕</button>
        </div>

        <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ padding: 12, borderRadius: 8, background: "#141416", border: "1px solid #27272a", fontSize: 13 }}>
            <div style={{ fontWeight: 600, color: "#fafafa" }}>{user.fullName}</div>
            <div style={{ fontSize: 12, color: "#a1a1aa" }}>{user.email} · {user.role}</div>
            <div style={{ marginTop: 8 }}>
              2FA Durumu:{" "}
              <span style={{
                padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600,
                background: user.twoFactorEnabled ? "#14532d" : "#3f3f46",
                color: user.twoFactorEnabled ? "#86efac" : "#d4d4d8"
              }}>
                {user.twoFactorEnabled ? "Aktif (TOTP)" : "Kapalı"}
              </span>
            </div>
          </div>

          {statusMsg && <div style={{ padding: 10, borderRadius: 8, background: "#14532d", color: "#86efac", fontSize: 12 }}>{statusMsg}</div>}
          {error && <div style={{ padding: 10, borderRadius: 8, background: "#450a0a", color: "#fca5a5", fontSize: 12 }}>{error}</div>}

          {!user.twoFactorEnabled && !setupData && (
            <button onClick={startSetup} disabled={busy} style={primaryBtn}>
              {busy ? "Hazırlanıyor..." : "2FA Kurulumunu Başlat"}
            </button>
          )}

          {setupData && (
            <div style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center" }}>
              <div style={{ fontSize: 12, color: "#d4d4d8", textAlign: "center" }}>
                Google Authenticator, Microsoft Authenticator veya Authy uygulamasıyla QR kodu tarayın:
              </div>
              <div style={{ background: "#fff", padding: 10, borderRadius: 10 }}>
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(setupData.otpAuthUri)}`}
                  alt="2FA QR Code"
                  width={160}
                  height={160}
                />
              </div>
              <div style={{ fontSize: 11, color: "#a1a1aa", textAlign: "center" }}>
                Manuel Kurulum Anahtarı: <code style={{ color: "#93c5fd" }}>{setupData.secretBase32}</code>
              </div>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="6 haneli doğrulama kodu"
                style={{ ...inputStyle, textAlign: "center", letterSpacing: 4, fontSize: 16 }}
              />
              <button onClick={verifyAndEnable} disabled={busy || code.length !== 6} style={{ ...primaryBtn, width: "100%", opacity: code.length === 6 ? 1 : 0.5 }}>
                Doğrula ve 2FA&apos;yı Etkinleştir
              </button>
            </div>
          )}

          {user.twoFactorEnabled && (
            <button onClick={disable2FA} disabled={busy} style={{ ...secondaryBtn, color: "#fca5a5" }}>
              2FA&apos;yı Devre Dışı Bırak
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function FeedbackModal({
  apiBase,
  isSuperAdmin,
  onClose
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"send" | "list">("send");
  const [priority, setPriority] = useState("Orta");
  const [message, setMessage] = useState("");
  const [attachments, setAttachments] = useState<UploadedMeta[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [doneMsg, setDoneMsg] = useState("");
  const [list, setList] = useState<FeedbackItem[]>([]);

  const loadList = async () => {
    const r = await authFetch(`${apiBase}/api/feedback`);
    if (r.ok) setList(await r.json());
  };

  useEffect(() => {
    if (tab === "list") loadList();
  }, [tab]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const r = await authFetch(`${apiBase}/api/uploads`, { method: "POST", body: fd });
      if (r.ok) {
        const meta: UploadedMeta = await r.json();
        setAttachments((prev) => [...prev, meta]);
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const submitFeedback = async () => {
    if (!message.trim()) return;
    setSending(true);
    try {
      const r = await authFetch(`${apiBase}/api/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ priority, message: message.trim(), attachments })
      });
      if (r.ok) {
        setMessage("");
        setAttachments([]);
        setDoneMsg("Geri bildiriminiz başarıyla iletildi. Teşekkür ederiz!");
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={backdrop}>
      <div style={{ ...card, maxWidth: 560, maxHeight: "88vh", display: "flex", flexDirection: "column" }}>
        <div style={header}>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>💬 Geri Bildirim Gönder</h3>
          <button onClick={onClose} style={xBtn}>✕</button>
        </div>

        {isSuperAdmin && (
          <div style={{ display: "flex", gap: 6, padding: "8px 20px", borderBottom: "1px solid #27272a" }}>
            <button onClick={() => setTab("send")} style={{ ...secondaryBtn, background: tab === "send" ? "#3b82f6" : "#27272a", borderColor: "transparent" }}>
              Yeni Geri Bildirim
            </button>
            <button onClick={() => setTab("list")} style={{ ...secondaryBtn, background: tab === "list" ? "#3b82f6" : "#27272a", borderColor: "transparent" }}>
              Gelen Geri Bildirimler ({list.length})
            </button>
          </div>
        )}

        <div style={{ padding: 20, overflowY: "auto", display: "flex", flexDirection: "column", gap: 12 }}>
          {tab === "send" ? (
            <>
              {doneMsg && <div style={{ padding: 10, borderRadius: 8, background: "#14532d", color: "#86efac", fontSize: 12 }}>{doneMsg}</div>}
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Öncelik Seviyesi</label>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} style={inputStyle}>
                  <option value="Düşük">Düşük</option>
                  <option value="Orta">Orta</option>
                  <option value="Yüksek">Yüksek</option>
                  <option value="Kritik">Kritik</option>
                </select>
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Mesajınız *</label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={4}
                  placeholder="Önerinizi, hata bildiriminizi veya talebinizi yazın..."
                  style={{ ...inputStyle, resize: "vertical" }}
                />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>
                  Ekran Görüntüsü / Dosya Ekle (Max 15 MB)
                </label>
                <input type="file" onChange={handleFileChange} disabled={uploading} style={{ fontSize: 12, color: "#d4d4d8" }} />
                {uploading && <span style={{ fontSize: 12, color: "#60a5fa", marginLeft: 8 }}>Yükleniyor...</span>}
                {attachments.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                    {attachments.map((a) => (
                      <span key={a.id} style={{ padding: "3px 8px", borderRadius: 6, background: "#27272a", fontSize: 11, color: "#e4e4e7" }}>
                        📎 {a.fileName} ({Math.max(1, Math.round(a.sizeBytes / 1024))} KB)
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
                <button onClick={onClose} style={secondaryBtn}>Kapat</button>
                <button onClick={submitFeedback} disabled={sending || !message.trim()} style={{ ...primaryBtn, opacity: message.trim() ? 1 : 0.5 }}>
                  {sending ? "Gönderiliyor..." : "Gönder"}
                </button>
              </div>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {list.length === 0 ? (
                <div style={{ padding: 24, textAlign: "center", color: "#a1a1aa", fontSize: 13 }}>Henüz geri bildirim yok.</div>
              ) : (
                list.map((fb) => (
                  <div key={fb.id} style={{ padding: 12, borderRadius: 8, background: "#141416", border: "1px solid #27272a" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 6 }}>
                      <strong style={{ color: "#fafafa" }}>{fb.userName} ({fb.userEmail})</strong>
                      <span style={{ color: "#a1a1aa" }}>{fb.priority} · {new Date(fb.createdAtUtc).toLocaleString("tr-TR")}</span>
                    </div>
                    <div style={{ fontSize: 13, color: "#d4d4d8", whiteSpace: "pre-wrap" }}>{fb.message}</div>
                    {fb.attachments?.length > 0 && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                        {fb.attachments.map((att) => (
                          <a
                            key={att.id}
                            href={`${apiBase}/api/uploads/${att.id}`}
                            target="_blank"
                            rel="noreferrer"
                            style={{ fontSize: 11, color: "#60a5fa", textDecoration: "underline" }}
                          >
                            📎 {att.fileName}
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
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
const secondaryBtn: React.CSSProperties = { background: "#27272a", color: "#e4e4e7", border: "1px solid #3f3f46", borderRadius: 8, padding: "7px 12px", fontSize: 12, cursor: "pointer" };
const inputStyle: React.CSSProperties = { width: "100%", background: "#141416", border: "1px solid #27272a", borderRadius: 8, padding: "8px 10px", color: "#fafafa", fontSize: 13, outline: "none" };
