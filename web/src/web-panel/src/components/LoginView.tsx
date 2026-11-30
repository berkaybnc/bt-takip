"use client";

import React, { useState } from "react";
import { AuthUser } from "../types/api";
import { setStoredToken } from "../lib/authFetch";

export function LoginView({
  apiBase,
  onLoginSuccess
}: {
  apiBase: string;
  onLoginSuccess: (user: AuthUser) => void;
}) {
  const [email, setEmail] = useState("admin@bttakip.local");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password })
      });
      if (!res.ok) {
        setError("E-posta veya şifre hatalı.");
        return;
      }
      const data = await res.json();
      setStoredToken(data.token);
      onLoginSuccess(data.user);
    } catch {
      setError("Backend API sunucusuna ulaşılamıyor.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ minHeight: "100vh", background: "#121214", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      <form onSubmit={handleSubmit} className="card" style={{ width: "100%", maxWidth: 400, padding: 28 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 20 }}>
          <div style={{ width: 36, height: 36, borderRadius: 8, background: "linear-gradient(135deg, #f97316, #ea580c)", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 800, fontSize: 16 }}>
            IT
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "#fafafa" }}>IT Platform</div>
            <div style={{ fontSize: 12, color: "#71717a" }}>Kurumsal BT Envanter &amp; Yönetim Paneli</div>
          </div>
        </div>

        <div style={{ marginBottom: 14 }}>
          <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>E-posta Adresi</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ornek@firma.com"
            className="input-dark"
            style={{ width: "100%" }}
            required
          />
        </div>

        <div style={{ marginBottom: 16 }}>
          <label style={{ display: "block", fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>Şifre</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="input-dark"
            style={{ width: "100%" }}
            required
          />
        </div>

        {error && (
          <div style={{ background: "#450a0a", border: "1px solid #ef4444", color: "#fca5a5", fontSize: 12, borderRadius: 8, padding: "8px 10px", marginBottom: 14 }}>
            {error}
          </div>
        )}

        <button type="submit" disabled={loading} className="btn-accent" style={{ width: "100%", padding: "10px 14px", fontSize: 14 }}>
          {loading ? "Giriş yapılıyor..." : "Giriş Yap"}
        </button>

        <div style={{ marginTop: 16, paddingTop: 14, borderTop: "1px solid #26262a", fontSize: 11.5, color: "#71717a", lineHeight: 1.5 }}>
          <strong>İlk Kurulum Süper Admin:</strong><br />
          E-posta: <code>admin@bttakip.local</code> • Şifre: <code>Admin123!</code><br />
          *(Firma sahipleri yalnızca kendi firmalarının cihazlarını görür.)*
        </div>
      </form>
    </div>
  );
}
