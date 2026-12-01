"use client";

import React, { useState } from "react";
import { AppLang, trLabel } from "../lib/i18n";

export type NavView =
  | "dashboard"
  | "performance"
  | "employee-activity"
  | "agents"
  | "agent-detail"
  | "agent-installer"
  | "agents-map"
  | "agent-settings"
  | "alarms"
  | "alarms-create"
  | "alarms-list"
  | "alarm-rules"
  | "tickets"
  | "tickets-create"
  | "tickets-history"
  | "ticket-contacts"
  | "security"
  | "ransomware"
  | "compliance"
  | "cvss"
  | "cvss-preferences"
  | "network-devices"
  | "network-credentials"
  | "network-profiles"
  | "network-blocking"
  | "packages"
  | "package-deployments"
  | "maintenance-windows"
  | "smart-groups"
  | "package-bundles"
  | "deployment-report"
  | "notifications"
  | "desk"
  | "desk-recordings"
  | "inventory"
  | "licenses"
  | "warranties"
  | "vault"
  | "organizations"
  | "users"
  | "departments"
  | "role-management"
  | "reports"
  | "my-license"
  | "purchase"
  | "trash"
  | "audit-logs"
  | "sessions"
  | "updates"
  | "update-operations"
  | "help-center"
  | "release-notes"
  | "tools";

interface SubItem {
  id: NavView;
  label: string;
}

interface NavNode {
  id?: NavView;
  label: string;
  icon: string;
  children?: SubItem[];
}

const SECTIONS: { title: string; items: NavNode[] }[] = [
  {
    title: "İşlemler",
    items: [
      { id: "dashboard", label: "Kontrol Paneli", icon: "⊞" },
      { id: "performance", label: "Performans", icon: "〰" },
      { id: "employee-activity", label: "Personel Aktiviteleri", icon: "📊" },
      {
        label: "Ajanlar",
        icon: "🖥",
        children: [
          { id: "agents", label: "Ajan Listesi" },
          { id: "agent-installer", label: "Ajan Yükleyici" },
          { id: "agents-map", label: "Ajan Haritası" },
          { id: "agent-settings", label: "Ajan Ayarları" }
        ]
      },
      {
        label: "Alarmlar",
        icon: "🔔",
        children: [
          { id: "alarms", label: "Alarm Paneli" },
          { id: "alarms-create", label: "Yeni Alarm" },
          { id: "alarms-list", label: "Alarm Listesi" },
          { id: "alarm-rules", label: "Alarm Kuralları" }
        ]
      },
      {
        label: "Destek Talepleri",
        icon: "🎫",
        children: [
          { id: "tickets", label: "Talep Listesi" },
          { id: "tickets-create", label: "Yeni Talep" },
          { id: "tickets-history", label: "Talep Geçmişi" },
          { id: "ticket-contacts", label: "Talep Sahipleri" }
        ]
      },
      {
        label: "Güvenlik",
        icon: "🛡",
        children: [
          { id: "security", label: "Güvenlik Paneli" },
          { id: "ransomware", label: "Fidye Yazılım Uyarıları" },
          { id: "compliance", label: "Uyumluluk" },
          { id: "cvss", label: "CVSS Güvenlik Açıkları" },
          { id: "cvss-preferences", label: "CVSS Tercihlerim" }
        ]
      },
      {
        label: "Ağ Cihazları",
        icon: "🌐",
        children: [
          { id: "network-devices", label: "Cihaz Listesi" },
          { id: "network-credentials", label: "SNMP Kimlik Bilgileri" },
          { id: "network-profiles", label: "SNMP Profilleri" },
          { id: "network-blocking", label: "Ağ Engelleme" }
        ]
      },
      {
        label: "Yazılım Dağıtımı",
        icon: "📦",
        children: [
          { id: "packages", label: "Katalog" },
          { id: "package-deployments", label: "Dağıtımlar" },
          { id: "maintenance-windows", label: "Bakım Pencereleri" },
          { id: "smart-groups", label: "Akıllı Gruplar" },
          { id: "package-bundles", label: "Kurulum Profilleri" },
          { id: "deployment-report", label: "Dağıtım Raporu" }
        ]
      },
      { id: "notifications", label: "Bildirimler", icon: "🔔" },
      {
        label: "Desk Cihazlar",
        icon: "📡",
        children: [
          { id: "desk", label: "Desk Cihazlar" },
          { id: "desk-recordings", label: "Kayıtlarım" }
        ]
      }
    ]
  },
  {
    title: "Varlıklar",
    items: [
      { id: "inventory", label: "Envanter", icon: "🗃" },
      { id: "licenses", label: "Yazılım Lisansları", icon: "📄" },
      { id: "warranties", label: "Donanım Garantileri", icon: "🛡" },
      { id: "vault", label: "Cihaz Kimlik Bilgileri", icon: "🔑" }
    ]
  },
  {
    title: "Organizasyon",
    items: [
      { id: "organizations", label: "Firmalar", icon: "🏢" },
      { id: "users", label: "Kullanıcılar", icon: "👥" },
      { id: "departments", label: "Departmanlar", icon: "🏛" },
      { id: "role-management", label: "Rol Yönetimi", icon: "🔐" },
      { id: "reports", label: "Raporlar", icon: "📊" },
      { id: "my-license", label: "Lisansım", icon: "🔑" },
      { id: "purchase", label: "Satın Al", icon: "🛒" },
      { id: "trash", label: "Çöp Kutusu", icon: "🗑" }
    ]
  },
  {
    title: "Yönetim",
    items: [
      {
        label: "Sistem & Loglar",
        icon: "🗄",
        children: [
          { id: "audit-logs", label: "Denetim Kayıtları" },
          { id: "sessions", label: "Oturumlar" }
        ]
      },
      {
        label: "Güncelleme Uyumluluğu",
        icon: "↻",
        children: [
          { id: "updates", label: "Güncelleme Uyumluluğu" },
          { id: "update-operations", label: "Güncelleme İşlemleri" }
        ]
      }
    ]
  },
  {
    title: "Yardım",
    items: [
      { id: "help-center", label: "Yardım Merkezi", icon: "❓" },
      { id: "release-notes", label: "Sürüm Notları", icon: "📢" },
      { id: "tools", label: "Araçlar", icon: "🔧" }
    ]
  }
];

