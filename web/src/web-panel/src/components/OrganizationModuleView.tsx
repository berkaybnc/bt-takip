"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { DeviceSummary, Organization } from "../types/api";
import { NavView } from "./Sidebar";

interface DepartmentItem {
  id: string;
  name: string;
  description: string;
  isActive: boolean;
  createdAtUtc: string;
}

interface RoleItem {
  id: string;
  name: string;
  description: string;
  permissions: string[];
  isDefault: boolean;
  isSystem: boolean;
  departmentScope: "all" | "selected";
  departmentIds: string[];
  createdAtUtc: string;
}

interface TrashItem {
  id: string;
  entityType: string;
  name: string;
  details: string;
  deletedBy: string;
  deleteReason: string;
  deletedAtUtc: string;
}

const PERMISSION_GROUPS: { key: string; title: string; items: { id: string; label: string }[] }[] = [
  {
    key: "system",
    title: "Sistem",
    items: [
      { id: "role_management", label: "Rol Yönetimi" },
      { id: "user_management", label: "Kullanıcı Yönetimi" }
    ]
  },
  {
    key: "operations",
    title: "Operasyonlar",
    items: [
      { id: "dashboard", label: "Ana Sayfa" },
      { id: "alarms", label: "Alarmlar" },
      { id: "tickets", label: "Destek Talepleri" },
      { id: "security_panel", label: "Güvenlik Paneli" },
      { id: "network_blocking", label: "Ağ Engelleme" },
      { id: "employee_activity", label: "Personel Aktivitesi" },
      { id: "package_management", label: "Paket Yönetimi" },
      { id: "compliance_page", label: "Uyumluluk Sayfası" },
      { id: "compliance_trigger", label: "Uyumluluk Taraması Tetikle" },
      { id: "compliance_delete", label: "Uyumluluk Raporu Sil" },
      { id: "compliance_settings", label: "Uyumluluk Ayarları" },
      { id: "compliance_exemption", label: "Uyumluluk Muafiyeti" },
      { id: "windows_update", label: "Windows Update" },
      { id: "windows_update_manage", label: "Windows Update Yönetimi" }
    ]
  },
  {
    key: "assets",
    title: "Varlıklar",
    items: [
      { id: "devices", label: "Cihazlar" },
      { id: "inventory", label: "Envanter" },
      { id: "software_licenses", label: "Yazılım Lisansları" },
      { id: "warranty_tracking", label: "Garanti Takibi" },
      { id: "device_credentials", label: "Cihaz Kimlik Bilgileri" },
      { id: "unattended_access", label: "Gözetimsiz Erişim Yönetimi" },
      { id: "remote_uninstall", label: "Ajanı Uzaktan Kaldır" },
      { id: "geofence_manage", label: "Bölge (Geofence) Yönetimi" }
    ]
  },
  {
    key: "organization",
    title: "Organizasyon",
    items: [
      { id: "work_hours", label: "Mesai Saatleri" },
      { id: "users", label: "Kullanıcılar" },
      { id: "departments", label: "Departmanlar" },
      { id: "reports", label: "Raporlar" },
      { id: "audit_logs", label: "Denetim Kayıtları" },
      { id: "audit_logs_export", label: "Denetim Kayıtlarını Dışa Aktarma" },
      { id: "sessions", label: "Oturumlar" }
    ]
  },
  {
    key: "help",
    title: "Yardım",
    items: [
      { id: "release_notes", label: "Sürüm Notları" },
      { id: "tools", label: "Araçlar" },
      { id: "help_center", label: "Yardım Merkezi" }
    ]
  },
  {
    key: "notifications",
    title: "notifications",
    items: [
      { id: "notif_alarms", label: "Alarm Bildirimleri" },
      { id: "notif_security", label: "Güvenlik Bildirimleri" },
      { id: "notif_updates", label: "Güncelleme Bildirimleri" }
    ]
  }
];

const ALL_PERMISSION_IDS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.id));

