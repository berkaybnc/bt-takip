"use client";

import React, { useMemo, useState } from "react";
import { DeviceSummary, RemoteSession } from "../types/api";

export function DeskDevicesView({
  devices,
  sessions,
  onSelectAgent,
  onRemoteConnect
}: {
  devices: DeviceSummary[];
  sessions: RemoteSession[];
  onSelectAgent: (device: DeviceSummary) => void;
  onRemoteConnect: (remoteId: string, hostname: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [onlyOnline, setOnlyOnline] = useState(false);
  const [copiedId, setCopiedId] = useState("");

  const filtered = useMemo(() => {
    return devices.filter((d) => {
      if (onlyOnline && !d.isOnline) return false;
      if (query.trim()) {
        const q = query.trim().toLowerCase();
        const hay = `${d.hostname} ${d.remoteId} ${d.activeUser} ${d.companyName ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [devices, query, onlyOnline]);

  const copyRemoteId = (id: string) => {
    const clean = id.replace(/\s+/g, "");
    navigator.clipboard?.writeText(clean).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(""), 2000);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", flexWrap: "wrap", gap: 10 }}>
        <div>
          <div style={{ fontSize: 11, color: "#71717a" }}>Kontrol Paneli / Uzak Masaüstü</div>
          <h1 style={{ margin: "2px 0", fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Desk Cihazlar (RustDesk)</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa" }}>
            Tek tıkla RustDesk üzerinden uzak bağlantı başlatın • {devices.filter((d) => d.isOnline).length} çevrimiçi cihaz
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cihaz, RustDesk ID veya firma ara..."
            className="input-dark"
            style={{ width: 240 }}
          />
          <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#a1a1aa", cursor: "pointer" }}>
            <input type="checkbox" checked={onlyOnline} onChange={(e) => setOnlyOnline(e.target.checked)} style={{ accentColor: "#22c55e" }} />
            Sadece Çevrimiçi
          </label>
        </div>
      </div>

      {/* Cards Grid */}
      {filtered.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: "center", color: "#71717a", fontSize: 13 }}>
          Bağlantıya uygun cihaz bulunamadı.
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 12 }}>
          {filtered.map((d) => (
            <div key={d.deviceId} className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                <div>
                  <button
                    onClick={() => onSelectAgent(d)}
                    style={{ background: "none", border: "none", color: "#fafafa", fontWeight: 700, fontSize: 15, cursor: "pointer", padding: 0 }}
                  >
                    {d.hostname}
                  </button>
                  <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
                    🏢 {d.companyName || "Atanmamış"} • 👤 {d.activeUser}
                  </div>
                </div>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: "3px 8px",
                    borderRadius: 999,
                    background: d.isOnline ? "#14532d" : "#450a0a",
                    color: d.isOnline ? "#4ade80" : "#f87171"
                  }}
                >
                  {d.isOnline ? "● Çevrimiçi" : "● Çevrimdışı"}
                </span>
              </div>

              <div
                style={{
                  background: "#141417",
                  border: "1px solid #27272a",
                  borderRadius: 8,
                  padding: "8px 12px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}
              >
                <div>
                  <div style={{ fontSize: 10, color: "#71717a" }}>RustDesk ID</div>
                  <div style={{ fontSize: 15, fontWeight: 700, fontFamily: "monospace", color: "#60a5fa" }}>{d.remoteId}</div>
                </div>
                <button
                  onClick={() => copyRemoteId(d.remoteId)}
                  className="btn-dark"
                  style={{ fontSize: 11, padding: "5px 9px" }}
                >
                  {copiedId === d.remoteId ? "✓ Kopyalandı" : "Kopyala"}
                </button>
              </div>

              <div style={{ display: "flex", gap: 8 }}>
                <button
                  onClick={() => onRemoteConnect(d.remoteId, d.hostname)}
                  className="btn-accent"
                  style={{ flex: 1, fontWeight: 600 }}
                >
                  📡 RustDesk Bağlan
                </button>
                <button onClick={() => onSelectAgent(d)} className="btn-dark">
                  Detay
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Active/Recent Sessions */}
      {sessions.length > 0 && (
        <div className="card" style={{ padding: 16 }}>
          <h3 style={{ margin: "0 0 10px", fontSize: 14 }}>Son Uzak Bağlantı Oturumları ({sessions.length})</h3>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
            <thead>
              <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a" }}>
                <th style={{ padding: 8 }}>Oturum</th>
                <th style={{ padding: 8 }}>Hedef ID</th>
                <th style={{ padding: 8 }}>Teknisyen</th>
                <th style={{ padding: 8 }}>Durum</th>
                <th style={{ padding: 8 }}>Başlangıç</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.sessionId} style={{ borderBottom: "1px solid #242429" }}>
                  <td style={{ padding: 8, fontFamily: "monospace" }}>{s.sessionId}</td>
                  <td style={{ padding: 8, fontFamily: "monospace", color: "#60a5fa" }}>{s.hostRemoteId}</td>
                  <td style={{ padding: 8 }}>{s.requesterName}</td>
                  <td style={{ padding: 8, color: "#4ade80" }}>{s.status}</td>
                  <td style={{ padding: 8, color: "#a1a1aa" }}>{new Date(s.startedAtUtc).toLocaleString("tr-TR")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
