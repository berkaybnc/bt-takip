"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { NavView } from "./Sidebar";

interface HelpGuide {
  id: string;
  title: string;
  summary: string;
  contentType: "Hızlı Başlangıç" | "Başlangıç" | "Eğitim" | "Sorun Giderme" | "Desk";
  category: string;
  readMinutes: number;
  views: number;
  updatedAt: string;
  featured?: boolean;
  tags: string[];
  sections: { heading: string; body: string }[];
}

interface ReleaseNoteItem {
  version: string;
  title: string;
  date: string;
  intro: string;
  features: { title: string; badge: "Yeni" | "Geliştirildi" | "Güvenlik"; desc: string; bullets?: string[] }[];
  improvements: string[];
  fixes: string[];
}

interface ToolCatalogItem {
  id: string;
  name: string;
  description: string;
  category: string;
  platform: string;
  version: string;
  fileSize: string;
  downloads: number;
}

const HELP_GUIDES: HelpGuide[] = [
  {
    id: "kontrol-paneli-ve-islemler",
    title: "Kontrol Paneli ve İşlemler Menüsü",
    summary: "Kontrol panelindeki canlı KPI kartları, performans grafikleri ve işlemler menüsünün genel kullanımı.",
    contentType: "Eğitim",
    category: "Kontrol Paneli",
    readMinutes: 6,
    views: 42,
    updatedAt: "30.11.2026",
    featured: true,
    tags: ["dashboard", "işlemler", "izleme"],
    sections: [
      { heading: "Genel Bakış", body: "Kontrol Paneli, organizasyonunuza bağlı tüm cihazların çevrimiçi durumunu, CPU/RAM/Disk ortalamalarını ve aktif alarmları tek ekranda özetler." },
      { heading: "İşlemler Menüsü", body: "Sol menüdeki İşlemler başlığı altından Performans, Personel Aktiviteleri, Ajanlar, Alarmlar, Destek Talepleri, Güvenlik, Ağ Cihazları ve Yazılım Dağıtımı modüllerine erişebilirsiniz." }
    ]
  },
  {
    id: "desk-uzaktan-baglanti",
    title: "BT Takip Desk ile Uzaktan Bağlantı",
    summary: "RustDesk tabanlı gözetimsiz erişim, tek tıkla uzak masaüstü bağlantısı ve oturum kayıtları.",
    contentType: "Desk",
    category: "Desk",
    readMinutes: 5,
    views: 38,
    updatedAt: "30.11.2026",
    featured: true,
    tags: ["desk", "uzak-baglanti", "rustdesk"],
    sections: [
      { heading: "Tek Tıkla Bağlantı", body: "Ajanlar kurulduğunda cihazın RustDesk kimliği otomatik algılanır. Desk Cihazlar sayfasından tek tıkla rustdesk:// bağlantısı başlatabilirsiniz." },
      { heading: "Gözetimsiz Erişim", body: "Organizasyon geneli veya cihaz bazlı gözetimsiz erişim anahtarını açarak kullanıcı onayı beklemeden bağlanabilirsiniz." }
    ]
  },
  {
    id: "ajan-kurulum-rehberi",
    title: "BT Takip Agent Kurulum Rehberi (Windows, macOS ve Linux)",
    summary: "Otomatik firma tanımlı ZIP paketleri ile Windows servisi, macOS LaunchDaemon ve Linux systemd kurulumu.",
    contentType: "Başlangıç",
    category: "Ajan",
    readMinutes: 7,
    views: 64,
    updatedAt: "30.11.2026",
    featured: true,
    tags: ["kurulum", "ajan", "windows", "macos", "linux"],
    sections: [
      { heading: "Paketi İndirme", body: "Ajan Yükleyici sayfasından ilgili işletim sistemi paketini indirdiğinizde agent-config.json dosyası otomatik olarak paket içine gömülür." },
      { heading: "Servis Olarak Kurulum", body: "Windows'ta KURULUM-SERVIS.bat dosyasını Yönetici olarak, macOS'ta KURULUM-MAC.command, Linux'ta KURULUM-LINUX.sh betiğini çalıştırın." }
    ]
  },
  {
    id: "5-dakikalik-hizli-baslangic",
    title: "5 Dakikalık Hızlı Başlangıç",
    summary: "İlk ajanınızı kurun, kontrol panelinde canlı verileri doğrulayın ve ilk alarm kuralınızı oluşturun.",
    contentType: "Hızlı Başlangıç",
    category: "Başlangıç",
    readMinutes: 5,
    views: 51,
    updatedAt: "28.11.2026",
    tags: ["kurulum", "hizli-baslangic"],
    sections: [
      { heading: "1. Ajanı Kurun", body: "Ajan Yükleyici sayfasından kurulum paketini indirip hedef bilgisayarda çalıştırın." },
      { heading: "2. Cihazı Doğrulayın", body: "Ajan Listesi ekranında cihazınızın çevrimiçi olarak göründüğünü kontrol edin." }
    ]
  },
  {
    id: "ajan-listesi-ve-detayi",
    title: "Ajan Listesi ve Ajan Detayı",
    summary: "Donanım envanteri, kurulu yazılımlar, ağ arayüzleri, uzak bağlantı ve firma atama işlemleri.",
    contentType: "Eğitim",
    category: "Ajan",
    readMinutes: 6,
    views: 29,
    updatedAt: "26.11.2026",
    tags: ["ajan", "envanter"],
    sections: [{ heading: "Ajan Detay Sekmeleri", body: "Herhangi bir cihaza tıklayarak donanım, disk, ağ, yazılım ve canlı telemetri geçmişini inceleyebilirsiniz." }]
  },
  {
    id: "personel-aktivitesi-paneli",
    title: "Personel Aktivitesi Paneli",
    summary: "Bugün, Kişiler, Trendler ve Uygulamalar sekmeleriyle verimlilik nabzı ve çalışma saatleri analizi.",
    contentType: "Eğitim",
    category: "Ajan",
    readMinutes: 5,
    views: 24,
    updatedAt: "25.11.2026",
    tags: ["aktivite", "verimlilik"],
    sections: [{ heading: "Uygulama Kuralları", body: "Uygulamalar sekmesinden her yazılımı Verimli, Nötr veya Verimsiz olarak sınıflandırabilirsiniz." }]
  },
  {
    id: "lisans-aktivasyonu-ve-yonetimi",
    title: "Lisans Aktivasyonu ve Yönetimi Rehberi",
    summary: "Koltuk kapasitesi, plan yükseltme, ek paketler ve hacim indirimleri hakkında her şey.",
    contentType: "Başlangıç",
    category: "Lisans",
    readMinutes: 4,
    views: 31,
    updatedAt: "24.11.2026",
    tags: ["lisans", "fatura", "satin-al"],
    sections: [{ heading: "Lisans Kullanımı", body: "Lisansım sayfasında aktif koltuk kullanımınızı, geçerlilik tarihini ve ek paketlerinizi görebilirsiniz." }]
  },
  {
    id: "destek-talepleri",
    title: "Destek Talepleri",
    summary: "Kanban ve liste görünümüyle talep takibi, SLA yönetimi ve talep sahipleri rehberi.",
    contentType: "Eğitim",
    category: "Destek Talepleri",
    readMinutes: 4,
    views: 19,
    updatedAt: "22.11.2026",
    tags: ["ticket", "destek"],
    sections: [{ heading: "Yeni Talep Oluşturma", body: "Destek Talepleri > Yeni Talep ekranından canlı önizleme ile 8 kategoride talep açabilirsiniz." }]
  },
  {
    id: "kullanici-departman-rol",
    title: "Kullanıcı, Departman ve Rol Yönetimi",
    summary: "Davet linkleri, 37 izinli rol matrisi ve departman bazlı kapsam sınırlandırmaları.",
    contentType: "Eğitim",
    category: "Kullanıcı Yönetimi",
    readMinutes: 6,
    views: 27,
    updatedAt: "21.11.2026",
    tags: ["kullanici", "rol", "departman"],
    sections: [{ heading: "Rol Tabanlı Erişim", body: "Rol Yönetimi sayfasında 7 yerleşik sistem rolünü inceleyebilir veya kendi özel rollerinizi tanımlayabilirsiniz." }]
  },
  {
    id: "ag-cihazlari-snmp",
    title: "Ağ Cihazları ve SNMP İzleme",
    summary: "SNMPv2c/v3 kimlik bilgileri, 28 hazır cihaz profili ve ağ engelleme kuralları.",
    contentType: "Eğitim",
    category: "Envanter",
    readMinutes: 5,
    views: 17,
    updatedAt: "20.11.2026",
    tags: ["snmp", "ag", "engelleme"],
    sections: [{ heading: "SNMP Profilleri", body: "Switch, router, firewall ve yazıcılar için hazır SNMP profilleriyle hızlı keşif yapabilirsiniz." }]
  },
  {
    id: "alarm-kurallari",
    title: "Alarm Kuralları",
    summary: "22 farklı alarm tipi, hazır şablonlar ve bildirim kanallarıyla proaktif izleme.",
    contentType: "Eğitim",
    category: "Alarm",
    readMinutes: 4,
    views: 23,
    updatedAt: "19.11.2026",
    tags: ["alarm", "bildirim"],
    sections: [{ heading: "Kural Oluşturma", body: "CPU, RAM, disk doluluğu, çevrimdışı kalma veya antivirüs devre dışı kalma durumlarında anlık alarm tanımlayın." }]
  },
  {
    id: "guvenlik-paneli-uyumluluk",
    title: "Güvenlik Paneli ve Uyumluluk Analizcisi",
    summary: "Fidye yazılımı uyarıları, CVSS güvenlik açıkları ve sektörel CVSS tercih ayarları.",
    contentType: "Eğitim",
    category: "Güvenlik",
    readMinutes: 6,
    views: 26,
    updatedAt: "18.11.2026",
    tags: ["guvenlik", "cvss", "uyumluluk"],
    sections: [{ heading: "CVSS Tercihleri", body: "CVSS Tercihlerim sayfasından kurumunuzun gizlilik, bütünlük ve erişilebilirlik eşiklerini özelleştirebilirsiniz." }]
  },
  {
    id: "yazilim-dagitimi",
    title: "Yazılım Dağıtımı",
    summary: "Paket tarayıcısı, bakım pencereleri, akıllı gruplar ve kurulum profilleri.",
    contentType: "Eğitim",
    category: "Yazılım Dağıtımı",
    readMinutes: 5,
    views: 21,
    updatedAt: "17.11.2026",
    tags: ["paket", "dagitim"],
    sections: [{ heading: "Sessiz Kurulum", body: "EXE/MSI paketlerini sessiz parametrelerle hedef cihazlara veya akıllı gruplara dağıtabilirsiniz." }]
  },
  {
    id: "envanter-ve-varlik-takibi",
    title: "Envanter ve Varlık Takibi",
    summary: "Manuel varlıklar, 50×25mm QR etiket yazdırma, yazılım lisansları, garantiler ve şifreli kasa.",
    contentType: "Eğitim",
    category: "Envanter",
    readMinutes: 5,
    views: 25,
    updatedAt: "16.11.2026",
    tags: ["envanter", "etiket", "garanti"],
    sections: [{ heading: "AES-256-GCM Kasa", body: "Cihaz Kimlik Bilgileri modülü tüm parolaları sunucu tarafında AES-256-GCM ile şifreleyerek saklar." }]
  },
  {
    id: "windows-update-yonetimi",
    title: "Windows Update Uyumluluk ve Toplu İşlemler",
    summary: "Güncelleme uyumluluk skorları, eşzamanlılık ayarı ve toplu kurulum/yeniden başlatma.",
    contentType: "Eğitim",
    category: "Güncelleme",
    readMinutes: 5,
    views: 18,
    updatedAt: "15.11.2026",
    tags: ["windows-update", "uyumluluk"],
    sections: [{ heading: "Eşzamanlılık Kontrolü", body: "Ağ bant genişliğini korumak için eşzamanlı güncelleme sayısını 1 ile 10 arasında ayarlayabilirsiniz." }]
  },
  {
    id: "api-ve-entegrasyon",
    title: "REST API ve Webhook Entegrasyonu",
    summary: "Bearer token doğrulaması, rapor dışa aktarma uç noktaları ve alarm webhook yapılandırması.",
    contentType: "Eğitim",
    category: "Geliştirici",
    readMinutes: 6,
    views: 15,
    updatedAt: "14.11.2026",
    tags: ["api", "webhook"],
    sections: [{ heading: "Kimlik Doğrulama", body: "Tüm API uç noktaları Authorization: Bearer <token> başlığı ile organizasyon kapsamlı olarak çalışır." }]
  },
  {
    id: "yaygin-sorunlari-giderme",
    title: "Yaygın Sorunları Giderme",
    summary: "Ajan bağlanamama, güvenlik duvarı portları, servis yeniden başlatma ve tanı toplayıcı kullanımı.",
    contentType: "Sorun Giderme",
    category: "Sorun Giderme",
    readMinutes: 6,
    views: 47,
    updatedAt: "30.11.2026",
    tags: ["sorun", "baglanti", "tani"],
    sections: [
      { heading: "Bağlantı Kontrolü", body: "443 numaralı HTTPS portunun envanter.medicom.net.tr adresine açık olduğunu doğrulayın." },
      { heading: "Tanı Toplayıcı", body: "Araçlar sayfasından BT Takip Tanı Toplayıcı betiğini indirip Yönetici olarak çalıştırarak destek ekibine iletin." }
    ]
  }
];

