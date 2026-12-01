"use client";

import React, { useEffect, useMemo, useState } from "react";
import { authFetch } from "../lib/authFetch";
import { Organization } from "../types/api";

interface ManagedUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  systemRole?: string;
  orgId?: string;
  orgName?: string;
  orgType?: string;
  customerToken?: string;
  status?: string;
  country?: string;
  city?: string;
  district?: string;
  createdAtUtc?: string;
}

interface InvitationRecord {
  id: string;
  token: string;
  kind: "single" | "public";
  email?: string | null;
  systemRole: string;
  customerToken?: string | null;
  orgName?: string | null;
  maxUses?: number | null;
  usedCount: number;
  createdBy: string;
  createdAtUtc: string;
}

const SYSTEM_ROLES = [
  "Rol Yok",
  "Denetçi (Sistem Rolü)",
  "Finans (Sistem Rolü)",
  "Helpdesk (Sistem Rolü)",
  "Organizasyon Admin (Sistem Rolü)",
  "Salt Okunur (Sistem Rolü)",
  "Tam Erişim (Sistem Rolü)",
  "Teknisyen (Sistem Rolü)"
];

const COUNTRIES = ["Türkiye", "Almanya", "İngiltere", "ABD", "Hollanda", "Fransa", "Diğer"];

function initialsOf(name: string): string {
  const parts = (name || "U").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return (parts[0] || "U").slice(0, 2).toUpperCase();
}

function formatDateTr(iso?: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

function passwordStrength(pwd: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pwd.length >= 8) score++;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score++;
  if (/[0-9]/.test(pwd)) score++;
  if (/[^A-Za-z0-9]/.test(pwd)) score++;
  if (pwd.length === 0) return { score: 0, label: "Zayıf", color: "#52525b" };
  if (score <= 1) return { score: 1, label: "Zayıf", color: "#ef4444" };
  if (score === 2) return { score: 2, label: "Orta", color: "#f59e0b" };
  if (score === 3) return { score: 3, label: "İyi", color: "#3b82f6" };
  return { score: 4, label: "Güçlü", color: "#22c55e" };
}

function generateStrongPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*";
  let out = "";
  for (let i = 0; i < 14; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function UsersManagementView({
  apiBase,
  isSuperAdmin,
  companyFilter,
  defaultCustomerToken,
  orgs
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  companyFilter: string;
  defaultCustomerToken?: string;
  orgs: Organization[];
}) {
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [invitations, setInvitations] = useState<InvitationRecord[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"" | "Aktif" | "Pasif" | "Silindi">("");
  const [showDeletedOnly, setShowDeletedOnly] = useState(false);
  const [sortCol, setSortCol] = useState<"name" | "email" | "org" | "role" | "date">("date");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [showInvitesAcc, setShowInvitesAcc] = useState(false);
  const [toast, setToast] = useState("");

  // Create / Edit User Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingUser, setEditingUser] = useState<ManagedUser | null>(null);
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [selectedOrgToken, setSelectedOrgToken] = useState(defaultCustomerToken || "__NEW_COMPANY__");
  const [newCompanyName, setNewCompanyName] = useState("");
  const [systemRole, setSystemRole] = useState("Rol Yok");
  const [country, setCountry] = useState("");
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [formErr, setFormErr] = useState("");

  // Invite Modal
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteTab, setInviteTab] = useState<"single" | "public">("single");
  const [inviteRole, setInviteRole] = useState("Rol Yok");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteUnlimited, setInviteUnlimited] = useState(false);
  const [inviteMaxUses, setInviteMaxUses] = useState(10);
  const [activeInviteUrl, setActiveInviteUrl] = useState("");

  const scopeQs = isSuperAdmin && companyFilter ? `?customerToken=${encodeURIComponent(companyFilter)}` : "";

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(""), 3000);
  };

  const loadData = async () => {
    try {
      const [uRes, iRes] = await Promise.all([
        authFetch(`${apiBase}/api/users${scopeQs}`),
        authFetch(`${apiBase}/api/invitations${scopeQs}`)
      ]);
      if (uRes.ok) setUsers(await uRes.json());
      if (iRes.ok) setInvitations(await iRes.json());
    } catch {
      // Ignore transient network errors
    }
  };

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, scopeQs]);

  const deletedCount = users.filter((u) => (u.status || "Aktif") === "Silindi").length;

  const filteredUsers = useMemo(() => {
    const list = users.filter((u) => {
      const st = u.status || "Aktif";
      if (showDeletedOnly) {
        if (st !== "Silindi") return false;
      } else if (statusFilter) {
        if (st !== statusFilter) return false;
      } else {
        if (st === "Silindi") return false;
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${u.fullName} ${u.email} ${u.orgName ?? ""} ${u.systemRole ?? u.role}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const mul = sortDir === "asc" ? 1 : -1;
      if (sortCol === "name") return mul * a.fullName.localeCompare(b.fullName);
      if (sortCol === "email") return mul * a.email.localeCompare(b.email);
      if (sortCol === "org") return mul * (a.orgName || "").localeCompare(b.orgName || "");
      if (sortCol === "role") return mul * (a.systemRole || a.role).localeCompare(b.systemRole || b.role);
      return mul * ((a.createdAtUtc || "").localeCompare(b.createdAtUtc || ""));
    });

    return list;
  }, [users, showDeletedOnly, statusFilter, search, sortCol, sortDir]);

  const toggleSort = (col: "name" | "email" | "org" | "role" | "date") => {
    if (sortCol === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortCol(col);
      setSortDir("asc");
    }
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setEmail("");
    setFirstName("");
    setLastName("");
    setPassword("");
    setShowPwd(false);
    setSelectedOrgToken(defaultCustomerToken || (isSuperAdmin ? "__NEW_COMPANY__" : (companyFilter || orgs[0]?.customerToken || "")));
    setNewCompanyName("");
    setSystemRole("Rol Yok");
    setCountry("");
    setCity("");
    setDistrict("");
    setIsActive(true);
    setFormErr("");
    setShowCreateModal(true);
  };

  const openEditModal = (u: ManagedUser) => {
    setOpenMenuId(null);
    setEditingUser(u);
    setEmail(u.email);
    const parts = (u.fullName || "").trim().split(/\s+/);
    setFirstName(parts[0] || "");
    setLastName(parts.slice(1).join(" "));
    setPassword("");
    setShowPwd(false);
    setSelectedOrgToken(u.customerToken || "");
    setSystemRole(u.systemRole || "Organizasyon Admin (Sistem Rolü)");
    setCountry(u.country || "");
    setCity(u.city || "");
    setDistrict(u.district || "");
    setIsActive((u.status || "Aktif") === "Aktif");
    setFormErr("");
    setShowCreateModal(true);
  };

  const submitUserForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr("");
    if (editingUser) {
      const fullName = `${firstName} ${lastName}`.trim() || editingUser.fullName;
      const res = await authFetch(`${apiBase}/api/users/${editingUser.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          systemRole: systemRole.replace(" (Sistem Rolü)", ""),
          customerToken: selectedOrgToken || undefined,
          status: isActive ? "Aktif" : "Pasif",
          country,
          city,
          district,
          newPassword: password.trim() || undefined
        })
      });
      if (!res.ok) {
        setFormErr("Kullanıcı güncellenemedi.");
        return;
      }
      setShowCreateModal(false);
      flash("Kullanıcı güncellendi");
      loadData();
    } else {
      if (!email.trim() || !firstName.trim() || !password.trim()) {
        setFormErr("E-posta, Ad ve Şifre alanları zorunludur.");
        return;
      }
      const res = await authFetch(`${apiBase}/api/users`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          password: password.trim(),
          customerToken: selectedOrgToken || undefined,
          newCompanyName: selectedOrgToken === "__NEW_COMPANY__" ? newCompanyName.trim() : undefined,
          systemRole: systemRole.replace(" (Sistem Rolü)", ""),
          country,
          city,
          district,
          isActive
        })
      });
      if (!res.ok) {
        setFormErr("Kullanıcı oluşturulamadı.");
        return;
      }
      setShowCreateModal(false);
      flash("Yeni kullanıcı oluşturuldu");
      loadData();
    }
  };

  const softDeleteUser = async (u: ManagedUser) => {
    setOpenMenuId(null);
    const res = await authFetch(`${apiBase}/api/users/${u.id}`, { method: "DELETE" });
    if (res.ok) {
      flash(`${u.fullName} silinmişlere taşındı`);
      loadData();
    } else {
      flash("Ana Süper Admin veya kendi hesabınız silinemez");
    }
  };

  const restoreUser = async (u: ManagedUser) => {
    setOpenMenuId(null);
    const res = await authFetch(`${apiBase}/api/users/${u.id}/restore`, { method: "POST" });
    if (res.ok) {
      flash(`${u.fullName} geri yüklendi`);
      loadData();
    }
  };

  const triggerPasswordReset = async (u: ManagedUser) => {
    setOpenMenuId(null);
    const tempPwd = generateStrongPassword();
    const res = await authFetch(`${apiBase}/api/users/${u.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fullName: u.fullName,
        systemRole: u.systemRole || "Organizasyon Admin",
        status: u.status || "Aktif",
        newPassword: tempPwd
      })
    });
    if (res.ok) {
      navigator.clipboard?.writeText(tempPwd).catch(() => {});
      flash(`Yeni geçici şifre oluşturuldu ve panoya kopyalandı: ${tempPwd}`);
    }
  };

  const createInvitation = async (kind: "single" | "public") => {
    const res = await authFetch(`${apiBase}/api/invitations`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind,
        email: kind === "single" ? inviteEmail.trim() || null : null,
        systemRole: inviteRole.replace(" (Sistem Rolü)", ""),
        customerToken: defaultCustomerToken || companyFilter || orgs[0]?.customerToken || null,
        maxUses: kind === "public" ? inviteMaxUses : 1,
        unlimited: kind === "public" && inviteUnlimited
      })
    });
    if (res.ok) {
      const inv: InvitationRecord = await res.json();
      const origin = typeof window !== "undefined" ? window.location.origin : "https://envanter.medicom.net.tr";
      const url = `${origin}/?invite=${inv.token}`;
      setActiveInviteUrl(url);
      navigator.clipboard?.writeText(url).catch(() => {});
      flash("Davet bağlantısı oluşturuldu ve panoya kopyalandı");
      loadData();
    }
  };

  const deleteInvitation = async (id: string) => {
    const res = await authFetch(`${apiBase}/api/invitations/${id}`, { method: "DELETE" });
    if (res.ok) {
      flash("Davet iptal edildi");
      loadData();
    }
  };

  const pwdInfo = passwordStrength(password);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Header Row */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kullanıcılar</div>
          <h1 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Kullanıcı Yönetimi</h1>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          {toast && (
            <span style={{ fontSize: 12, color: "#4ade80", background: "#14532d", padding: "6px 10px", borderRadius: 7 }}>
              ✓ {toast}
            </span>
          )}
          <button
            onClick={() => setShowDeletedOnly((v) => !v)}
            className="btn-dark"
            style={{
              borderColor: showDeletedOnly ? "#ef4444" : "#323238",
              color: showDeletedOnly ? "#fca5a5" : "#d4d4d8"
            }}
          >
            🗑 Silinmiş ({deletedCount})
          </button>
          <button
            onClick={() => {
              setActiveInviteUrl("");
              setInviteEmail("");
              setInviteRole("Rol Yok");
              setShowInviteModal(true);
            }}
            className="btn-dark"
          >
            ✉ Davet Et
          </button>
          <button
            onClick={openCreateModal}
            style={{
              background: "#2563eb",
              border: "none",
              color: "#ffffff",
              padding: "8px 14px",
              borderRadius: 7,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            + Kullanıcı Ekle
          </button>
        </div>
      </div>

      {/* Toolbar: Ara + Durum */}
      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Ara"
          aria-label="Ara"
          className="input-dark"
          style={{ width: 260 }}
        />
        <select
          value={statusFilter}
          onChange={(e) => {
            setShowDeletedOnly(false);
            setStatusFilter(e.target.value as "" | "Aktif" | "Pasif" | "Silindi");
          }}
          className="input-dark"
        >
          <option value="">Durum</option>
          <option value="Aktif">Aktif</option>
          <option value="Pasif">Pasif</option>
          <option value="Silindi">Silindi</option>
        </select>
      </div>

      {/* Users Table */}
      <div className="card" style={{ overflow: "visible" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 12 }}>
                <th style={{ padding: "11px 10px", width: 44 }} />
                <th style={{ padding: "11px 10px", cursor: "pointer" }} onClick={() => toggleSort("name")}>Kullanıcı Adı ⇅</th>
                <th style={{ padding: "11px 10px", cursor: "pointer" }} onClick={() => toggleSort("email")}>E-posta ⇅</th>
                <th style={{ padding: "11px 10px", cursor: "pointer" }} onClick={() => toggleSort("org")}>Organizasyonlar ⇅</th>
                <th style={{ padding: "11px 10px" }}>Tür</th>
                <th style={{ padding: "11px 10px" }}>Durum</th>
                <th style={{ padding: "11px 10px", cursor: "pointer" }} onClick={() => toggleSort("role")}>Rol ⇅</th>
                <th style={{ padding: "11px 10px", cursor: "pointer" }} onClick={() => toggleSort("date")}>Oluşturma Tarihi ⇅</th>
                <th style={{ padding: "11px 10px", textAlign: "right" }}>İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: 28, textAlign: "center", color: "#71717a" }}>
                    Kriterlere uygun kullanıcı bulunamadı.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((u) => {
                  const st = u.status || "Aktif";
                  const orgType = u.orgType || (u.role === "SuperAdmin" ? "Sağlayıcı" : "Müşteri");
                  const sysRole = u.systemRole || (u.role === "SuperAdmin" ? "Tam Erişim" : "Organizasyon Admin");
                  return (
                    <tr key={u.id} style={{ borderBottom: "1px solid #242429" }}>
                      <td style={{ padding: "10px 10px" }}>
                        <div
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: "50%",
                            background: "rgba(37, 99, 235, 0.2)",
                            color: "#60a5fa",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 11.5,
                            fontWeight: 700
                          }}
                        >
                          {initialsOf(u.fullName)}
                        </div>
                      </td>
                      <td style={{ padding: "10px 10px", fontWeight: 600, color: "#fafafa" }}>{u.fullName}</td>
                      <td style={{ padding: "10px 10px", color: "#a1a1aa", wordBreak: "break-all" }}>{u.email}</td>
                      <td style={{ padding: "10px 10px", color: "#e4e4e7" }}>
                        <div>{u.orgName || "Medicom Bilişim"}</div>
                        {u.customerToken && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(u.customerToken || "");
                              flash(`Firma anahtarı kopyalandı: ${u.customerToken}`);
                            }}
                            title="Firma kurulum anahtarını (CustomerToken) kopyala"
                            style={{ marginTop: 3, background: "#18181b", border: "1px solid #27272a", borderRadius: 4, padding: "1px 6px", fontSize: 10, fontFamily: "monospace", color: "#60a5fa", cursor: "pointer" }}
                          >
                            🔑 {u.customerToken.slice(0, 10)}… 📋
                          </button>
                        )}
                      </td>
                      <td style={{ padding: "10px 10px" }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: "2px 9px",
                            borderRadius: 999,
                            background: "rgba(20, 83, 45, 0.45)",
                            color: "#86efac"
                          }}
                        >
                          {orgType}
                        </span>
                      </td>
                      <td style={{ padding: "10px 10px", whiteSpace: "nowrap" }}>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 600,
                            color: st === "Aktif" ? "#4ade80" : st === "Pasif" ? "#f59e0b" : "#f87171"
                          }}
                        >
                          ● {st}
                        </span>
                      </td>
                      <td style={{ padding: "10px 10px" }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 600,
                            padding: "2px 9px",
                            borderRadius: 999,
                            background: "rgba(37, 99, 235, 0.22)",
                            color: "#93c5fd"
                          }}
                        >
                          {sysRole}
                        </span>
                      </td>
                      <td style={{ padding: "10px 10px", color: "#a1a1aa", whiteSpace: "nowrap" }}>
                        {formatDateTr(u.createdAtUtc)}
                      </td>
                      <td style={{ padding: "10px 10px", textAlign: "right", position: "relative" }}>
                        <button
                          aria-label="Actions"
                          onClick={() => setOpenMenuId(openMenuId === u.id ? null : u.id)}
                          className="btn-dark"
                          style={{ padding: "4px 10px", fontSize: 14, lineHeight: 1 }}
                        >
                          ⋯
                        </button>
                        {openMenuId === u.id && (
                          <div
                            style={{
                              position: "absolute",
                              right: 10,
                              top: 38,
                              zIndex: 50,
                              minWidth: 215,
                              background: "#1c1c21",
                              border: "1px solid #32323a",
                              borderRadius: 8,
                              padding: 4,
                              boxShadow: "0 10px 25px rgba(0,0,0,0.45)",
                              textAlign: "left"
                            }}
                          >
                            <button
                              onClick={() => openEditModal(u)}
                              style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "#e4e4e7", padding: "8px 10px", borderRadius: 6, fontSize: 12.5, cursor: "pointer" }}
                            >
                              Düzenle
                            </button>
                            <button
                              onClick={() => triggerPasswordReset(u)}
                              style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "#e4e4e7", padding: "8px 10px", borderRadius: 6, fontSize: 12.5, cursor: "pointer" }}
                            >
                              Şifre Sıfırla &amp; Kopyala
                            </button>
                            {st === "Silindi" ? (
                              <button
                                onClick={() => restoreUser(u)}
                                style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "#4ade80", padding: "8px 10px", borderRadius: 6, fontSize: 12.5, cursor: "pointer" }}
                              >
                                Geri Yükle
                              </button>
                            ) : (
                              <button
                                onClick={() => softDeleteUser(u)}
                                style={{ width: "100%", textAlign: "left", background: "transparent", border: "none", color: "#f87171", padding: "8px 10px", borderRadius: 6, fontSize: 12.5, cursor: "pointer" }}
                              >
                                Sil
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: "9px 14px", borderTop: "1px solid #242429", fontSize: 12, color: "#71717a" }}>
          {filteredUsers.length > 0 ? `1–${filteredUsers.length} / ${filteredUsers.length}` : "0 / 0"}
        </div>
      </div>

      {/* Collapsible Bekleyen Davetler Accordion */}
      <div className="card" style={{ overflow: "hidden" }}>
        <button
          onClick={() => setShowInvitesAcc((v) => !v)}
          style={{
            width: "100%",
            padding: "13px 16px",
            background: "#18181b",
            border: "none",
            color: "#fafafa",
            fontWeight: 600,
            fontSize: 13.5,
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            cursor: "pointer"
          }}
        >
          <span>Bekleyen Davetler ({invitations.length})</span>
          <span style={{ color: "#71717a" }}>{showInvitesAcc ? "⌄" : "›"}</span>
        </button>
        {showInvitesAcc && (
          <div style={{ padding: 14, borderTop: "1px solid #26262a" }}>
            {invitations.length === 0 ? (
              <div style={{ fontSize: 13, color: "#71717a" }}>Bekleyen davet yok</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {invitations.map((inv) => {
                  const origin = typeof window !== "undefined" ? window.location.origin : "https://envanter.medicom.net.tr";
                  const link = `${origin}/?invite=${inv.token}`;
                  return (
                    <div
                      key={inv.id}
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        gap: 10,
                        padding: "9px 12px",
                        background: "#141417",
                        border: "1px solid #27272a",
                        borderRadius: 8,
                        fontSize: 12.5
                      }}
                    >
                      <div>
                        <strong style={{ color: "#fafafa" }}>
                          {inv.kind === "single" ? (inv.email || "Tek kişilik davet") : "Genel katılım linki"}
                        </strong>
                        <div style={{ fontSize: 11.5, color: "#71717a", marginTop: 2 }}>
                          {inv.orgName || "Genel"} • Rol: {inv.systemRole} • Kullanım: {inv.usedCount}/{inv.maxUses ?? "∞"} • {formatDateTr(inv.createdAtUtc)}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          onClick={() => {
                            navigator.clipboard?.writeText(link).catch(() => {});
                            flash("Davet linki kopyalandı");
                          }}
                          className="btn-dark"
                          style={{ fontSize: 11.5, padding: "4px 9px" }}
                        >
                          Linki Kopyala
                        </button>
                        <button
                          onClick={() => deleteInvitation(inv.id)}
                          className="btn-dark"
                          style={{ fontSize: 11.5, padding: "4px 9px", color: "#f87171" }}
                        >
                          İptal
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ===================== MODAL A: KULLANICI EKLE / DÜZENLE ===================== */}
      {showCreateModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: 16
          }}
        >
          <form
            onSubmit={submitUserForm}
            className="card"
            style={{ width: "100%", maxWidth: 520, maxHeight: "90vh", overflowY: "auto", padding: 22, display: "grid", gap: 13 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 17, color: "#fafafa" }}>
                {editingUser ? "Kullanıcıyı Düzenle" : "Kullanıcı Ekle"}
              </h3>
              <button type="button" onClick={() => setShowCreateModal(false)} className="btn-dark">✕</button>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>E-posta*</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={Boolean(editingUser)}
                placeholder="user@company.com"
                className="input-dark"
                style={{ width: "100%", opacity: editingUser ? 0.65 : 1 }}
                required
              />
              <div style={{ fontSize: 11, color: "#71717a", marginTop: 3 }}>
                Bu e-posta adresi giriş için kullanıcı adı olarak kullanılacaktır
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Ad*</label>
                <input value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="Ad" className="input-dark" style={{ width: "100%" }} required />
              </div>
              <div>
                <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Soyad*</label>
                <input value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Soyad" className="input-dark" style={{ width: "100%" }} required={!editingUser} />
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>
                {editingUser ? "Yeni Şifre (boş bırakılırsa değişmez)" : "Şifre*"}
              </label>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type={showPwd ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Şifre girin"
                  className="input-dark"
                  style={{ flex: 1 }}
                  required={!editingUser}
                />
                <button type="button" onClick={() => setShowPwd((v) => !v)} className="btn-dark" title="Şifreyi göster">
                  {showPwd ? "🙈" : "👁"}
                </button>
                <button type="button" onClick={() => setPassword(generateStrongPassword())} className="btn-dark" title="Şifre oluştur">
                  ⚡
                </button>
                <button
                  type="button"
                  disabled={!password}
                  onClick={() => {
                    navigator.clipboard?.writeText(password).catch(() => {});
                    flash("Şifre kopyalandı");
                  }}
                  className="btn-dark"
                  title="Şifreyi Kopyala"
                  style={{ opacity: password ? 1 : 0.45 }}
                >
                  📋
                </button>
              </div>
              {/* Şifre Gücü */}
              <div style={{ marginTop: 6 }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, marginBottom: 3 }}>
                  <span style={{ color: "#71717a" }}>Şifre Gücü</span>
                  <span style={{ color: pwdInfo.color, fontWeight: 600 }}>{pwdInfo.label}</span>
                </div>
                <div style={{ height: 4, background: "#27272a", borderRadius: 999, overflow: "hidden" }}>
                  <div style={{ width: `${(pwdInfo.score / 4) * 100}%`, height: "100%", background: pwdInfo.color, transition: "width 0.15s ease" }} />
                </div>
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Organizasyonlar*</label>
              <select
                value={selectedOrgToken}
                onChange={(e) => setSelectedOrgToken(e.target.value)}
                disabled={!isSuperAdmin}
                className="input-dark"
                style={{ width: "100%" }}
              >
                {isSuperAdmin && !editingUser && <option value="__NEW_COMPANY__">➕ Yeni Müşteri Firması Oluştur (Otomatik Key)</option>}
                {orgs.map((o) => (
                  <option key={o.id} value={o.customerToken}>
                    {o.name} • {o.roleType === "Provider" ? "Sağlayıcı" : "Müşteri"} ({o.customerToken.slice(0, 8)}…)
                  </option>
                ))}
              </select>
              {isSuperAdmin && !editingUser && selectedOrgToken === "__NEW_COMPANY__" && (
                <input
                  value={newCompanyName}
                  onChange={(e) => setNewCompanyName(e.target.value)}
                  placeholder="Müşteri Firma Adı (boş bırakılırsa Ad Soyad kullanılır)"
                  className="input-dark"
                  style={{ width: "100%", marginTop: 8 }}
                />
              )}
              <div style={{ fontSize: 11, color: "#71717a", marginTop: 3 }}>
                Bu müşteri hesabıyla giriş yapılıp indirilen tüm ajanlar otomatik olarak bu firmanın anahtarıyla bağlanır.
              </div>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Rol</label>
              <select value={systemRole} onChange={(e) => setSystemRole(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                {SYSTEM_ROLES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            <div>
              <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Ülke / Konum</label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
                <select value={country} onChange={(e) => setCountry(e.target.value)} className="input-dark">
                  <option value="">Ülke seçin</option>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  disabled={!country}
                  placeholder="Şehir girin"
                  className="input-dark"
                  style={{ opacity: country ? 1 : 0.5 }}
                />
                <input
                  value={district}
                  onChange={(e) => setDistrict(e.target.value)}
                  disabled={!country}
                  placeholder="İlçe girin"
                  className="input-dark"
                  style={{ opacity: country ? 1 : 0.5 }}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 4 }}>
              <span style={{ fontSize: 12.5, color: "#d4d4d8" }}>Hesap Durumu</span>
              <button
                type="button"
                role="switch"
                aria-checked={isActive}
                onClick={() => setIsActive((v) => !v)}
                style={{ display: "flex", alignItems: "center", gap: 8, background: "transparent", border: "none", cursor: "pointer" }}
              >
                <span style={{ width: 38, height: 20, borderRadius: 999, background: isActive ? "#22c55e" : "#3f3f46", position: "relative", display: "inline-block" }}>
                  <span style={{ width: 14, height: 14, borderRadius: "50%", background: "#fff", position: "absolute", top: 3, left: isActive ? 21 : 3 }} />
                </span>
                <span style={{ fontSize: 12.5, color: isActive ? "#4ade80" : "#a1a1aa", fontWeight: 600 }}>
                  {isActive ? "Aktif" : "Pasif"}
                </span>
              </button>
            </div>

            {formErr && <div style={{ fontSize: 12, color: "#f87171" }}>{formErr}</div>}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 6, borderTop: "1px solid #26262a" }}>
              <button type="button" onClick={() => setShowCreateModal(false)} className="btn-dark">İptal</button>
              <button
                type="submit"
                style={{ background: "#2563eb", border: "none", color: "#fff", padding: "8px 16px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
              >
                {editingUser ? "Kaydet" : "Oluştur"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================== MODAL B: ÜYE DAVET ET ===================== */}
      {showInviteModal && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.72)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 100,
            padding: 16
          }}
        >
          <div className="card" style={{ width: "100%", maxWidth: 500, padding: 22, display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3 style={{ margin: 0, fontSize: 17, color: "#fafafa" }}>Üye Davet Et</h3>
              <button type="button" onClick={() => setShowInviteModal(false)} className="btn-dark">✕</button>
            </div>

            {/* 2 Tabs */}
            <div style={{ display: "flex", gap: 12, borderBottom: "1px solid #26262a" }}>
              <button
                onClick={() => setInviteTab("single")}
                style={{
                  background: "transparent",
                  border: "none",
                  borderBottom: inviteTab === "single" ? "2px solid #3b82f6" : "2px solid transparent",
                  color: inviteTab === "single" ? "#fafafa" : "#a1a1aa",
                  padding: "6px 4px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                Tek kişilik davet
              </button>
              <button
                onClick={() => setInviteTab("public")}
                style={{
                  background: "transparent",
                  border: "none",
                  borderBottom: inviteTab === "public" ? "2px solid #3b82f6" : "2px solid transparent",
                  color: inviteTab === "public" ? "#fafafa" : "#a1a1aa",
                  padding: "6px 4px",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer"
                }}
              >
                Genel katılım linki
              </button>
            </div>

            {inviteTab === "single" ? (
              <div style={{ display: "grid", gap: 12 }}>
                <div style={{ fontSize: 12, color: "#a1a1aa" }}>
                  Bu bağlantıyı paylaşın. Açan kişi kendi e-posta, ad ve parolasını girerek organizasyonunuza katılır.
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Rol (İsteğe Bağlı)</label>
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                    {SYSTEM_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>E-posta Adresi</label>
                  <div style={{ display: "flex", gap: 8 }}>
                    <input
                      type="email"
                      value={inviteEmail}
                      onChange={(e) => setInviteEmail(e.target.value)}
                      placeholder="kisi@firma.com"
                      className="input-dark"
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      onClick={() => createInvitation("single")}
                      style={{ background: "#2563eb", border: "none", color: "#fff", padding: "7px 12px", borderRadius: 7, fontSize: 12, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
                    >
                      Davet Linki Üret
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: "#71717a", marginTop: 3 }}>
                    Bu link tek kullanımlıktır, kullanılınca geçersiz olur.
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ display: "grid", gap: 12 }}>
                <div style={{ fontSize: 12, color: "#a1a1aa" }}>
                  Paylaşılabilir bir katılım linki oluşturun. Linke sahip herkes kendi e-postasıyla katılır — kullanım limiti ile sınırlıdır.
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "#e4e4e7", cursor: "pointer" }}>
                  <input type="checkbox" checked={inviteUnlimited} onChange={(e) => setInviteUnlimited(e.target.checked)} style={{ accentColor: "#2563eb" }} />
                  Sınırsız kullanım
                </label>
                {!inviteUnlimited && (
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Maksimum kullanım</label>
                    <input
                      type="number"
                      min={1}
                      value={inviteMaxUses}
                      onChange={(e) => setInviteMaxUses(Math.max(1, Number(e.target.value) || 1))}
                      className="input-dark"
                      style={{ width: 120 }}
                    />
                  </div>
                )}
                <div>
                  <label style={{ display: "block", fontSize: 12, color: "#d4d4d8", marginBottom: 4 }}>Rol (İsteğe Bağlı)</label>
                  <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="input-dark" style={{ width: "100%" }}>
                    {SYSTEM_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => createInvitation("public")}
                  style={{ background: "#2563eb", border: "none", color: "#fff", padding: "9px 14px", borderRadius: 7, fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                >
                  Katılım Linki Oluştur
                </button>
              </div>
            )}

            {activeInviteUrl && (
              <div style={{ padding: 10, background: "#141417", border: "1px solid #27272a", borderRadius: 8 }}>
                <div style={{ fontSize: 11, color: "#4ade80", marginBottom: 4 }}>✓ Davet Bağlantısı Hazır</div>
                <div style={{ display: "flex", gap: 6 }}>
                  <input readOnly value={activeInviteUrl} className="input-dark" style={{ flex: 1, fontFamily: "monospace", fontSize: 11.5 }} />
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activeInviteUrl).catch(() => {});
                      flash("Link kopyalandı");
                    }}
                    className="btn-dark"
                    style={{ fontSize: 11.5 }}
                  >
                    Linki Kopyala
                  </button>
                </div>
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", paddingTop: 6, borderTop: "1px solid #26262a" }}>
              <button type="button" onClick={() => setShowInviteModal(false)} className="btn-dark">Kapat</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
