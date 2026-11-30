"use client";

import React, { useEffect, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { Organization } from "../types/api";

interface AgentSettingsData {
  scopeKey: string;
  ransomwareDetectionEnabled: boolean;
  workStartTime: string;
  workEndTime: string;
  workDays: string[];
  networkDiscoveryEnabled: boolean;
  locationTrackingEnabled: boolean;
  showAgentUi: boolean;
  hasUninstallPassword: boolean;
  updatedAtUtc: string;
}

const WEEK_DAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];
const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => {
  const h = String(Math.floor(i / 2)).padStart(2, "0");
  const m = i % 2 === 0 ? "00" : "30";
  return `${h}:${m}`;
});

export function AgentSettingsView({
  apiBase,
  isSuperAdmin,
  companyFilter,
  orgs,
  onNavigateDesk
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  companyFilter: string;
  orgs: Organization[];
  onNavigateDesk: () => void;
}) {
  const [settings, setSettings] = useState<AgentSettingsData>({
    scopeKey: "global",
    ransomwareDetectionEnabled: true,
    workStartTime: "09:00",
    workEndTime: "18:00",
    workDays: ["Pzt", "Sal", "Çar", "Per", "Cum"],
    networkDiscoveryEnabled: false,
    locationTrackingEnabled: false,
    showAgentUi: true,
    hasUninstallPassword: false,
    updatedAtUtc: new Date().toISOString()
  });
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [showPwdForm, setShowPwdForm] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwdError, setPwdError] = useState("");

  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const activeOrgName =
    isSuperAdmin && companyFilter
      ? orgs.find((o) => o.customerToken === companyFilter)?.name ?? companyFilter
      : isSuperAdmin
        ? "Tüm Firmalar (Varsayılan)"
        : "Organizasyonunuz";

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(""), 3000);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    authFetch(`${apiBase}/api/agent-settings${scopeQs}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setSettings(data);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiBase, scopeQs]);

  const persist = async (next: AgentSettingsData, msg = "Ayarlar kaydedildi") => {
    setSettings(next);
    const res = await authFetch(`${apiBase}/api/agent-settings${scopeQs}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ransomwareDetectionEnabled: next.ransomwareDetectionEnabled,
        workStartTime: next.workStartTime,
        workEndTime: next.workEndTime,
        workDays: next.workDays,
        networkDiscoveryEnabled: next.networkDiscoveryEnabled,
        locationTrackingEnabled: next.locationTrackingEnabled,
        showAgentUi: next.showAgentUi
      })
    });
    if (res.ok) {
      const updated = await res.json();
      setSettings(updated);
      flash(msg);
    }
  };

  const toggleDay = (day: string) => {
    const exists = settings.workDays.includes(day);
    const nextDays = exists
      ? settings.workDays.filter((d) => d !== day)
      : WEEK_DAYS.filter((d) => d === day || settings.workDays.includes(d));
    setSettings((prev) => ({ ...prev, workDays: nextDays }));
  };

  const saveUninstallPassword = async (clear = false) => {
    setPwdError("");
    if (!clear) {
      if (newPassword.trim().length < 6) {
        setPwdError("Şifre en az 6 karakter olmalıdır.");
        return;
      }
      if (newPassword !== confirmPassword) {
        setPwdError("Şifreler eşleşmiyor.");
        return;
      }
    }

    const res = await authFetch(`${apiBase}/api/agent-settings/uninstall-password${scopeQs}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: clear ? "" : newPassword.trim() })
    });
    if (res.ok) {
      const updated = await res.json();
      setSettings(updated);
      setNewPassword("");
      setConfirmPassword("");
      setShowPwdForm(false);
      flash(clear ? "Kaldırma şifresi kaldırıldı" : "Ajan kaldırma şifresi kaydedildi");
    }
  };

  const daysSummary =
    settings.workDays.length === 5 &&
    ["Pzt", "Sal", "Çar", "Per", "Cum"].every((d) => settings.workDays.includes(d))
      ? "Pzt-Cum"
      : settings.workDays.join(", ") || "Gün seçilmedi";

  return (
    <div style={{ maxWidth: 820, margin: "0 auto", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Ajan Ayarları</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
            Kapsam: <strong style={{ color: "#e4e4e7" }}>{activeOrgName}</strong>
            {loading && " • Yükleniyor..."}
          </div>
        </div>
        {statusMsg && (
          <span
            style={{
              background: "#14532d",
              border: "1px solid #166534",
              color: "#4ade80",
              padding: "6px 12px",
              borderRadius: 8,
              fontSize: 12,
              fontWeight: 600
            }}
          >
            ✓ {statusMsg}
          </span>
        )}
      </div>

      {/* Top Info Banner */}
      <div
        style={{
          background: "rgba(30, 58, 138, 0.22)",
          border: "1px solid rgba(59, 130, 246, 0.35)",
          borderRadius: 10,
          padding: "12px 16px",
          display: "flex",
          gap: 10,
          alignItems: "flex-start"
        }}
      >
        <span style={{ color: "#60a5fa", fontSize: 16, lineHeight: 1.2 }}>ⓘ</span>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: "#93c5fd" }}>Ajan Güvenlik Yapılandırması</div>
          <div style={{ fontSize: 12, color: "#bfdbfe", opacity: 0.85, marginTop: 2 }}>
            Bu ayarlar ajanlarınızın güvenlik davranışını belirler. Değişiklikler tüm bağlı ajanlara uygulanacaktır.
          </div>
        </div>
      </div>

      {/* 1. Fidye Yazılım Algılama */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 10 }}>
          <span>🛡</span>
          <span>Fidye Yazılım Algılama</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#e4e4e7" }}>Fidye Yazılım Algılamayı Etkinleştir</div>
            <div style={{ fontSize: 12, color: "#71717a", marginTop: 2 }}>
              Organizasyonunuzdaki tüm ajanlar için fidye yazılım algılamayı etkinleştirin veya devre dışı bırakın.
            </div>
          </div>
          <ToggleSwitch
            checked={settings.ransomwareDetectionEnabled}
            label="Fidye Yazılım Algılamayı Etkinleştir"
            onChange={(v) => persist({ ...settings, ransomwareDetectionEnabled: v })}
          />
        </div>
      </div>

      {/* 2. Mesai Saatleri */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>
          <span>🕒</span>
          <span>Mesai Saatleri</span>
        </div>
        <div style={{ fontSize: 12, color: "#71717a", marginBottom: 14 }}>
          Aktif mesai: ({settings.workStartTime}-{settings.workEndTime}, {daysSummary})
        </div>

        <div style={{ display: "flex", gap: 12, marginBottom: 14, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Başlangıç</div>
            <select
              value={settings.workStartTime}
              onChange={(e) => setSettings((p) => ({ ...p, workStartTime: e.target.value }))}
              className="input-dark"
              style={{ minWidth: 110 }}
            >
              {TIME_OPTIONS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div>
            <div style={{ fontSize: 11, color: "#a1a1aa", marginBottom: 4 }}>Bitiş</div>
            <select
              value={settings.workEndTime}
              onChange={(e) => setSettings((p) => ({ ...p, workEndTime: e.target.value }))}
              className="input-dark"
              style={{ minWidth: 110 }}
            >
              {TIME_OPTIONS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 8 }}>Çalışma günleri</div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 12 }}>
          {WEEK_DAYS.map((day) => (
            <label key={day} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "#e4e4e7", cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={settings.workDays.includes(day)}
                onChange={() => toggleDay(day)}
                style={{ accentColor: "#2563eb", width: 15, height: 15 }}
              />
              {day}
            </label>
          ))}
        </div>

        <div style={{ fontSize: 11, color: "#71717a", marginBottom: 14, display: "flex", gap: 6, alignItems: "flex-start" }}>
          <span>ⓘ</span>
          <span>
            Personel Aktivitesi raporları (geçmiş günler dahil) ve mesai dışı RDP alarmları bu saatlere göre hesaplanır.
            Mesaiyi daraltmak RDP alarmlarını artırabilir.
          </span>
        </div>

        <button
          onClick={() => persist(settings, "Mesai saatleri kaydedildi")}
          style={{
            background: "#2563eb",
            border: "none",
            color: "#ffffff",
            padding: "8px 16px",
            borderRadius: 7,
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer"
          }}
        >
          Kaydet
        </button>
      </div>

      {/* 3. Ağ Keşfi */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 10 }}>
          <span>🌐</span>
          <span>Ağ Keşfi</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#e4e4e7" }}>Ağ Keşfini Etkinleştir</div>
            <div style={{ fontSize: 12, color: "#71717a", marginTop: 2 }}>
              Bu organizasyon için otomatik ağ keşfini etkinleştirin veya devre dışı bırakın.
            </div>
          </div>
          <ToggleSwitch
            checked={settings.networkDiscoveryEnabled}
            label="Ağ Keşfini Etkinleştir"
            onChange={(v) => persist({ ...settings, networkDiscoveryEnabled: v })}
          />
        </div>
      </div>

      {/* 4. Ajan Konumu */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 10 }}>
          <span>📍</span>
          <span>Ajan Konumu</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#e4e4e7" }}>Konum takibini etkinleştir</div>
            <div style={{ fontSize: 12, color: "#71717a", marginTop: 2 }}>
              Açık olduğunda bu organizasyondaki ajanlar konum bilgisi gönderir ve konum sınırı giriş/çıkış alarmları çalışır.
            </div>
          </div>
          <ToggleSwitch
            checked={settings.locationTrackingEnabled}
            label="Konum takibini etkinleştir"
            onChange={(v) => persist({ ...settings, locationTrackingEnabled: v })}
          />
        </div>
      </div>

      {/* 5. Ajan arayüzü */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 10 }}>
          <span>🖥</span>
          <span>Ajan arayüzü</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#e4e4e7" }}>Kullanıcıya ajan arayüzünü göster</div>
            <div style={{ fontSize: 12, color: "#71717a", marginTop: 2 }}>
              Kapatıldığında bu organizasyondaki Windows makinelerinde ajan arayüzü gizlenir ve kullanıcıya gösterilmez.
              Ajan arka planda çalışmaya devam eder.
            </div>
          </div>
          <ToggleSwitch
            checked={settings.showAgentUi}
            onChange={(v) => persist({ ...settings, showAgentUi: v })}
          />
        </div>
        <div style={{ fontSize: 11, color: "#71717a", marginTop: 10, display: "flex", gap: 6, alignItems: "flex-start" }}>
          <span>ⓘ</span>
          <span>
            Arayüz gizliyken kullanıcı destek talebi açamaz, &quot;Tanı Gönder&quot;i kullanamaz, paket kuramaz,
            hız testi yapamaz ve masaüstü bildirimleri almaz.
          </span>
        </div>
      </div>

      {/* 6. Gözetimsiz erişim */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 8 }}>
          <span>💻</span>
          <span>Gözetimsiz erişim</span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div style={{ fontSize: 12, color: "#71717a", maxWidth: 520 }}>
            Makine bazlı gözetimsiz erişim Desk &gt; Cihazlar sayfasından yönetilir. Açıkken teknisyen o makineye
            onay beklemeden ve parola girmeden bağlanabilir.
          </div>
          <button
            onClick={onNavigateDesk}
            style={{
              background: "rgba(37, 99, 235, 0.14)",
              border: "1px solid rgba(59, 130, 246, 0.45)",
              color: "#60a5fa",
              padding: "8px 14px",
              borderRadius: 7,
              fontSize: 12,
              fontWeight: 600,
              cursor: "pointer",
              whiteSpace: "nowrap"
            }}
          >
            Desk Cihazlar&apos;a git →
          </button>
        </div>
      </div>

      {/* 7. Ajan Kaldırma Şifresi */}
      <div className="card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 8 }}>
          <span>🔒</span>
          <span>Ajan Kaldırma Şifresi</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: "2px 8px",
              borderRadius: 999,
              background: settings.hasUninstallPassword ? "#14532d" : "#27272a",
              color: settings.hasUninstallPassword ? "#4ade80" : "#a1a1aa"
            }}
          >
            {settings.hasUninstallPassword ? "✓ Ayarlandı" : "Ayarlanmadı"}
          </span>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <div style={{ fontSize: 12, color: "#71717a" }}>
            Organizasyonunuzun ajanlarını yetkisiz kaldırmaya karşı şifre ile koruyun.
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {settings.hasUninstallPassword && (
              <button onClick={() => saveUninstallPassword(true)} className="btn-dark" style={{ fontSize: 12 }}>
                Şifreyi Kaldır
              </button>
            )}
            <button
              onClick={() => setShowPwdForm((v) => !v)}
              style={{
                background: "rgba(37, 99, 235, 0.14)",
                border: "1px solid rgba(59, 130, 246, 0.45)",
                color: "#60a5fa",
                padding: "8px 14px",
                borderRadius: 7,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer"
              }}
            >
              🔒 {settings.hasUninstallPassword ? "Şifreyi Değiştir" : "Şifre Belirle"}
            </button>
          </div>
        </div>

        {showPwdForm && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid #26262a", display: "grid", gap: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Yeni kaldırma şifresi (en az 6 karakter)"
                className="input-dark"
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Şifreyi tekrar girin"
                className="input-dark"
              />
            </div>
            {pwdError && <div style={{ fontSize: 12, color: "#f87171" }}>{pwdError}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => saveUninstallPassword(false)} className="btn-accent">
                Şifreyi Kaydet
              </button>
              <button onClick={() => setShowPwdForm(false)} className="btn-dark">
                İptal
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ToggleSwitch({
  checked,
  label,
  onChange
}: {
  checked: boolean;
  label?: string;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        background: "transparent",
        border: "none",
        cursor: "pointer",
        padding: 0,
        flexShrink: 0
      }}
    >
      <span
        style={{
          width: 40,
          height: 22,
          borderRadius: 999,
          background: checked ? "#22c55e" : "#3f3f46",
          position: "relative",
          transition: "background 0.15s ease",
          display: "inline-block"
        }}
      >
        <span
          style={{
            width: 16,
            height: 16,
            borderRadius: "50%",
            background: "#ffffff",
            position: "absolute",
            top: 3,
            left: checked ? 21 : 3,
            transition: "left 0.15s ease"
          }}
        />
      </span>
      {label && (
        <span style={{ fontSize: 12, fontWeight: 500, color: "#e4e4e7", maxWidth: 160, textAlign: "left" }}>
          {label}
        </span>
      )}
    </button>
  );
}