const RELEASE_NOTES: ReleaseNoteItem[] = [
  {
    version: "v1.2.0",
    title: "BT Takip v1.2.0 — Tam Organizasyon, Yönetim, Raporlar ve Yardım Merkezi",
    date: "01 Ara 2026",
    intro: "Organizasyon, Yönetim ve Yardım modülleri tam disk kalıcılığı ve canlı telemetri entegrasyonuyla kullanıma sunuldu.",
    features: [
      { title: "Departmanlar ve 37 İzinli Rol Yönetimi", badge: "Yeni", desc: "7 yerleşik sistem rolü, özel rol matrisi ve departman bazlı kapsam kontrolü eklendi." },
      { title: "Gelişmiş Raporlar ve Lisans Yönetimi", badge: "Yeni", desc: "25 kolonlu canlı envanter raporlayıcı, CSV/PDF çıktı, Lisansım ve Satın Al ekranları eklendi." },
      { title: "Denetim Kayıtları, Oturumlar ve Windows Update", badge: "Güvenlik", desc: "Gerçek zamanlı oturum yönetimi, denetim kayıtları dışa aktarma ve toplu güncelleme kuyruğu eklendi." }
    ],
    improvements: ["Birleşik 5 sekmeli 30 günlük Çöp Kutusu geri yükleme altyapısı eklendi.", "Yardım Merkezi, Sürüm Notları ve Tanı Toplayıcı Araçlar kataloğu devreye alındı."],
    fixes: ["Çevrimdışı cihazlarda envanter alanlarının sıfırlanması sorunu kalıcı olarak giderildi."]
  },
  {
    version: "v1.1.0",
    title: "BT Takip v1.1.0 — Çoklu İşletim Sistemi Ajan Servisleri ve Varlıklar",
    date: "30 Kas 2026",
    intro: "Windows, macOS (Apple Silicon M1–M6+ & Intel) ve Linux (Ubuntu/Debian/Pardus) için arka plan servis ajanları ve Varlıklar modülü yayınlandı.",
    features: [
      { title: "Otomatik Konfigürasyonlu Ajan Paketleri", badge: "Yeni", desc: "İndirilen her ZIP paketi içine firma token'ı ve sunucu adresi otomatik gömülür." },
      { title: "AES-256-GCM Cihaz Kimlik Bilgileri Kasası", badge: "Güvenlik", desc: "SSH, RDP, Web ve Veritabanı parolaları diskte yalnızca şifreli olarak saklanır." },
      { title: "50×25mm ve A4 Envanter Etiket Yazdırma", badge: "Geliştirildi", desc: "Tekli ve toplu QR/barkod varlık etiketi şablonları eklendi." }
    ],
    improvements: ["Ajan Haritası ücretsiz OpenStreetMap koyu tema karolarına geçirildi.", "Personel Aktiviteleri 24 saatlik ısı haritası ve uygulama verimlilik kuralları eklendi."],
    fixes: ["Docker üretim ortamında logo ve favicon 404 sorunu giderildi."]
  },
  {
    version: "v1.0.0",
    title: "BT Takip v1.0.0 — İlk Kurumsal Sürüm",
    date: "15 Kas 2026",
    intro: "Gerçek zamanlı SignalR telemetri, donanım/yazılım envanteri, RustDesk entegrasyonu ve çoklu kiracı (multi-tenant) mimariyle ilk sürüm yayınlandı.",
    features: [
      { title: "Canlı Kontrol Paneli ve Performans İzleme", badge: "Yeni", desc: "CPU, bellek, disk ve ağ metriklerinin anlık ve geçmişe dönük grafiksel takibi." },
      { title: "Çoklu Firma ve Süper Admin İzolasyonu", badge: "Güvenlik", desc: "Her firma kendi token'ı ile tam izole çalışır." }
    ],
    improvements: ["Windows Ürün Anahtarı (OA3/Registry) ve RustDesk ID otomatik algılama eklendi."],
    fixes: ["İlk kurulum servis izinleri iyileştirildi."]
  }
];

