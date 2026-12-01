"use client";

export type AppLang = "tr" | "en";

const STORAGE_KEY = "bt_takip_lang";

export function getStoredLang(): AppLang {
  if (typeof window === "undefined") return "tr";
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === "en" ? "en" : "tr";
}

export function setStoredLang(lang: AppLang) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, lang);
  }
}

const EN_MAP: Record<string, string> = {
  "İşlemler": "Operations",
  "Kontrol Paneli": "Dashboard",
  "Performans": "Performance",
  "Personel Aktiviteleri": "Employee Activity",
  "Ajanlar": "Agents",
  "Ajan Listesi": "Agent List",
  "Ajan Yükleyici": "Agent Installer",
  "Ajan Haritası": "Agent Map",
  "Ajan Ayarları": "Agent Settings",
  "Alarmlar": "Alarms",
  "Alarm Paneli": "Alarm Dashboard",
  "Yeni Alarm": "New Alarm",
  "Alarm Listesi": "Alarm List",
  "Alarm Kuralları": "Alarm Rules",
  "Destek Talepleri": "Support Tickets",
  "Talep Listesi": "Ticket List",
  "Yeni Talep": "New Ticket",
  "Talep Geçmişi": "Ticket History",
  "Talep Sahipleri": "Ticket Contacts",
  "Güvenlik": "Security",
  "Güvenlik Paneli": "Security Dashboard",
  "Fidye Yazılım Uyarıları": "Ransomware Alerts",
  "Uyumluluk": "Compliance",
  "CVSS Güvenlik Açıkları": "CVSS Vulnerabilities",
  "CVSS Tercihlerim": "CVSS Preferences",
  "Ağ Cihazları": "Network Devices",
  "Cihaz Listesi": "Device List",
  "SNMP Kimlik Bilgileri": "SNMP Credentials",
  "SNMP Profilleri": "SNMP Profiles",
  "Ağ Engelleme": "Network Blocking",
  "Yazılım Dağıtımı": "Software Deployment",
  "Katalog": "Catalog",
  "Dağıtımlar": "Deployments",
  "Bakım Pencereleri": "Maintenance Windows",
  "Akıllı Gruplar": "Smart Groups",
  "Kurulum Profilleri": "Install Profiles",
  "Dağıtım Raporu": "Deployment Report",
  "Bildirimler": "Notifications",
  "Desk Cihazlar": "Desk Devices",
  "Kayıtlarım": "My Recordings",
  "Varlıklar": "Assets",
  "Envanter": "Inventory",
  "Yazılım Lisansları": "Software Licenses",
  "Donanım Garantileri": "Hardware Warranties",
  "Cihaz Kimlik Bilgileri": "Device Credentials",
  "Organizasyon": "Organization",
  "Firmalar": "Organizations",
  "Kullanıcılar": "Users",
  "Departmanlar": "Departments",
  "Rol Yönetimi": "Role Management",
  "Raporlar": "Reports",
  "Lisansım": "My License",
  "Satın Al": "Purchase",
  "Çöp Kutusu": "Trash",
  "Yönetim": "Administration",
  "Sistem & Loglar": "System & Logs",
  "Denetim Kayıtları": "Audit Logs",
  "Oturumlar": "Sessions",
  "Güncelleme Uyumluluğu": "Update Compliance",
  "Güncelleme İşlemleri": "Update Operations",
  "Yardım": "Help",
  "Yardım Merkezi": "Help Center",
  "Sürüm Notları": "Release Notes",
  "Araçlar": "Tools",
  "Menüde ara...": "Search menu...",
  "Geri Bildirim Gönder": "Send Feedback",
  "Çıkış Yap": "Sign Out",
  "Ajan İndir": "Download Agent",
  "Tüm Firmalar": "All Companies"
};

export function trLabel(label: string, lang: AppLang): string {
  if (lang === "tr") return label;
  return EN_MAP[label] ?? label;
}