export function OrganizationModuleView({
  apiBase,
  mode,
  devices,
  orgs = [],
  isSuperAdmin,
  companyFilter,
  onNavigate,
  onReload
}: {
  apiBase: string;
  mode: "organizations" | "departments" | "role-management" | "trash";
  devices: DeviceSummary[];
  orgs?: Organization[];
  isSuperAdmin: boolean;
  companyFilter: string;
  onNavigate: (view: NavView) => void;
  onReload: () => void;
}) {
  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";
  const [toast, setToast] = useState("");
  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3200);
  };

  // --- Organizations (Firmalar) state ---
  const [orgSearch, setOrgSearch] = useState("");
  const [showOrgModal, setShowOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgPlan, setNewOrgPlan] = useState("Standard");
  const [newOrgSeats, setNewOrgSeats] = useState(25);
  const [newOrgAdminEmail, setNewOrgAdminEmail] = useState("");
  const [newOrgAdminName, setNewOrgAdminName] = useState("");
  const [newOrgAdminPwd, setNewOrgAdminPwd] = useState("");
  const [orgSaving, setOrgSaving] = useState(false);

  const createOrganization = async () => {
    if (!newOrgName.trim()) return;
    setOrgSaving(true);
    try {
      const hasAdmin = Boolean(newOrgAdminEmail.trim() && newOrgAdminPwd.trim());
      const res = hasAdmin
        ? await authFetch(`${apiBase}/api/organizations/with-admin`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              companyName: newOrgName.trim(),
              planTier: newOrgPlan,
              maxDevices: newOrgSeats,
              adminEmail: newOrgAdminEmail.trim(),
              adminFullName: newOrgAdminName.trim(),
              adminPassword: newOrgAdminPwd.trim()
            })
          })
        : await authFetch(`${apiBase}/api/organizations`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: newOrgName.trim(),
              roleType: "Customer",
              planTier: newOrgPlan,
              maxDevices: newOrgSeats
            })
          });
      if (res.ok) {
        setShowOrgModal(false);
        setNewOrgName("");
        setNewOrgAdminEmail("");
        setNewOrgAdminName("");
        setNewOrgAdminPwd("");
        onReload();
        notify("Yeni organizasyon oluşturuldu.");
      }
    } finally {
      setOrgSaving(false);
    }
  };

  // --- Departments state ---
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [deptSearch, setDeptSearch] = useState("");
  const [deptStatus, setDeptStatus] = useState<"all" | "active" | "inactive">("all");
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [editingDept, setEditingDept] = useState<DepartmentItem | null>(null);
  const [deptName, setDeptName] = useState("");
  const [deptDesc, setDeptDesc] = useState("");
  const [deptActive, setDeptActive] = useState(true);

  // --- Roles state ---
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [selectedRoleIds, setSelectedRoleIds] = useState<string[]>([]);
  const [rolePageSize, setRolePageSize] = useState(50);
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [roleIsDefault, setRoleIsDefault] = useState(false);
  const [rolePerms, setRolePerms] = useState<string[]>([]);
  const [roleDeptScope, setRoleDeptScope] = useState<"all" | "selected">("all");
  const [roleDeptIds, setRoleDeptIds] = useState<string[]>([]);

  // --- Trash state ---
  const [trashTab, setTrashTab] = useState<"users" | "licenses" | "warranties" | "inventory" | "recordings">("users");
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [trashSearch, setTrashSearch] = useState("");
  const [trashReason, setTrashReason] = useState("all");
  const [trashRange, setTrashRange] = useState<"" | "1s" | "24s" | "7g" | "30g">("");
  const [trashDate, setTrashDate] = useState("");

  const loadDepartments = async () => {
    const r = await authFetch(`${apiBase}/api/departments${scopeQs}`);
    if (r.ok) setDepartments(await r.json());
  };

  const loadRoles = async () => {
    const r = await authFetch(`${apiBase}/api/roles${scopeQs}`);
    if (r.ok) setRoles(await r.json());
  };

  const loadTrash = async (entity = trashTab) => {
    const sep = scopeQs ? "&" : "?";
    const r = await authFetch(`${apiBase}/api/trash${scopeQs}${sep}entity=${encodeURIComponent(entity)}`);
    if (r.ok) setTrashItems(await r.json());
  };

  useEffect(() => {
    if (mode === "departments" || mode === "role-management") loadDepartments();
    if (mode === "role-management") loadRoles();
    if (mode === "trash") loadTrash(trashTab);
  }, [mode, companyFilter, trashTab]);

  // --- Department handlers ---
  const openCreateDept = () => {
    setEditingDept(null);
    setDeptName("");
    setDeptDesc("");
    setDeptActive(true);
    setShowDeptModal(true);
  };

  const openEditDept = (d: DepartmentItem) => {
    setEditingDept(d);
    setDeptName(d.name);
    setDeptDesc(d.description);
    setDeptActive(d.isActive);
    setShowDeptModal(true);
  };

  const saveDepartment = async () => {
    if (!deptName.trim()) return;
    const url = editingDept
      ? `${apiBase}/api/departments/${editingDept.id}`
      : `${apiBase}/api/departments${scopeQs}`;
    const r = await authFetch(url, {
      method: editingDept ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: deptName.trim(), description: deptDesc.trim(), isActive: deptActive })
    });
    if (r.ok) {
      setShowDeptModal(false);
      await loadDepartments();
      notify(editingDept ? "Departman güncellendi." : "Departman oluşturuldu.");
    }
  };

  const deleteDepartment = async (id: string) => {
    const r = await authFetch(`${apiBase}/api/departments/${id}`, { method: "DELETE" });
    if (r.ok) {
      await loadDepartments();
      notify("Departman silindi.");
    }
  };

  const filteredDepts = useMemo(() => {
    const q = deptSearch.trim().toLowerCase();
    return departments.filter((d) => {
      if (deptStatus === "active" && !d.isActive) return false;
      if (deptStatus === "inactive" && d.isActive) return false;
      if (q && !d.name.toLowerCase().includes(q) && !d.description.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [departments, deptSearch, deptStatus]);

  // --- Role handlers ---
  const openCreateRole = () => {
    setEditingRole(null);
    setRoleName("");
    setRoleDesc("");
    setRoleIsDefault(false);
    setRolePerms([]);
    setRoleDeptScope("all");
    setRoleDeptIds([]);
    setShowRoleModal(true);
  };

  const openEditRole = (role: RoleItem) => {
    if (role.isSystem) return;
    setEditingRole(role);
    setRoleName(role.name);
    setRoleDesc(role.description);
    setRoleIsDefault(role.isDefault);
    setRolePerms([...role.permissions]);
    setRoleDeptScope(role.departmentScope || "all");
    setRoleDeptIds([...(role.departmentIds || [])]);
    setShowRoleModal(true);
  };

  const togglePerm = (id: string) => {
    setRolePerms((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleGroupPerms = (groupIds: string[]) => {
    const allSelected = groupIds.every((id) => rolePerms.includes(id));
    if (allSelected) {
      setRolePerms((prev) => prev.filter((id) => !groupIds.includes(id)));
    } else {
      setRolePerms((prev) => Array.from(new Set([...prev, ...groupIds])));
    }
  };

  const saveRole = async () => {
    if (!roleName.trim()) return;
    const url = editingRole ? `${apiBase}/api/roles/${editingRole.id}` : `${apiBase}/api/roles${scopeQs}`;
    const r = await authFetch(url, {
      method: editingRole ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: roleName.trim(),
        description: roleDesc.trim(),
        permissions: rolePerms,
        isDefault: roleIsDefault,
        departmentScope: roleDeptScope,
        departmentIds: roleDeptScope === "selected" ? roleDeptIds : []
      })
    });
    if (r.ok) {
      setShowRoleModal(false);
      await loadRoles();
      notify(editingRole ? "Rol güncellendi." : "Rol oluşturuldu.");
    }
  };

  const deleteRole = async (id: string) => {
    const r = await authFetch(`${apiBase}/api/roles/${id}`, { method: "DELETE" });
    if (r.ok) {
      await loadRoles();
      notify("Rol silindi.");
    }
  };

  // --- Trash handlers ---
  const restoreTrashItem = async (item: TrashItem) => {
    const r = await authFetch(`${apiBase}/api/trash/${item.entityType}/${item.id}/restore`, { method: "POST" });
    if (r.ok) {
      await loadTrash(trashTab);
      onReload();
      notify(`"${item.name}" geri yüklendi.`);
    }
  };

  const permanentDeleteTrashItem = async (item: TrashItem) => {
    const r = await authFetch(`${apiBase}/api/trash/${item.entityType}/${item.id}`, { method: "DELETE" });
    if (r.ok) {
      await loadTrash(trashTab);
      onReload();
      notify(`"${item.name}" kalıcı olarak silindi.`);
    }
  };

  const filteredTrash = useMemo(() => {
    const q = trashSearch.trim().toLowerCase();
    const now = Date.now();
    return trashItems.filter((item) => {
      if (q && !item.name.toLowerCase().includes(q) && !item.deletedBy.toLowerCase().includes(q) && !item.details.toLowerCase().includes(q)) {
        return false;
      }
      if (trashReason !== "all" && item.deleteReason !== trashReason) return false;
      const dt = new Date(item.deletedAtUtc).getTime();
      if (trashRange === "1s" && now - dt > 3600_000) return false;
      if (trashRange === "24s" && now - dt > 86_400_000) return false;
      if (trashRange === "7g" && now - dt > 7 * 86_400_000) return false;
      if (trashRange === "30g" && now - dt > 30 * 86_400_000) return false;
      if (trashDate) {
        const dayStr = new Date(item.deletedAtUtc).toISOString().slice(0, 10);
        if (dayStr !== trashDate) return false;
      }
      return true;
    });
  }, [trashItems, trashSearch, trashReason, trashRange, trashDate]);

  // =========================================================================
  // 0. FİRMALAR / ORGANİZASYONLAR
  // =========================================================================
  if (mode === "organizations") {
    const q = orgSearch.trim().toLowerCase();
    const visibleOrgs = orgs.filter(
      (o) => !q || o.name.toLowerCase().includes(q) || o.customerToken.toLowerCase().includes(q) || o.planTier.toLowerCase().includes(q)
    );

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Organizasyonlar (Firmalar)</h1>
            <div style={{ fontSize: 13, color: "#a1a1aa", marginTop: 4 }}>
              Müşteri firmalarını oluşturun, firma kurulum anahtarlarını (CustomerToken) yönetin ve cihaz izolasyonunu takip edin.
            </div>
          </div>
          {isSuperAdmin && (
            <button onClick={() => setShowOrgModal(true)} style={primaryBtn}>
              + Yeni Organizasyon Ekle
            </button>
          )}
        </div>

        <input
          value={orgSearch}
          onChange={(e) => setOrgSearch(e.target.value)}
          placeholder="Firma adı, plan veya anahtar ara..."
          style={{ ...inputStyle, maxWidth: 340 }}
        />

        {visibleOrgs.length === 0 ? (
          <div className="card" style={{ padding: "52px 24px", textAlign: "center" }}>
            <div style={{ fontSize: 32, marginBottom: 10, opacity: 0.6 }}>🏢</div>
            <div style={{ fontSize: 16, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>Organizasyon bulunamadı</div>
            <div style={{ fontSize: 13, color: "#a1a1aa", marginBottom: 16 }}>
              Müşterilerinize özel izole cihaz yönetimi için ilk organizasyonunuzu oluşturun.
            </div>
            {isSuperAdmin && (
              <button onClick={() => setShowOrgModal(true)} style={primaryBtn}>+ Yeni Organizasyon Ekle</button>
            )}
          </div>
        ) : (
          <div className="card" style={{ overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                  <th style={thStyle}>Firma Adı</th>
                  <th style={thStyle}>Plan</th>
                  <th style={thStyle}>Cihaz / Limit</th>
                  <th style={thStyle}>Kurulum Anahtarı (CustomerToken)</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {visibleOrgs.map((o) => {
                  const devCount = devices.filter((d) => d.customerToken === o.customerToken).length;
                  const onlineCount = devices.filter((d) => d.customerToken === o.customerToken && d.isOnline).length;
                  return (
                    <tr key={o.id} style={{ borderBottom: "1px solid #27272a" }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>🏢 {o.name}</td>
                      <td style={tdStyle}><span style={badgeStyle("#1e3a8a", "#93c5fd")}>{o.planTier}</span></td>
                      <td style={tdStyle}>
                        <span style={{ color: "#fafafa", fontWeight: 600 }}>{devCount}</span>
                        <span style={{ color: "#71717a" }}> / {o.maxDevices}</span>
                        <span style={{ marginLeft: 8, fontSize: 11, color: "#4ade80" }}>({onlineCount} çevrimiçi)</span>
                      </td>
                      <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 12, color: "#93c5fd" }}>{o.customerToken}</td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button
                            onClick={() => {
                              navigator.clipboard?.writeText(o.customerToken);
                              notify(`"${o.name}" anahtarı kopyalandı.`);
                            }}
                            style={ghostBtn}
                          >
                            📋 Anahtarı Kopyala
                          </button>
                          {isSuperAdmin && (
                            <button
                              onClick={async () => {
                                if (!confirm(`"${o.name}" organizasyonunu silmek istediğinize emin misiniz?`)) return;
                                const r = await authFetch(`${apiBase}/api/organizations/${encodeURIComponent(o.id)}`, { method: "DELETE" });
                                if (r.ok) {
                                  onReload();
                                  notify(`"${o.name}" organizasyonu silindi.`);
                                }
                              }}
                              style={{ ...ghostBtn, color: "#f87171", borderColor: "rgba(239,68,68,0.35)" }}
                            >
                              🗑 Sil
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {showOrgModal && (
          <div style={modalBackdrop}>
            <div style={{ ...modalCard, maxWidth: 500 }}>
              <div style={modalHeader}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Yeni Organizasyon (Müşteri Firması) Oluştur</h3>
                <button onClick={() => setShowOrgModal(false)} style={closeXBtn}>✕</button>
              </div>
              <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 12 }}>
                <div>
                  <label style={labelStyle}>Firma Adı *</label>
                  <input value={newOrgName} onChange={(e) => setNewOrgName(e.target.value)} placeholder="Örn: ABC Teknoloji A.Ş." style={inputStyle} autoFocus />
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={labelStyle}>Plan</label>
                    <select value={newOrgPlan} onChange={(e) => setNewOrgPlan(e.target.value)} style={inputStyle}>
                      <option value="Free">Free</option>
                      <option value="Basic">Basic</option>
                      <option value="Standard">Standard</option>
                      <option value="Enterprise">Enterprise</option>
                    </select>
                  </div>
                  <div>
                    <label style={labelStyle}>Koltuk Limiti</label>
                    <input type="number" min={1} value={newOrgSeats} onChange={(e) => setNewOrgSeats(Number(e.target.value) || 5)} style={inputStyle} />
                  </div>
                </div>
                <div style={{ borderTop: "1px solid #27272a", paddingTop: 12, marginTop: 4 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: "#93c5fd", marginBottom: 8 }}>
                    Firma Yöneticisi Hesabı (İsteğe Bağlı — Hemen Giriş Yapabilmesi İçin)
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <input value={newOrgAdminName} onChange={(e) => setNewOrgAdminName(e.target.value)} placeholder="Yönetici Ad Soyad" style={inputStyle} />
                    <input type="email" value={newOrgAdminEmail} onChange={(e) => setNewOrgAdminEmail(e.target.value)} placeholder="Yönetici E-posta (örn. bt@abcteknoloji.com)" style={inputStyle} />
                    <input type="password" value={newOrgAdminPwd} onChange={(e) => setNewOrgAdminPwd(e.target.value)} placeholder="Giriş Şifresi" style={inputStyle} />
                  </div>
                </div>
              </div>
              <div style={modalFooter}>
                <button onClick={() => setShowOrgModal(false)} style={secondaryBtn}>İptal</button>
                <button onClick={createOrganization} disabled={orgSaving || !newOrgName.trim()} style={{ ...primaryBtn, opacity: newOrgName.trim() ? 1 : 0.5 }}>
                  {orgSaving ? "Oluşturuluyor..." : "Organizasyon Oluştur"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 1. DEPARTMANLAR
  // =========================================================================
  if (mode === "departments") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Departmanlar</h1>
          <button onClick={openCreateDept} style={primaryBtn}>
            + Departman Ekle
          </button>
        </div>

        {/* Search & Status Filter Bar */}
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input
            value={deptSearch}
            onChange={(e) => setDeptSearch(e.target.value)}
            placeholder="Departman ara..."
            style={{ ...inputStyle, maxWidth: 320 }}
          />
          <select
            value={deptStatus}
            onChange={(e) => setDeptStatus(e.target.value as "all" | "active" | "inactive")}
            style={{ ...inputStyle, width: 170 }}
          >
            <option value="all">Tüm Durumlar</option>
            <option value="active">Aktif</option>
            <option value="inactive">İnaktif</option>
          </select>
        </div>

        {/* Empty State or Table */}
        {filteredDepts.length === 0 ? (
          <div className="card" style={{ padding: "56px 24px", textAlign: "center" }}>
            <div style={{ fontSize: 34, marginBottom: 10, opacity: 0.6 }}>🏛</div>
            <div style={{ fontSize: 16, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>Departman bulunamadı</div>
            <div style={{ fontSize: 13, color: "#a1a1aa", marginBottom: 18 }}>
              Başlamak için ilk departmanınızı oluşturun
            </div>
            <button onClick={openCreateDept} style={primaryBtn}>
              + Departman Ekle
            </button>
          </div>
        ) : (
          <div className="card" style={{ overflow: "hidden" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                  <th style={thStyle}>Departman Adı</th>
                  <th style={thStyle}>Açıklama</th>
                  <th style={thStyle}>Atanan Ajanlar</th>
                  <th style={thStyle}>Durum</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {filteredDepts.map((d) => {
                  const agentCount = devices.filter(
                    (dev) => (dev.department || "").toLowerCase() === d.name.toLowerCase()
                  ).length;
                  return (
                    <tr key={d.id} style={{ borderBottom: "1px solid #27272a" }}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>{d.name}</td>
                      <td style={{ ...tdStyle, color: "#a1a1aa" }}>{d.description || "—"}</td>
                      <td style={tdStyle}>
                        <span style={badgeStyle("#1e3a8a", "#93c5fd")}>{agentCount} ajan</span>
                      </td>
                      <td style={tdStyle}>
                        <span style={badgeStyle(d.isActive ? "#14532d" : "#3f3f46", d.isActive ? "#86efac" : "#d4d4d8")}>
                          {d.isActive ? "Aktif" : "İnaktif"}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button onClick={() => openEditDept(d)} style={ghostBtn}>Düzenle</button>
                          <button onClick={() => deleteDepartment(d.id)} style={{ ...ghostBtn, color: "#f87171" }}>Sil</button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Create / Edit Department Modal */}
        {showDeptModal && (
          <div style={modalBackdrop}>
            <div style={{ ...modalCard, maxWidth: 480 }}>
              <div style={modalHeader}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                  {editingDept ? "Departmanı Düzenle" : "Yeni Departman Oluştur"}
                </h3>
                <button onClick={() => setShowDeptModal(false)} style={closeXBtn} title="Kapat">✕</button>
              </div>
              <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
                <div>
                  <label style={labelStyle}>Departman Adı *</label>
                  <input
                    value={deptName}
                    onChange={(e) => setDeptName(e.target.value)}
                    placeholder="Departman adı girin"
                    style={inputStyle}
                    autoFocus
                  />
                </div>
                <div>
                  <label style={labelStyle}>Açıklama</label>
                  <textarea
                    value={deptDesc}
                    onChange={(e) => setDeptDesc(e.target.value)}
                    placeholder="Departman açıklaması girin"
                    rows={3}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </div>
                {editingDept && (
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#e4e4e7", cursor: "pointer" }}>
                    <input type="checkbox" checked={deptActive} onChange={(e) => setDeptActive(e.target.checked)} />
                    Aktif departman
                  </label>
                )}
                <div style={{ padding: "10px 12px", borderRadius: 8, background: "rgba(59,130,246,0.08)", border: "1px solid rgba(59,130,246,0.25)", fontSize: 12, color: "#93c5fd" }}>
                  Ajan&apos;lar otomatik olarak departmanlara atanmaz. Ajan detay sayfasından atama yapabilirsiniz.
                </div>
              </div>
              <div style={modalFooter}>
                <button onClick={() => setShowDeptModal(false)} style={secondaryBtn}>İptal</button>
                <button onClick={saveDepartment} disabled={!deptName.trim()} style={{ ...primaryBtn, opacity: deptName.trim() ? 1 : 0.5 }}>
                  {editingDept ? "Kaydet" : "Departman Oluştur"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 2. ROL YÖNETİMİ
  // =========================================================================
  if (mode === "role-management") {
    const visibleRoles = roles.slice(0, rolePageSize);
    const customRoles = visibleRoles.filter((r) => !r.isSystem);
    const allCustomSelected = customRoles.length > 0 && customRoles.every((r) => selectedRoleIds.includes(r.id));

    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {toast && <div style={toastStyle}>{toast}</div>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Rol Yönetimi</h1>
            <button
              onClick={() => onNavigate("help-center")}
              title="Yardım"
              style={{ ...ghostBtn, width: 26, height: 26, padding: 0, borderRadius: 999 }}
            >
              ?
            </button>
          </div>
          <button onClick={openCreateRole} style={primaryBtn}>
            + Rol Oluştur
          </button>
        </div>

        <div className="card" style={{ overflow: "hidden" }}>
          <div style={{ display: "flex", justifyContent: "flex-end", padding: "10px 14px", borderBottom: "1px solid #27272a", fontSize: 12, color: "#a1a1aa" }}>
            {roles.length === 0 ? "0 / 0" : `1-${visibleRoles.length} / ${roles.length}`}
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                  <th style={{ ...thStyle, width: 38 }}>
                    <input
                      type="checkbox"
                      disabled={customRoles.length === 0}
                      checked={allCustomSelected}
                      onChange={(e) => setSelectedRoleIds(e.target.checked ? customRoles.map((r) => r.id) : [])}
                    />
                  </th>
                  <th style={thStyle}>Rol Adı</th>
                  <th style={thStyle}>Açıklama</th>
                  <th style={thStyle}>İzinler</th>
                  <th style={thStyle}>Varsayılan</th>
                  <th style={thStyle}>Sistem</th>
                  <th style={{ ...thStyle, textAlign: "right" }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {visibleRoles.map((r) => (
                  <tr key={r.id} style={{ borderBottom: "1px solid #27272a" }}>
                    <td style={tdStyle}>
                      <input
                        type="checkbox"
                        disabled={r.isSystem}
                        checked={selectedRoleIds.includes(r.id)}
                        onChange={(e) =>
                          setSelectedRoleIds((prev) =>
                            e.target.checked ? [...prev, r.id] : prev.filter((x) => x !== r.id)
                          )
                        }
                      />
                    </td>
                    <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>{r.name}</td>
                    <td style={{ ...tdStyle, color: "#a1a1aa" }}>{r.description || "—"}</td>
                    <td style={tdStyle}>
                      <span style={badgeStyle("#27272a", "#e4e4e7")}>{r.permissions.length}</span>
                    </td>
                    <td style={tdStyle}>
                      {r.isDefault ? <span style={badgeStyle("#14532d", "#86efac")}>Varsayılan</span> : <span style={{ color: "#52525b" }}>—</span>}
                    </td>
                    <td style={tdStyle}>
                      {r.isSystem ? <span style={badgeStyle("#1e3a8a", "#93c5fd")}>Sistem</span> : <span style={{ color: "#71717a" }}>Özel</span>}
                    </td>
                    <td style={{ ...tdStyle, textAlign: "right" }}>
                      {r.isSystem ? (
                        <span style={{ color: "#52525b", fontSize: 12 }}>—</span>
                      ) : (
                        <div style={{ display: "inline-flex", gap: 6 }}>
                          <button onClick={() => openEditRole(r)} style={ghostBtn}>Düzenle</button>
                          <button onClick={() => deleteRole(r.id)} style={{ ...ghostBtn, color: "#f87171" }}>Sil</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", fontSize: 12, color: "#a1a1aa" }}>
            <span>{roles.length === 0 ? "0 / 0" : `1-${visibleRoles.length} / ${roles.length}`}</span>
            <select
              value={rolePageSize}
              onChange={(e) => setRolePageSize(Number(e.target.value))}
              style={{ ...inputStyle, width: 78, padding: "4px 8px" }}
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>

        {/* Create / Edit Role Modal */}
        {showRoleModal && (
          <div style={modalBackdrop}>
            <div style={{ ...modalCard, maxWidth: 740, maxHeight: "90vh", display: "flex", flexDirection: "column" }}>
              <div style={modalHeader}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                  {editingRole ? "Rol Düzenle" : "Rol Oluştur"}
                </h3>
                <button onClick={() => setShowRoleModal(false)} style={closeXBtn} title="Kapat">✕</button>
              </div>

              <div style={{ padding: 20, overflowY: "auto", display: "flex", flexDirection: "column", gap: 16 }}>
                <div>
                  <label style={labelStyle}>Rol Adı *</label>
                  <input value={roleName} onChange={(e) => setRoleName(e.target.value)} style={inputStyle} autoFocus />
                </div>
                <div>
                  <label style={labelStyle}>Açıklama</label>
                  <textarea
                    value={roleDesc}
                    onChange={(e) => setRoleDesc(e.target.value)}
                    placeholder="Rol açıklamasını girin..."
                    rows={2}
                    style={{ ...inputStyle, resize: "vertical" }}
                  />
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: "#e4e4e7", cursor: "pointer" }}>
                  <input type="checkbox" checked={roleIsDefault} onChange={(e) => setRoleIsDefault(e.target.checked)} />
                  Yeni kullanıcılar için varsayılan rol olarak ayarla
                </label>

                {/* Permission Matrix */}
                <div style={{ borderTop: "1px solid #27272a", paddingTop: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <h3 style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>İzinleri Seç</h3>
                      <span style={badgeStyle("#1e3a8a", "#93c5fd")}>
                        {rolePerms.length} / {ALL_PERMISSION_IDS.length}
                      </span>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button type="button" onClick={() => setRolePerms([...ALL_PERMISSION_IDS])} style={ghostBtn}>
                        Tümünü Seç
                      </button>
                      <button type="button" onClick={() => setRolePerms([])} style={ghostBtn}>
                        Tümünü Kaldır
                      </button>
                    </div>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    {PERMISSION_GROUPS.map((grp) => {
                      const grpIds = grp.items.map((i) => i.id);
                      const count = grpIds.filter((id) => rolePerms.includes(id)).length;
                      return (
                        <div key={grp.key} style={{ border: "1px solid #27272a", borderRadius: 8, padding: 12, background: "#141416" }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                              <span style={{ fontWeight: 600, fontSize: 13, color: "#fafafa" }}>{grp.title}</span>
                              <span style={{ fontSize: 11, color: "#a1a1aa" }}>
                                ({count}/{grp.items.length})
                              </span>
                            </div>
                            <button type="button" onClick={() => toggleGroupPerms(grpIds)} style={{ ...ghostBtn, fontSize: 11, padding: "3px 8px" }}>
                              Tümünü seç
                            </button>
                          </div>
                          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(210px, 1fr))", gap: 8 }}>
                            {grp.items.map((item) => (
                              <label key={item.id} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#d4d4d8", cursor: "pointer" }}>
                                <input
                                  type="checkbox"
                                  checked={rolePerms.includes(item.id)}
                                  onChange={() => togglePerm(item.id)}
                                />
                                {item.label}
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Departman kapsamı */}
                <div style={{ borderTop: "1px solid #27272a", paddingTop: 14 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa", marginBottom: 10 }}>Departman kapsamı</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 10, borderRadius: 8, border: `1px solid ${roleDeptScope === "all" ? "#3b82f6" : "#27272a"}`, cursor: "pointer" }}>
                      <input type="radio" name="deptScope" checked={roleDeptScope === "all"} onChange={() => setRoleDeptScope("all")} style={{ marginTop: 2 }} />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>Tüm departmanlar</div>
                        <div style={{ fontSize: 12, color: "#a1a1aa" }}>Bu roldeki kullanıcılar organizasyondaki tüm ajanları görür.</div>
                      </div>
                    </label>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: 10, borderRadius: 8, border: `1px solid ${roleDeptScope === "selected" ? "#3b82f6" : "#27272a"}`, cursor: "pointer" }}>
                      <input type="radio" name="deptScope" checked={roleDeptScope === "selected"} onChange={() => setRoleDeptScope("selected")} style={{ marginTop: 2 }} />
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>Seçili departmanlar</div>
                        <div style={{ fontSize: 12, color: "#a1a1aa" }}>Bu roldeki kullanıcılar yalnızca burada seçtiğiniz departmanların ajanlarını görür.</div>
                      </div>
                    </label>
                    {roleDeptScope === "selected" && (
                      <div style={{ padding: 12, borderRadius: 8, background: "#141416", border: "1px solid #27272a" }}>
                        {departments.length === 0 ? (
                          <div style={{ fontSize: 12, color: "#a1a1aa" }}>Henüz departman tanımlanmamış.</div>
                        ) : (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                            {departments.map((d) => (
                              <label key={d.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#e4e4e7", cursor: "pointer" }}>
                                <input
                                  type="checkbox"
                                  checked={roleDeptIds.includes(d.id)}
                                  onChange={(e) =>
                                    setRoleDeptIds((prev) =>
                                      e.target.checked ? [...prev, d.id] : prev.filter((x) => x !== d.id)
                                    )
                                  }
                                />
                                {d.name}
                              </label>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div style={modalFooter}>
                <button onClick={() => setShowRoleModal(false)} style={secondaryBtn}>İptal</button>
                <button onClick={saveRole} disabled={!roleName.trim()} style={{ ...primaryBtn, opacity: roleName.trim() ? 1 : 0.5 }}>
                  {editingRole ? "Rolü Güncelle" : "Rol Oluştur"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. ÇÖP KUTUSU
  // =========================================================================
  const trashTabs: { id: "users" | "licenses" | "warranties" | "inventory" | "recordings"; label: string; backView: NavView }[] = [
    { id: "users", label: "Kullanıcılar", backView: "users" },
    { id: "licenses", label: "Yazılım Lisansları", backView: "licenses" },
    { id: "warranties", label: "Donanım Garantileri", backView: "warranties" },
    { id: "inventory", label: "Envanter", backView: "inventory" },
    { id: "recordings", label: "Kayıtlar", backView: "desk-recordings" }
  ];
  const activeTabMeta = trashTabs.find((t) => t.id === trashTab) ?? trashTabs[0];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {toast && <div style={toastStyle}>{toast}</div>}

      {/* Header */}
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
        <button
          onClick={() => onNavigate(activeTabMeta.backView)}
          title={`${activeTabMeta.label} sayfasına dön`}
          style={{ ...ghostBtn, width: 34, height: 34, padding: 0, fontSize: 16 }}
        >
          ←
        </button>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 20 }}>🗑</span>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Çöp Kutusu</h1>
            <button
              onClick={() => onNavigate("help-center")}
              title="Yardım"
              style={{ ...ghostBtn, width: 24, height: 24, padding: 0, borderRadius: 999 }}
            >
              ?
            </button>
          </div>
          <div style={{ fontSize: 13, color: "#a1a1aa", marginTop: 4 }}>
            Yakın zamanda silinen öğeleri geri yükleyin veya kalıcı olarak silin.
          </div>
        </div>
      </div>

      {/* Blue Info Banner */}
      <div
        style={{
          padding: "11px 14px",
          borderRadius: 8,
          background: "rgba(59,130,246,0.08)",
          border: "1px solid rgba(59,130,246,0.35)",
          color: "#93c5fd",
          fontSize: 13,
          display: "flex",
          alignItems: "center",
          gap: 10
        }}
      >
        <span>ℹ</span>
        <span>Çöp kutusundaki öğeler 30 gün sonra otomatik olarak silinir.</span>
      </div>

      {/* 5 Underline Tabs */}
      <div style={{ display: "flex", gap: 4, borderBottom: "1px solid #27272a", overflowX: "auto" }}>
        {trashTabs.map((t) => {
          const active = trashTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setTrashTab(t.id)}
              style={{
                background: "transparent",
                border: "none",
                borderBottom: active ? "2px solid #3b82f6" : "2px solid transparent",
                color: active ? "#fafafa" : "#a1a1aa",
                fontWeight: active ? 600 : 500,
                padding: "10px 14px",
                cursor: "pointer",
                fontSize: 13,
                whiteSpace: "nowrap"
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Search & Filter Toolbar (omitted on Kayıtlar) */}
      {trashTab !== "recordings" && (
        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <input
            value={trashSearch}
            onChange={(e) => setTrashSearch(e.target.value)}
            placeholder="İsim veya silen kullanıcı ara…"
            style={{ ...inputStyle, maxWidth: 280 }}
          />
          <select value={trashReason} onChange={(e) => setTrashReason(e.target.value)} style={{ ...inputStyle, width: 200 }}>
            <option value="all">Tüm sebepler</option>
            <option value="Kullanıcı silmesi">Kullanıcı silmesi</option>
            <option value="Üst kayıtla birlikte silindi">Üst kayıtla birlikte silindi</option>
            <option value="Bilinmiyor">Bilinmiyor</option>
          </select>
          <div style={{ display: "inline-flex", background: "#18181b", border: "1px solid #27272a", borderRadius: 8, padding: 2 }}>
            {(["1s", "24s", "7g", "30g"] as const).map((r) => (
              <button
                key={r}
                onClick={() => setTrashRange((prev) => (prev === r ? "" : r))}
                style={{
                  border: "none",
                  borderRadius: 6,
                  padding: "5px 10px",
                  fontSize: 12,
                  cursor: "pointer",
                  background: trashRange === r ? "#3b82f6" : "transparent",
                  color: trashRange === r ? "#fff" : "#a1a1aa"
                }}
              >
                {r}
              </button>
            ))}
          </div>
          <input
            type="date"
            value={trashDate}
            onChange={(e) => setTrashDate(e.target.value)}
            title="Silinme tarihi"
            style={{ ...inputStyle, width: 160 }}
          />
        </div>
      )}

      {/* Empty State or Table */}
      {filteredTrash.length === 0 ? (
        <div className="card" style={{ padding: "56px 24px", textAlign: "center" }}>
          <div style={{ fontSize: 34, marginBottom: 10, opacity: 0.55 }}>🗑</div>
          <div style={{ fontSize: 16, fontWeight: 600, color: "#fafafa", marginBottom: 6 }}>
            {trashTab === "recordings" ? "Çöp kutusunda kayıt yok." : "Burada bir şey yok"}
          </div>
          <div style={{ fontSize: 13, color: "#a1a1aa" }}>
            {trashTab === "recordings"
              ? "Çöp kutusundaki kayıtlar 30 gün sonra kalıcı olarak silinir."
              : "Silinen öğeler 30 gün boyunca burada görünür, sonra kalıcı olarak silinir."}
          </div>
        </div>
      ) : (
        <div className="card" style={{ overflow: "hidden" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid #27272a", color: "#a1a1aa", textAlign: "left" }}>
                <th style={thStyle}>Öğe</th>
                <th style={thStyle}>Detay</th>
                <th style={thStyle}>Silen</th>
                <th style={thStyle}>Sebep</th>
                <th style={thStyle}>Silinme Tarihi</th>
                <th style={{ ...thStyle, textAlign: "right" }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filteredTrash.map((item) => (
                <tr key={item.id} style={{ borderBottom: "1px solid #27272a" }}>
                  <td style={{ ...tdStyle, fontWeight: 600, color: "#fafafa" }}>{item.name}</td>
                  <td style={{ ...tdStyle, color: "#a1a1aa" }}>{item.details || "—"}</td>
                  <td style={tdStyle}>{item.deletedBy || "—"}</td>
                  <td style={tdStyle}>
                    <span style={badgeStyle("#27272a", "#d4d4d8")}>{item.deleteReason}</span>
                  </td>
                  <td style={{ ...tdStyle, color: "#a1a1aa" }}>{new Date(item.deletedAtUtc).toLocaleString("tr-TR")}</td>
                  <td style={{ ...tdStyle, textAlign: "right" }}>
                    <div style={{ display: "inline-flex", gap: 6 }}>
                      <button onClick={() => restoreTrashItem(item)} style={{ ...ghostBtn, color: "#4ade80" }}>
                        Geri Yükle
                      </button>
                      <button onClick={() => permanentDeleteTrashItem(item)} style={{ ...ghostBtn, color: "#f87171" }}>
                        Kalıcı Sil
                      </button>
                    </div>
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

const primaryBtn: React.CSSProperties = {
  background: "#3b82f6",
  color: "#fff",
  border: "none",
  borderRadius: 8,
  padding: "8px 14px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer"
};

const secondaryBtn: React.CSSProperties = {
  background: "#27272a",
  color: "#e4e4e7",
  border: "1px solid #3f3f46",
  borderRadius: 8,
  padding: "8px 14px",
  fontSize: 13,
  fontWeight: 500,
  cursor: "pointer"
};

const ghostBtn: React.CSSProperties = {
  background: "transparent",
  color: "#d4d4d8",
  border: "1px solid #27272a",
  borderRadius: 6,
  padding: "5px 10px",
  fontSize: 12,
  cursor: "pointer"
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#18181b",
  border: "1px solid #27272a",
  borderRadius: 8,
  padding: "8px 11px",
  color: "#fafafa",
  fontSize: 13,
  outline: "none"
};

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 500,
  color: "#d4d4d8",
  marginBottom: 6
};

const thStyle: React.CSSProperties = { padding: "10px 14px", fontWeight: 500, fontSize: 12 };
const tdStyle: React.CSSProperties = { padding: "11px 14px", color: "#e4e4e7" };

const badgeStyle = (bg: string, color: string): React.CSSProperties => ({
  display: "inline-block",
  padding: "2px 8px",
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 600,
  background: bg,
  color
});

const modalBackdrop: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.65)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 60,
  padding: 16
};

const modalCard: React.CSSProperties = {
  width: "100%",
  background: "#18181b",
  border: "1px solid #27272a",
  borderRadius: 12,
  overflow: "hidden"
};

const modalHeader: React.CSSProperties = {
  padding: "14px 20px",
  borderBottom: "1px solid #27272a",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center"
};

const modalFooter: React.CSSProperties = {
  padding: "12px 20px",
  borderTop: "1px solid #27272a",
  display: "flex",
  justifyContent: "flex-end",
  gap: 8
};

const closeXBtn: React.CSSProperties = {
  background: "transparent",
  border: "none",
  color: "#a1a1aa",
  fontSize: 16,
  cursor: "pointer"
};

const toastStyle: React.CSSProperties = {
  position: "fixed",
  bottom: 20,
  right: 20,
  background: "#18181b",
  border: "1px solid #3b82f6",
  color: "#fafafa",
  padding: "10px 16px",
  borderRadius: 8,
  fontSize: 13,
  zIndex: 80,
  boxShadow: "0 10px 25px rgba(0,0,0,0.4)"
};
