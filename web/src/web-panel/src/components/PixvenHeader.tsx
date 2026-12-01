"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertEvent, AuthUser, DeviceSummary, Organization } from "../types/api";
import { NavView } from "./Sidebar";
import { AppLang, trLabel } from "../lib/i18n";

const APP_LAUNCHER_ITEMS: { id: NavView; label: string; icon: string }[] = [
  { id: "dashboard", label: "Kontrol Paneli", icon: "⊞" },
  { id: "performance", label: "Performans", icon: "〰" },
  { id: "employee-activity", label: "Personel Aktiviteleri", icon: "📊" },
  { id: "agents", label: "Ajanlar", icon: "🖥" },
  { id: "alarms", label: "Alarmlar", icon: "🔔" },
  { id: "tickets", label: "Destek Talepleri", icon: "🎫" },
  { id: "security", label: "Güvenlik", icon: "🛡" },
  { id: "network-devices", label: "Ağ Cihazları", icon: "🌐" },
  { id: "packages", label: "Yazılım Dağıtımı", icon: "📦" },
  { id: "notifications", label: "Bildirimler", icon: "🔔" },
  { id: "desk", label: "Desk Cihazlar", icon: "📡" },
  { id: "inventory", label: "Envanter", icon: "🗃" },
  { id: "licenses", label: "Yazılım Lisansları", icon: "📄" },
  { id: "warranties", label: "Donanım Garantileri", icon: "🛡" },
  { id: "vault", label: "Cihaz Kimlik Bilgileri", icon: "🔑" },
  { id: "users", label: "Kullanıcılar", icon: "👥" },
  { id: "departments", label: "Departmanlar", icon: "🏛" },
  { id: "role-management", label: "Rol Yönetimi", icon: "🔐" },
  { id: "reports", label: "Raporlar", icon: "📊" },
  { id: "my-license", label: "Lisansım", icon: "🔑" },
  { id: "purchase", label: "Satın Al", icon: "🛒" },
  { id: "trash", label: "Çöp Kutusu", icon: "🗑" },
  { id: "audit-logs", label: "Sistem & Loglar", icon: "🗄" },
  { id: "updates", label: "Güncelleme Uyumluluğu", icon: "↻" },
  { id: "help-center", label: "Yardım Merkezi", icon: "❓" },
  { id: "release-notes", label: "Sürüm Notları", icon: "📢" },
  { id: "tools", label: "Araçlar", icon: "🔧" }
];