export function Sidebar({
  activeView,
  onSelectView,
  onLogout,
  onOpenFeedback,
  lang = "tr"
}: {
  activeView: NavView;
  onSelectView: (view: NavView) => void;
  onLogout: () => void;
  onOpenFeedback?: () => void;
  lang?: AppLang;
}) {
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const toggleGroup = (label: string) =>
    setExpanded((prev) => ({ ...prev, [label]: !prev[label] }));

  const q = query.trim().toLowerCase();

  return (
    <aside
      style={{
        width: 252,
        minWidth: 252,
        background: "#161618",
        borderRight: "1px solid #26262a",
        display: "flex",
        flexDirection: "column",
        height: "100vh",
        position: "sticky",
        top: 0
      }}
    >
      {/* Brand */}
      <div
        onClick={() => onSelectView("dashboard")}
        style={{
          height: 56,
          padding: "0 16px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          borderBottom: "1px solid #26262a",
          cursor: "pointer"
        }}
      >
        <img
          src="/logo.png"
          alt="BT Takip"
          width={30}
          height={30}
          style={{ borderRadius: 7, objectFit: "cover", display: "block" }}
        />
        <span style={{ fontWeight: 700, fontSize: 17, letterSpacing: -0.3, color: "#fafafa" }}>
          BT Takip
        </span>
      </div>

      {/* Menu Search */}
      <div style={{ padding: "10px 12px 6px" }}>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={trLabel("Menüde ara...", lang)}
          className="input-dark"
          style={{ width: "100%", fontSize: 12, padding: "7px 10px" }}
        />
      </div>

      {/* Scrollable Navigation Tree */}
      <nav style={{ flex: 1, overflowY: "auto", padding: "2px 10px 14px" }}>
        {SECTIONS.map((sec) => {
          const visibleItems = sec.items.filter((item) => {
            if (!q) return true;
            if (trLabel(item.label, lang).toLowerCase().includes(q) || item.label.toLowerCase().includes(q)) return true;
            return item.children?.some((c) => trLabel(c.label, lang).toLowerCase().includes(q) || c.label.toLowerCase().includes(q));
          });
          if (visibleItems.length === 0) return null;

          return (
            <div key={sec.title} style={{ marginTop: 12 }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: "#71717a", padding: "4px 10px", marginBottom: 2 }}>
                {trLabel(sec.title, lang)}
              </div>

              {visibleItems.map((item) => {
                if (item.children) {
                  const isOpen = q ? true : !!expanded[item.label];
                  const hasActiveChild = item.children.some((c) => c.id === activeView);
                  return (
                    <div key={item.label}>
                      <button
                        onClick={() => toggleGroup(item.label)}
                        style={{
                          width: "100%",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          padding: "7px 10px",
                          marginBottom: 2,
                          borderRadius: 7,
                          border: "none",
                          background: hasActiveChild && !isOpen ? "#27272c" : "transparent",
                          color: hasActiveChild ? "#fff" : "#a1a1aa",
                          fontSize: 13,
                          cursor: "pointer"
                        }}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <span style={{ fontSize: 13, width: 18, textAlign: "center" }}>{item.icon}</span>
                          <span>{trLabel(item.label, lang)}</span>
                        </span>
                        <span style={{ fontSize: 11, color: "#71717a" }}>{isOpen ? "⌄" : "›"}</span>
                      </button>

                      {isOpen && (
                        <div style={{ paddingLeft: 26, marginBottom: 4 }}>
                          {item.children
                            .filter((c) => !q || trLabel(c.label, lang).toLowerCase().includes(q) || c.label.toLowerCase().includes(q) || trLabel(item.label, lang).toLowerCase().includes(q))
                            .map((child) => {
                              const isActive = activeView === child.id;
                              return (
                                <button
                                  key={child.id}
                                  onClick={() => onSelectView(child.id)}
                                  style={{
                                    width: "100%",
                                    textAlign: "left",
                                    padding: "6px 10px",
                                    marginBottom: 2,
                                    borderRadius: 6,
                                    border: "none",
                                    background: isActive ? "#27272c" : "transparent",
                                    color: isActive ? "#ffffff" : "#9ca3af",
                                    fontWeight: isActive ? 600 : 400,
                                    fontSize: 12.5,
                                    cursor: "pointer"
                                  }}
                                >
                                  {trLabel(child.label, lang)}
                                </button>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  );
                }

                const isActive = activeView === item.id;
                return (
                  <button
                    key={item.label}
                    onClick={() => item.id && onSelectView(item.id)}
                    style={{
                      width: "100%",
                      display: "flex",
                      alignItems: "center",
                      gap: 9,
                      padding: "7px 10px",
                      marginBottom: 2,
                      borderRadius: 7,
                      border: "none",
                      background: isActive ? "#27272c" : "transparent",
                      color: isActive ? "#ffffff" : "#a1a1aa",
                      fontWeight: isActive ? 600 : 400,
                      fontSize: 13,
                      cursor: "pointer",
                      textAlign: "left"
                    }}
                  >
                    <span style={{ fontSize: 13, width: 18, textAlign: "center" }}>{item.icon}</span>
                    <span>{trLabel(item.label, lang)}</span>
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Bottom Footer */}
      <div style={{ borderTop: "1px solid #26262a", padding: "10px 12px", display: "flex", flexDirection: "column", gap: 4 }}>
        <button
          onClick={() => (onOpenFeedback ? onOpenFeedback() : onSelectView("tickets"))}
          style={{ background: "transparent", border: "none", color: "#3b82f6", fontSize: 12, fontWeight: 500, textAlign: "left", padding: "5px 8px", cursor: "pointer" }}
        >
          💬 {trLabel("Geri Bildirim Gönder", lang)}
        </button>
        <button
          onClick={onLogout}
          style={{ background: "transparent", border: "none", color: "#ef4444", fontSize: 12, fontWeight: 500, textAlign: "left", padding: "5px 8px", cursor: "pointer" }}
        >
          ↪ {trLabel("Çıkış Yap", lang)}
        </button>
      </div>
    </aside>
  );
}