export function HelpAndToolsView({
  apiBase,
  mode,
  onNavigate
}: {
  apiBase: string;
  mode: "help-center" | "release-notes" | "tools";
  onNavigate: (view: NavView) => void;
}) {
  const [toast, setToast] = useState("");
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  // --- Help Center state ---
  const [helpQuery, setHelpQuery] = useState("");
  const [helpTypeFilter, setHelpTypeFilter] = useState<string>("all");
  const [helpView, setHelpView] = useState<"home" | "search" | "article">("home");
  const [activeArticleId, setActiveArticleId] = useState<string | null>(null);
  const [helpGridMode, setHelpGridMode] = useState<"grid" | "list">("grid");
  const [helpSort, setHelpSort] = useState<"priority" | "views">("priority");
  const [showSupportFloat, setShowSupportFloat] = useState(true);
  const [feedbackVote, setFeedbackVote] = useState<"yes" | "no" | null>(null);
  const [contactMsg, setContactMsg] = useState("");

  // --- Release Notes state ---
  const [rnSearch, setRnSearch] = useState("");
  const [openVersions, setOpenVersions] = useState<Record<string, boolean>>({ "v1.2.0": true });

  // --- Tools state ---
  const [tools, setTools] = useState<ToolCatalogItem[]>([]);
  const [toolSearch, setToolSearch] = useState("");
  const [toolCategory, setToolCategory] = useState("Tüm Kategoriler");
  const [toolPlatform, setToolPlatform] = useState("Tüm Platformlar");

  const loadTools = async () => {
    const r = await authFetch(`${apiBase}/api/tools`);
    if (r.ok) setTools(await r.json());
  };

  useEffect(() => {
    if (mode === "tools") loadTools();
  }, [mode]);

  const downloadTool = async (tool: ToolCatalogItem) => {
    const r = await authFetch(`${apiBase}/api/tools/${tool.id}/download`);
    if (!r.ok) return;
    const blob = await r.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "BT-Takip-Tani-Toplayici.ps1";
    a.click();
    URL.revokeObjectURL(url);
    await loadTools();
    notify(`"${tool.name}" indirildi.`);
  };

  // =========================================================================
  // 1. YARDIM MERKEZİ
  // =========================================================================
  const filteredGuides = useMemo(() => {
    const q = helpQuery.trim().toLowerCase();
    const list = HELP_GUIDES.filter((g) => {
      if (helpTypeFilter !== "all" && g.contentType !== helpTypeFilter) return false;
      if (q && !g.title.toLowerCase().includes(q) && !g.summary.toLowerCase().includes(q) && !g.tags.some((t) => t.includes(q))) {
        return false;
      }
      return true;
    });
    return helpSort === "views" ? [...list].sort((a, b) => b.views - a.views) : list;
  }, [helpQuery, helpTypeFilter, helpSort]);

  if (mode === "help-center") {
    const activeArticle = HELP_GUIDES.find((g) => g.id === activeArticleId) ?? null;

    if (helpView === "article" && activeArticle) {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {toast && <div style={toastStyle}>{toast}</div>}
          <div style={{ fontSize: 12, color: "#71717a" }}>
            <button onClick={() => setHelpView("home")} style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0 }}>Yardım Merkezi</button>
            {" > "}{activeArticle.category}{" > "}{activeArticle.title}
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                <span style={badgeStyle("#1e3a8a", "#93c5fd")}>{activeArticle.contentType}</span>
                <span style={badgeStyle("#27272a", "#d4d4d8")}>{activeArticle.category}</span>
              </div>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, color: "#fafafa" }}>{activeArticle.title}</h1>
              <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 6 }}>
                {activeArticle.views} görüntülenme · {activeArticle.readMinutes} dk okuma · Güncelleme: {activeArticle.updatedAt}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button onClick={() => { navigator.clipboard?.writeText(window.location.href); notify("Bağlantı kopyalandı."); }} style={ghostBtn}>⤴ Paylaş</button>
              <button onClick={() => window.print()} style={ghostBtn}>🖨 Yazdır</button>
              <button onClick={() => setHelpView("home")} style={secondaryBtn}>← Yardım Merkezine Dön</button>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 240px", gap: 20, alignItems: "start" }}>
            <div className="card" style={{ padding: 24, display: "flex", flexDirection: "column", gap: 20 }}>
              <p style={{ margin: 0, fontSize: 14, color: "#d4d4d8", lineHeight: 1.6 }}>{activeArticle.summary}</p>
              {activeArticle.sections.map((s) => (
                <div key={s.heading}>
                  <h2 style={{ margin: "0 0 8px", fontSize: 17, fontWeight: 600, color: "#fafafa" }}>{s.heading}</h2>
                  <p style={{ margin: 0, fontSize: 14, color: "#d4d4d8", lineHeight: 1.65 }}>{s.body}</p>
                </div>
              ))}

              {/* Etiketler */}
              <div style={{ borderTop: "1px solid #27272a", paddingTop: 14, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: 12, color: "#a1a1aa", marginRight: 4 }}>Etiketler:</span>
                {activeArticle.tags.map((t) => (
                  <button
                    key={t}
                    onClick={() => { setHelpQuery(t); setHelpView("search"); }}
                    style={{ ...ghostBtn, fontSize: 11, padding: "3px 8px" }}
                  >
                    #{t}
                  </button>
                ))}
              </div>

              {/* Feedback */}
              <div style={{ borderTop: "1px solid #27272a", paddingTop: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Bu makale faydalı oldu mu?</div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => { setFeedbackVote("yes"); notify("Geri bildiriminiz için teşekkürler!"); }} style={{ ...ghostBtn, borderColor: feedbackVote === "yes" ? "#22c55e" : "#27272a", color: feedbackVote === "yes" ? "#4ade80" : "#d4d4d8" }}>
                    👍 Faydalı oldu
                  </button>
                  <button onClick={() => { setFeedbackVote("no"); notify("Geri bildiriminiz kaydedildi."); }} style={{ ...ghostBtn, borderColor: feedbackVote === "no" ? "#ef4444" : "#27272a", color: feedbackVote === "no" ? "#f87171" : "#d4d4d8" }}>
                    👎 Faydalı olmadı
                  </button>
                </div>
              </div>

              {/* Inline Contact Form */}
              <div style={{ borderTop: "1px solid #27272a", paddingTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Yardıma mı ihtiyacınız var?</div>
                <textarea
                  value={contactMsg}
                  onChange={(e) => setContactMsg(e.target.value.slice(0, 2000))}
                  placeholder="Sorunuzu detaylıca yazın (en fazla 2000 karakter)..."
                  rows={3}
                  style={{ ...inputStyle, resize: "vertical" }}
                />
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <span style={{ fontSize: 11, color: "#71717a" }}>{contactMsg.length} / 2000</span>
                  <div style={{ display: "flex", gap: 8 }}>
                    <button onClick={() => onNavigate("tickets-create")} style={secondaryBtn}>Destek Talebi Aç</button>
                    <button
                      disabled={!contactMsg.trim()}
                      onClick={() => { setContactMsg(""); notify("Mesajınız destek ekibine iletildi."); }}
                      style={{ ...primaryBtn, opacity: contactMsg.trim() ? 1 : 0.5 }}
                    >
                      Bize ulaşın
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Sticky TOC */}
            <div className="card" style={{ padding: 16, position: "sticky", top: 16 }}>
              <h4 style={{ margin: "0 0 10px", fontSize: 13, fontWeight: 600, color: "#fafafa" }}>Bu sayfada</h4>
              <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                {activeArticle.sections.map((s) => (
                  <li key={s.heading} style={{ fontSize: 12, color: "#a1a1aa" }}>• {s.heading}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      );
    }

    if (helpView === "search") {
      return (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {toast && <div style={toastStyle}>{toast}</div>}
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button onClick={() => setHelpView("home")} style={ghostBtn}>← Geri</button>
            <input
              value={helpQuery}
              onChange={(e) => setHelpQuery(e.target.value)}
              placeholder="Makale, rehber, SSS ara..."
              style={{ ...inputStyle, flex: 1 }}
            />
            <select value={helpSort} onChange={(e) => setHelpSort(e.target.value as "priority" | "views")} style={{ ...inputStyle, width: 150 }}>
              <option value="priority">Öncelik</option>
              <option value="views">En Çok Okunan</option>
            </select>
            <button onClick={() => setHelpGridMode((m) => (m === "grid" ? "list" : "grid"))} style={ghostBtn}>
              {helpGridMode === "grid" ? "☰ Liste" : "⊞ Izgara"}
            </button>
          </div>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>{filteredGuides.length} sonuç</div>
          <div style={{ display: "grid", gridTemplateColumns: helpGridMode === "grid" ? "repeat(auto-fill, minmax(280px, 1fr))" : "1fr", gap: 12 }}>
            {filteredGuides.map((g) => (
              <div
                key={g.id}
                onClick={() => { setActiveArticleId(g.id); setHelpView("article"); }}
                className="card"
                style={{ padding: 16, cursor: "pointer" }}
              >
                <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                  <span style={badgeStyle("#1e3a8a", "#93c5fd")}>{g.contentType}</span>
                  <span style={badgeStyle("#27272a", "#d4d4d8")}>{g.category}</span>
                </div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>{g.title}</div>
                <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 10 }}>{g.summary}</div>
                <div style={{ fontSize: 11, color: "#71717a" }}>{g.readMinutes} dk okuma · {g.views} okunma</div>
              </div>
            ))}
          </div>
        </div>
      );
    }

    const typeCounts: { label: HelpGuide["contentType"]; count: number }[] = [
      { label: "Hızlı Başlangıç", count: HELP_GUIDES.filter((g) => g.contentType === "Hızlı Başlangıç").length },
      { label: "Başlangıç", count: HELP_GUIDES.filter((g) => g.contentType === "Başlangıç").length },
      { label: "Eğitim", count: HELP_GUIDES.filter((g) => g.contentType === "Eğitim").length },
      { label: "Sorun Giderme", count: HELP_GUIDES.filter((g) => g.contentType === "Sorun Giderme").length },
      { label: "Desk", count: HELP_GUIDES.filter((g) => g.contentType === "Desk").length }
    ];
    const featured = HELP_GUIDES.filter((g) => g.featured);

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        {/* Hero */}
        <div className="card" style={{ padding: "28px 24px", textAlign: "center", background: "linear-gradient(180deg, rgba(59,130,246,0.08) 0%, rgba(24,24,27,1) 100%)" }}>
          <h1 style={{ margin: "0 0 6px", fontSize: 26, fontWeight: 700, color: "#fafafa" }}>BT Takip ile ilgili her şey tek yerde</h1>
          <div style={{ fontSize: 13, color: "#a1a1aa", marginBottom: 18 }}>Kurulum, lisanslama ve sorun giderme rehberleri</div>
          <div style={{ maxWidth: 520, margin: "0 auto", display: "flex", gap: 8 }}>
            <input
              value={helpQuery}
              onChange={(e) => setHelpQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") setHelpView("search"); }}
              placeholder="Makale, rehber, SSS ara..."
              style={inputStyle}
            />
            <button onClick={() => setHelpView("search")} style={primaryBtn}>Ara</button>
          </div>
          <div style={{ marginTop: 12, display: "flex", justifyContent: "center", gap: 6, flexWrap: "wrap", alignItems: "center", fontSize: 12, color: "#71717a" }}>
            <span>Sık aranan:</span>
            {["kurulum", "lisans", "sorun", "api"].map((chip) => (
              <button
                key={chip}
                onClick={() => { setHelpQuery(chip); setHelpView("search"); }}
                style={{ ...ghostBtn, fontSize: 11, padding: "3px 9px", borderRadius: 999 }}
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        {/* Content Type Filter Pills */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            onClick={() => setHelpTypeFilter("all")}
            style={{
              ...ghostBtn,
              borderColor: helpTypeFilter === "all" ? "#3b82f6" : "#27272a",
              color: helpTypeFilter === "all" ? "#60a5fa" : "#d4d4d8"
            }}
          >
            Tümü ({HELP_GUIDES.length})
          </button>
          {typeCounts.map((tc) => (
            <button
              key={tc.label}
              onClick={() => { setHelpTypeFilter(tc.label); setHelpView("search"); }}
              style={ghostBtn}
            >
              {tc.label} ({tc.count})
            </button>
          ))}
        </div>

        {/* Onboarding Stepper (Kolay kurulum) */}
        <div className="card" style={{ padding: 18 }}>
          <h2 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 600 }}>Kolay kurulum</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 }}>
            {[
              { n: "01", t: "Ajanı kur", d: "Windows, macOS veya Linux makinelerine kurulum dosyasını dağıtın ve ajanın kuruluşunuza bağlandığını doğrulayın." },
              { n: "02", t: "Lisans ata", d: "Koltukları kuruluşlara dağıtın; süre ve koltuk aşımının nasıl işlediğini öğrenin." },
              { n: "03", t: "İzlemeye başla", d: "Kontrol panelini okuyun, alarm kurallarınızı kurun ve envanteri doğrulayın." }
            ].map((s) => (
              <div key={s.n} style={{ padding: 14, borderRadius: 8, background: "#141416", border: "1px solid #27272a" }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#3b82f6", marginBottom: 4 }}>{s.n}</div>
                <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 4 }}>{s.t}</div>
                <div style={{ fontSize: 12, color: "#a1a1aa", lineHeight: 1.45 }}>{s.d}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Featured Guides */}
        <div>
          <h2 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 600 }}>Öne çıkan rehberler</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12 }}>
            {featured.map((g) => (
              <div
                key={g.id}
                onClick={() => { setActiveArticleId(g.id); setHelpView("article"); }}
                className="card"
                style={{ padding: 16, cursor: "pointer", display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 10 }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                    <span style={badgeStyle("#1e3a8a", "#93c5fd")}>{g.category}</span>
                    <span style={{ fontSize: 11, color: "#71717a" }}>{g.readMinutes} dk okuma</span>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>{g.title}</div>
                  <div style={{ fontSize: 12, color: "#a1a1aa", lineHeight: 1.45 }}>{g.summary}</div>
                </div>
                <div style={{ fontSize: 11, color: "#71717a" }}>{g.views} okunma</div>
              </div>
            ))}
          </div>
        </div>

        {/* All Guides (first 10 + Daha fazla göster) */}
        <div className="card" style={{ padding: 18 }}>
          <h2 style={{ margin: "0 0 14px", fontSize: 16, fontWeight: 600 }}>Tüm rehberler</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {HELP_GUIDES.slice(0, 10).map((g, idx) => (
              <div
                key={g.id}
                onClick={() => { setActiveArticleId(g.id); setHelpView("article"); }}
                style={{ display: "flex", gap: 14, padding: "10px 12px", borderRadius: 8, border: "1px solid #27272a", cursor: "pointer", alignItems: "flex-start" }}
              >
                <span style={{ fontSize: 13, fontWeight: 700, color: "#52525b", minWidth: 22 }}>{String(idx + 1).padStart(2, "0")}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa" }}>{g.title}</div>
                  <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>{g.summary}</div>
                  <div style={{ fontSize: 11, color: "#71717a", marginTop: 4 }}>{g.category} · {g.readMinutes} dk okuma · {g.views} okunma</div>
                </div>
              </div>
            ))}
          </div>
          {HELP_GUIDES.length > 10 && (
            <div style={{ marginTop: 14, textAlign: "center" }}>
              <button onClick={() => setHelpView("search")} style={secondaryBtn}>
                Daha fazla göster ({HELP_GUIDES.length - 10})
              </button>
            </div>
          )}
        </div>

        {/* Floating Support Widget */}
        {showSupportFloat && (
          <div
            style={{
              position: "fixed",
              bottom: 20,
              right: 20,
              width: 300,
              background: "#18181b",
              border: "1px solid #3b82f6",
              borderRadius: 12,
              padding: 14,
              boxShadow: "0 12px 30px rgba(0,0,0,0.45)",
              zIndex: 40
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <strong style={{ fontSize: 13, color: "#fafafa" }}>Cevabı bulamadınız mı?</strong>
              <button onClick={() => setShowSupportFloat(false)} style={{ background: "none", border: "none", color: "#a1a1aa", cursor: "pointer" }}>✕</button>
            </div>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 10 }}>
              Rehberlerde bulamadığınız konuyu destek ekibine iletebilirsiniz.
            </div>
            <button onClick={() => onNavigate("tickets-create")} style={{ ...primaryBtn, width: "100%", padding: "7px 12px", fontSize: 12 }}>
              Destek talebi aç
            </button>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. SÜRÜM NOTLARI
  // =========================================================================
  if (mode === "release-notes") {
    const q = rnSearch.trim().toLowerCase();
    const filteredNotes = RELEASE_NOTES.filter(
      (n) => !q || n.version.toLowerCase().includes(q) || n.title.toLowerCase().includes(q) || n.intro.toLowerCase().includes(q)
    );

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Sürüm Notları</h1>
          <span style={badgeStyle("#27272a", "#e4e4e7")}>{RELEASE_NOTES.length}</span>
        </div>

        <input
          value={rnSearch}
          onChange={(e) => setRnSearch(e.target.value)}
          placeholder="Sürüm veya başlık ara..."
          style={{ ...inputStyle, maxWidth: 360 }}
        />

        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {filteredNotes.map((rn) => {
            const expanded = !!openVersions[rn.version];
            return (
              <div key={rn.version} className="card" style={{ overflow: "hidden" }}>
                <button
                  onClick={() => setOpenVersions((prev) => ({ ...prev, [rn.version]: !prev[rn.version] }))}
                  style={{
                    width: "100%",
                    background: "transparent",
                    border: "none",
                    padding: "14px 18px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 12,
                    cursor: "pointer",
                    textAlign: "left"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <span style={badgeStyle("#1e3a8a", "#93c5fd")}>{rn.version}</span>
                    <span style={{ fontSize: 14, fontWeight: 600, color: "#fafafa" }}>{rn.title}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, color: "#a1a1aa", fontSize: 12, whiteSpace: "nowrap" }}>
                    <span>{rn.date}</span>
                    <span>{expanded ? "▲" : "▼"}</span>
                  </div>
                </button>

                {expanded && (
                  <div style={{ padding: "0 18px 18px", borderTop: "1px solid #27272a", paddingTop: 14, display: "flex", flexDirection: "column", gap: 14 }}>
                    <p style={{ margin: 0, fontSize: 13, color: "#d4d4d8", lineHeight: 1.5 }}>{rn.intro}</p>

                    <div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa", marginBottom: 8 }}>Özellikler</div>
                      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                        {rn.features.map((f) => (
                          <div key={f.title} style={{ padding: 10, borderRadius: 8, background: "#141416", border: "1px solid #27272a" }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                              <strong style={{ fontSize: 13, color: "#fafafa" }}>{f.title}</strong>
                              <span style={badgeStyle(
                                f.badge === "Yeni" ? "#14532d" : f.badge === "Güvenlik" ? "#7f1d1d" : "#1e3a8a",
                                f.badge === "Yeni" ? "#86efac" : f.badge === "Güvenlik" ? "#fca5a5" : "#93c5fd"
                              )}>
                                {f.badge}
                              </span>
                            </div>
                            <div style={{ fontSize: 12, color: "#a1a1aa" }}>{f.desc}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {rn.improvements.length > 0 && (
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>İyileştirmeler</div>
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#d4d4d8", display: "flex", flexDirection: "column", gap: 4 }}>
                          {rn.improvements.map((i) => <li key={i}>{i}</li>)}
                        </ul>
                      </div>
                    )}

                    {rn.fixes.length > 0 && (
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>Hata Düzeltmeleri</div>
                        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#d4d4d8", display: "flex", flexDirection: "column", gap: 4 }}>
                          {rn.fixes.map((f) => <li key={f}>{f}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // =========================================================================
  // 3. ARAÇLAR
  // =========================================================================
  const filteredTools = tools.filter((t) => {
    const q = toolSearch.trim().toLowerCase();
    if (q && !t.name.toLowerCase().includes(q) && !t.description.toLowerCase().includes(q)) return false;
    if (toolCategory !== "Tüm Kategoriler" && t.category !== toolCategory) return false;
    if (toolPlatform !== "Tüm Platformlar" && t.platform !== toolPlatform) return false;
    return true;
  });

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {toast && <div style={toastStyle}>{toast}</div>}

      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Araçlar</h1>
        <span style={badgeStyle("#27272a", "#e4e4e7")}>{tools.length}</span>
      </div>

      {/* Filter Toolbar */}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <input value={toolSearch} onChange={(e) => setToolSearch(e.target.value)} placeholder="Araç ara..." style={{ ...inputStyle, maxWidth: 280 }} />
        <select value={toolCategory} onChange={(e) => setToolCategory(e.target.value)} style={{ ...inputStyle, width: 190 }}>
          {["Tüm Kategoriler", "Utility", "Security", "Network", "Monitoring", "Deployment", "Diagnostic", "Other"].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <select value={toolPlatform} onChange={(e) => setToolPlatform(e.target.value)} style={{ ...inputStyle, width: 190 }}>
          {["Tüm Platformlar", "Windows", "Linux", "MacOS", "Cross-Platform"].map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      {/* Tool Cards Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))", gap: 16 }}>
        {filteredTools.map((tool) => (
          <div key={tool.id} className="card" style={{ padding: 20, display: "flex", flexDirection: "column", justifyContent: "space-between", gap: 16 }}>
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#fafafa" }}>{tool.name}</h3>
                <div style={{ display: "flex", gap: 6 }}>
                  <span style={badgeStyle("#1e3a8a", "#93c5fd")}>{tool.category}</span>
                  <span style={badgeStyle("#27272a", "#d4d4d8")}>{tool.platform}</span>
                </div>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: "#a1a1aa", lineHeight: 1.55 }}>{tool.description}</p>
            </div>

            <div style={{ borderTop: "1px solid #27272a", paddingTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div style={{ fontSize: 12, color: "#71717a", display: "flex", gap: 12 }}>
                <span>{tool.version}</span>
                <span>{tool.fileSize}</span>
                <span>⬇ {tool.downloads}</span>
              </div>
              <button onClick={() => downloadTool(tool)} style={primaryBtn}>⬇ İndir</button>
            </div>
          </div>
        ))}
        {filteredTools.length === 0 && (
          <div className="card" style={{ padding: 36, textAlign: "center", color: "#a1a1aa" }}>Araç bulunamadı.</div>
        )}
      </div>
    </div>
  );
}

const primaryBtn: React.CSSProperties = { background: "#3b82f6", color: "#fff", border: "none", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 600, cursor: "pointer" };
const secondaryBtn: React.CSSProperties = { background: "#27272a", color: "#e4e4e7", border: "1px solid #3f3f46", borderRadius: 8, padding: "8px 14px", fontSize: 13, fontWeight: 500, cursor: "pointer" };
const ghostBtn: React.CSSProperties = { background: "transparent", color: "#d4d4d8", border: "1px solid #27272a", borderRadius: 6, padding: "5px 10px", fontSize: 12, cursor: "pointer" };
const inputStyle: React.CSSProperties = { width: "100%", background: "#18181b", border: "1px solid #27272a", borderRadius: 8, padding: "8px 11px", color: "#fafafa", fontSize: 13, outline: "none" };
const badgeStyle = (bg: string, color: string): React.CSSProperties => ({ display: "inline-block", padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 600, background: bg, color });
const toastStyle: React.CSSProperties = { position: "fixed", bottom: 20, right: 20, background: "#18181b", border: "1px solid #3b82f6", color: "#fafafa", padding: "10px 16px", borderRadius: 8, fontSize: 13, zIndex: 80, boxShadow: "0 10px 25px rgba(0,0,0,0.4)" };