function formatAgo(iso: string): string {
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.round(hr / 24)}d ago`;
}

export function PixvenHeader({
  user,
  isSuperAdmin,
  orgs,
  companyFilter,
  onChangeCompanyFilter,
  searchText,
  onChangeSearchText,
  devices,
  alerts,
  lang,
  onChangeLang,
  onSelectView,
  onSelectDevice,
  onOpenDownload,
  onOpenFeedback,
  onOpenProfile,
  onReload,
  onLogout
}: {
  user: AuthUser;
  isSuperAdmin: boolean;
  orgs: Organization[];
  companyFilter: string;
  onChangeCompanyFilter: (val: string) => void;
  searchText: string;
  onChangeSearchText: (val: string) => void;
  devices: DeviceSummary[];
  alerts: AlertEvent[];
  lang: AppLang;
  onChangeLang: (l: AppLang) => void;
  onSelectView: (v: NavView) => void;
  onSelectDevice: (d: DeviceSummary) => void;
  onOpenDownload: () => void;
  onOpenFeedback: () => void;
  onOpenProfile: () => void;
  onReload: () => void;
  onLogout: () => void;
}) {
  const [openMenu, setOpenMenu] = useState<null | "apps" | "lang" | "profile">(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [resolvedAlertIds, setResolvedAlertIds] = useState<string[]>([]);
  const [lightTheme, setLightTheme] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const headerRef = useRef<HTMLElement>(null);

  // Ctrl+K / Cmd+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === "Escape") {
        setOpenMenu(null);
        setDrawerOpen(false);
        setSearchFocused(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Outside click closes popovers
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setSearchFocused(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const toggleTheme = () => {
    setLightTheme((prev) => {
      const next = !prev;
      if (typeof document !== "undefined") {
        document.documentElement.style.filter = next ? "invert(0.92) hue-rotate(180deg)" : "";
      }
      return next;
    });
  };

  const activeAlerts = useMemo(
    () => alerts.filter((a) => !resolvedAlertIds.includes(a.id)),
    [alerts, resolvedAlertIds]
  );

  const critCount = activeAlerts.filter((a) => a.severity === "Critical").length;
  const highCount = activeAlerts.filter((a) => a.severity === "High").length;
  const warnCount = activeAlerts.filter((a) => a.severity !== "Critical" && a.severity !== "High").length;

  const q = searchText.trim().toLowerCase();
  const matchedDevices = useMemo(() => {
    if (!q) return [];
    return devices
      .filter(
        (d) =>
          d.hostname.toLowerCase().includes(q) ||
          (d.activeUser || "").toLowerCase().includes(q) ||
          (d.osName || "").toLowerCase().includes(q) ||
          (d.remoteId || "").toLowerCase().includes(q)
      )
      .slice(0, 6);
  }, [devices, q]);

  const matchedPages = useMemo(() => {
    if (!q) return [];
    return APP_LAUNCHER_ITEMS.filter(
      (p) => p.label.toLowerCase().includes(q) || trLabel(p.label, lang).toLowerCase().includes(q)
    ).slice(0, 5);
  }, [q, lang]);

  const initial = (user.fullName || user.email || "U").trim().charAt(0).toUpperCase();
  const displayName = user.fullName || user.email;

  return (
    <>
      <header
        ref={headerRef}
        style={{
          height: 49,
          background: "#292827",
          borderBottom: "1px solid #484644",
          padding: "0 16px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          position: "sticky",
          top: 0,
          zIndex: 25,
          gap: 12,
          fontSize: 14
        }}
      >
        {/* Left Group: Global Search + Optional SuperAdmin Company Filter */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0 }}>
          <div style={{ position: "relative", flex: 1, maxWidth: 448 }}>
            <span
              style={{
                position: "absolute",
                left: 10,
                top: "50%",
                transform: "translateY(-50%)",
                color: "#a19f9d",
                fontSize: 13,
                pointerEvents: "none"
              }}
            >
              🔍
            </span>
            <input
              ref={searchInputRef}
              type="search"
              role="searchbox"
              name="global-search"
              autoComplete="off"
              aria-keyshortcuts="Control+K"
              value={searchText}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => {
                onChangeSearchText(e.target.value);
                setSearchFocused(true);
              }}
              placeholder={lang === "en" ? "Search..." : "Ara..."}
              style={{
                width: "100%",
                height: 34,
                paddingLeft: 34,
                paddingRight: 64,
                background: "#1b1a19",
                border: searchFocused ? "1px solid #3b82f6" : "1px solid #484644",
                borderRadius: 4,
                color: "#ffffff",
                fontSize: 13,
                outline: "none"
              }}
            />
            <kbd
              style={{
                position: "absolute",
                right: 8,
                top: "50%",
                transform: "translateY(-50%)",
                padding: "2px 6px",
                fontSize: 10,
                fontWeight: 500,
                color: "#a19f9d",
                background: "#292827",
                border: "1px solid #484644",
                borderRadius: 4,
                pointerEvents: "none"
              }}
            >
              Ctrl+K
            </kbd>

            {/* Inline Live Search Dropdown */}
            {searchFocused && q.length > 0 && (
              <div
                style={{
                  position: "absolute",
                  top: 38,
                  left: 0,
                  right: 0,
                  background: "#292827",
                  border: "1px solid #484644",
                  borderRadius: 8,
                  boxShadow: "0 6.4px 14.4px rgba(0,0,0,0.35), 0 1.2px 3.6px rgba(0,0,0,0.25)",
                  zIndex: 60,
                  overflow: "hidden",
                  maxHeight: 380,
                  overflowY: "auto"
                }}
              >
                {matchedDevices.length === 0 && matchedPages.length === 0 ? (
                  <div style={{ padding: 14, fontSize: 12, color: "#a19f9d", textAlign: "center" }}>
                    Sonuç bulunamadı
                  </div>
                ) : (
                  <>
                    {matchedDevices.length > 0 && (
                      <div>
                        <div style={{ padding: "8px 12px 4px", fontSize: 11, fontWeight: 600, color: "#a19f9d", textTransform: "uppercase" }}>
                          Cihazlar
                        </div>
                        {matchedDevices.map((d) => (
                          <button
                            key={d.deviceId}
                            onClick={() => {
                              onSelectDevice(d);
                              setSearchFocused(false);
                            }}
                            style={searchRowBtn}
                          >
                            <span style={{ fontSize: 15 }}>🖥</span>
                            <div style={{ textAlign: "left", minWidth: 0 }}>
                              <div style={{ fontSize: 13, fontWeight: 600, color: "#60a5fa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {d.hostname}
                              </div>
                              <div style={{ fontSize: 11, color: "#a19f9d", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {d.osName} {d.activeUser && d.activeUser !== "-" ? `· ${d.activeUser}` : ""}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                    {matchedPages.length > 0 && (
                      <div style={{ borderTop: matchedDevices.length > 0 ? "1px solid #484644" : "none" }}>
                        <div style={{ padding: "8px 12px 4px", fontSize: 11, fontWeight: 600, color: "#a19f9d", textTransform: "uppercase" }}>
                          Sayfalar
                        </div>
                        {matchedPages.map((p) => (
                          <button
                            key={p.id}
                            onClick={() => {
                              onSelectView(p.id);
                              setSearchFocused(false);
                              onChangeSearchText("");
                            }}
                            style={searchRowBtn}
                          >
                            <span style={{ fontSize: 14 }}>{p.icon}</span>
                            <span style={{ fontSize: 13, color: "#f3f2f1" }}>{trLabel(p.label, lang)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {isSuperAdmin && orgs.length > 0 && (
            <select
              value={companyFilter}
              onChange={(e) => onChangeCompanyFilter(e.target.value)}
              style={{
                height: 32,
                background: "#1b1a19",
                border: "1px solid #484644",
                borderRadius: 4,
                color: "#d2d0ce",
                fontSize: 12,
                padding: "0 8px",
                outline: "none",
                maxWidth: 190
              }}
            >
              <option value="">🏢 {trLabel("Tüm Firmalar", lang)} ({orgs.length})</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.customerToken}>{o.name}</option>
              ))}
            </select>
          )}
        </div>

        {/* Right Group: Exact Pixven Icon Order */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative" }}>
          {/* 1. App Launcher (Uygulamalar) */}
          <button
            onClick={() => setOpenMenu((m) => (m === "apps" ? null : "apps"))}
            title="Uygulamalar"
            aria-haspopup="true"
            style={iconBtn(openMenu === "apps")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="3" width="7" height="7" rx="1" />
              <rect x="14" y="14" width="7" height="7" rx="1" />
              <rect x="3" y="14" width="7" height="7" rx="1" />
            </svg>
          </button>

          {/* 2. Download Agent (Ajan İndir) */}
          <button onClick={onOpenDownload} title={trLabel("Ajan İndir", lang)} style={iconBtn(false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </button>

          {/* 3. Send Feedback (Geri Bildirim Gönder) */}
          <button onClick={onOpenFeedback} title={trLabel("Geri Bildirim Gönder", lang)} style={iconBtn(false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
          </button>

          {/* 4. Language Selector (Globe + TR/EN) */}
          <button
            onClick={() => setOpenMenu((m) => (m === "lang" ? null : "lang"))}
            aria-haspopup="true"
            title="Dil / Language"
            style={{
              ...iconBtn(openMenu === "lang"),
              width: "auto",
              padding: "6px 8px",
              gap: 5,
              fontSize: 12,
              fontWeight: 600
            }}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" />
              <line x1="2" y1="12" x2="22" y2="12" />
              <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
            </svg>
            <span style={{ textTransform: "uppercase" }}>{lang}</span>
          </button>

          {/* 5. Theme Toggle (Sun / Moon) */}
          <button
            onClick={toggleTheme}
            title={lightTheme ? "Koyu tema" : "Açık tema"}
            style={{ ...iconBtn(false), color: lightTheme ? "#60a5fa" : "#eab308" }}
          >
            {lightTheme ? (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
              </svg>
            ) : (
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="5" />
                <line x1="12" y1="1" x2="12" y2="3" />
                <line x1="12" y1="21" x2="12" y2="23" />
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                <line x1="1" y1="12" x2="3" y2="12" />
                <line x1="21" y1="12" x2="23" y2="12" />
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
              </svg>
            )}
          </button>

          {/* 6. Notifications Bell with Unread Count Badge */}
          <button
            onClick={() => {
              setOpenMenu(null);
              setDrawerOpen(true);
            }}
            aria-label={`${activeAlerts.length} çözülmemiş alarm`}
            title={`${activeAlerts.length} çözülmemiş alarm`}
            style={{ ...iconBtn(drawerOpen), position: "relative" }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {activeAlerts.length > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: 3,
                  right: 3,
                  minWidth: 16,
                  height: 16,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "#b91c1c",
                  color: "#ffffff",
                  fontSize: 9,
                  fontWeight: 700,
                  borderRadius: 3,
                  padding: "0 3px"
                }}
              >
                {activeAlerts.length}
              </span>
            )}
          </button>

          {/* 7. User Profile Block */}
          <button
            onClick={() => setOpenMenu((m) => (m === "profile" ? null : "profile"))}
            aria-label="Kullanıcı menüsü"
            aria-haspopup="true"
            style={{
              height: 36,
              display: "flex",
              alignItems: "center",
              gap: 8,
              padding: "4px 8px",
              borderRadius: 4,
              border: "none",
              background: openMenu === "profile" ? "#3b3a39" : "transparent",
              cursor: "pointer",
              color: "#e1dfdd"
            }}
          >
            <div
              style={{
                width: 28,
                height: 28,
                borderRadius: "50%",
                background: "#2563eb",
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 12,
                fontWeight: 600,
                flexShrink: 0
              }}
            >
              {initial}
            </div>
            <span
              style={{
                fontSize: 13,
                fontWeight: 500,
                color: "#e1dfdd",
                maxWidth: 130,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap"
              }}
            >
              {displayName}
            </span>
            <span
              style={{
                fontSize: 10,
                color: "#a19f9d",
                transform: openMenu === "profile" ? "rotate(180deg)" : "none",
                transition: "transform 0.15s ease"
              }}
            >
              ▾
            </span>
          </button>

          {/* --- POPOVER A: App Launcher (3-Column Grid) --- */}
          {openMenu === "apps" && (
            <div style={{ ...popoverBox, width: 330, right: 160 }}>
              <div style={{ padding: "10px 14px", borderBottom: "1px solid #484644", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: 13, fontWeight: 600, color: "#f3f2f1" }}>Uygulamalar</span>
                <button onClick={() => setOpenMenu(null)} style={xBtn}>✕</button>
              </div>
              <div style={{ padding: 10, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, maxHeight: 390, overflowY: "auto" }}>
                {APP_LAUNCHER_ITEMS.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      onSelectView(item.id);
                      setOpenMenu(null);
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                      padding: "10px 6px",
                      borderRadius: 6,
                      border: "none",
                      background: "transparent",
                      color: "#e1dfdd",
                      cursor: "pointer"
                    }}
                  >
                    <span style={{ fontSize: 18, color: "#60a5fa" }}>{item.icon}</span>
                    <span style={{ fontSize: 11, textAlign: "center", lineHeight: 1.25 }}>
                      {trLabel(item.label, lang)}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* --- POPOVER D: Language Dropdown --- */}
          {openMenu === "lang" && (
            <div style={{ ...popoverBox, width: 132, right: 110, padding: 4 }}>
              {(
                [
                  ["en", "English"],
                  ["tr", "Türkçe"]
                ] as [AppLang, string][]
              ).map(([code, label]) => {
                const active = lang === code;
                return (
                  <button
                    key={code}
                    onClick={() => {
                      onChangeLang(code);
                      setOpenMenu(null);
                    }}
                    style={{
                      width: "100%",
                      textAlign: "left",
                      padding: "7px 12px",
                      borderRadius: 4,
                      border: "none",
                      fontSize: 13,
                      fontWeight: active ? 600 : 400,
                      background: active ? "rgba(59,130,246,0.16)" : "transparent",
                      color: active ? "#60a5fa" : "#e1dfdd",
                      cursor: "pointer"
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* --- POPOVER F: User Profile Menu --- */}
          {openMenu === "profile" && (
            <div style={{ ...popoverBox, width: 228, right: 0 }}>
              <div style={{ padding: "12px 14px", borderBottom: "1px solid #484644" }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: "#f3f2f1" }}>{user.fullName}</div>
                <div style={{ fontSize: 12, color: "#a19f9d", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 2 }}>
                  {user.email}
                </div>
              </div>
              <div style={{ padding: "4px 0" }}>
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenProfile();
                  }}
                  style={profileMenuItem("#e1dfdd")}
                >
                  <span>👤</span>
                  <span>Profil {user.twoFactorEnabled ? "(2FA ✓)" : ""}</span>
                </button>
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    onSelectView("agent-settings");
                  }}
                  style={profileMenuItem("#e1dfdd")}
                >
                  <span>⚙</span>
                  <span>Ayarlar</span>
                </button>
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    onOpenFeedback();
                  }}
                  style={profileMenuItem("#60a5fa")}
                >
                  <span>💬</span>
                  <span>{trLabel("Geri Bildirim Gönder", lang)}</span>
                </button>
              </div>
              <div style={{ borderTop: "1px solid #484644", padding: "4px 0" }}>
                <button
                  onClick={() => {
                    setOpenMenu(null);
                    onLogout();
                  }}
                  style={profileMenuItem("#f87171")}
                >
                  <span>↪</span>
                  <span>{trLabel("Çıkış Yap", lang)}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </header>

      {/* --- SLIDE-OVER DRAWER E: Notifications / Alarms --- */}
      {drawerOpen && (
        <div
          onClick={() => setDrawerOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            zIndex: 70,
            display: "flex",
            justifyContent: "flex-end"
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            style={{
              width: "100%",
              maxWidth: 420,
              height: "100vh",
              background: "#292827",
              borderLeft: "1px solid #484644",
              display: "flex",
              flexDirection: "column",
              boxShadow: "-8px 0 24px rgba(0,0,0,0.4)"
            }}
          >
            {/* Header */}
            <div style={{ padding: "16px 18px", borderBottom: "1px solid #484644", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 34, height: 34, borderRadius: 8, background: "rgba(185,28,28,0.22)", color: "#f87171", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>
                  🔔
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#f3f2f1" }}>Bildirimler</h2>
                  <div style={{ fontSize: 12, color: "#a19f9d" }}>{activeAlerts.length} çözülmemiş</div>
                </div>
              </div>
              <button onClick={() => setDrawerOpen(false)} style={xBtn} title="Kapat">✕</button>
            </div>

            {/* Severity Summary Pills */}
            <div style={{ padding: "10px 18px", display: "flex", gap: 8, flexWrap: "wrap", borderBottom: "1px solid #3b3a39" }}>
              <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "rgba(239,68,68,0.16)", color: "#f87171" }}>
                ● {critCount} Critical
              </span>
              <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "rgba(249,115,22,0.16)", color: "#fb923c" }}>
                ● {highCount} High
              </span>
              <span style={{ padding: "3px 9px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: "rgba(245,158,11,0.16)", color: "#fbbf24" }}>
                ● {warnCount} Warning
              </span>
            </div>

            {/* Refresh Toolbar */}
            <div style={{ padding: "8px 18px", borderBottom: "1px solid #484644", display: "flex", justifyContent: "flex-end" }}>
              <button
                onClick={onReload}
                style={{ background: "transparent", border: "1px solid #484644", borderRadius: 6, padding: "4px 10px", fontSize: 12, color: "#e1dfdd", cursor: "pointer" }}
              >
                ↻ Yenile
              </button>
            </div>

            {/* Scrollable List */}
            <div style={{ flex: 1, overflowY: "auto", padding: "10px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
              {activeAlerts.length === 0 ? (
                <div style={{ padding: 36, textAlign: "center", color: "#a19f9d", fontSize: 13 }}>
                  Çözülmemiş alarm bulunmuyor.
                </div>
              ) : (
                activeAlerts.map((a) => (
                  <div
                    key={a.id}
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      background: "#1b1a19",
                      border: "1px solid #3b3a39",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      gap: 10
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
                        <span style={{ fontSize: 13, fontWeight: 600, color: "#f3f2f1" }}>{a.hostname}</span>
                        <span style={{ fontSize: 11, color: "#a19f9d" }}>{formatAgo(a.createdAtUtc)}</span>
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 5 }}>
                        <span style={{ fontSize: 10, fontWeight: 600, padding: "1px 6px", borderRadius: 4, background: a.severity === "Critical" ? "#7f1d1d" : "#78350f", color: a.severity === "Critical" ? "#fca5a5" : "#fde68a" }}>
                          {a.severity}
                        </span>
                        <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 4, background: "#323130", color: "#d2d0ce" }}>
                          {a.ruleName}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#c8c6c4", lineHeight: 1.4 }}>{a.message}</div>
                    </div>
                    <button
                      onClick={() => setResolvedAlertIds((prev) => [...prev, a.id])}
                      title="Resolve"
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 6,
                        border: "1px solid #484644",
                        background: "transparent",
                        color: "#4ade80",
                        cursor: "pointer",
                        flexShrink: 0
                      }}
                    >
                      ✓
                    </button>
                  </div>
                ))
              )}
            </div>

            {/* Sticky Footer */}
            <div style={{ padding: "12px 18px", borderTop: "1px solid #484644", textAlign: "center" }}>
              <button
                onClick={() => {
                  setDrawerOpen(false);
                  onSelectView("alarms");
                }}
                style={{ background: "transparent", border: "none", color: "#60a5fa", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                Alarm Paneline Git
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

const iconBtn = (active: boolean): React.CSSProperties => ({
  width: 36,
  height: 36,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  borderRadius: 4,
  border: "none",
  background: active ? "#3b3a39" : "transparent",
  color: "#d2d0ce",
  cursor: "pointer"
});

const popoverBox: React.CSSProperties = {
  position: "absolute",
  top: 44,
  background: "#292827",
  border: "1px solid #484644",
  borderRadius: 8,
  boxShadow: "0 6.4px 14.4px rgba(0,0,0,0.35), 0 1.2px 3.6px rgba(0,0,0,0.25)",
  zIndex: 60,
  overflow: "hidden"
};

const searchRowBtn: React.CSSProperties = {
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "8px 12px",
  border: "none",
  background: "transparent",
  cursor: "pointer"
};

const profileMenuItem = (color: string): React.CSSProperties => ({
  width: "100%",
  display: "flex",
  alignItems: "center",
  gap: 10,
  padding: "8px 14px",
  border: "none",
  background: "transparent",
  color,
  fontSize: 13,
  cursor: "pointer",
  textAlign: "left"
});

const xBtn: React.CSSProperties = {
  background: "transparent",
  border: "none",
  color: "#a19f9d",
  fontSize: 15,
  cursor: "pointer"
};
