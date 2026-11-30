"use client";

import React, { useEffect, useState } from "react";
import { Organization } from "../types/api";

interface ReleaseItem {
  id: string;
  label: string;
  fileName: string;
  available: boolean;
  sizeBytes: number;
  downloadUrl: string;
}

interface ManifestResponse {
  version: string;
  items: ReleaseItem[];
}

export function DownloadAgentModal({
  apiBase,
  orgs,
  onClose
}: {
  apiBase: string;
  orgs: Organization[];
  onClose: () => void;
}) {
  const [manifest, setManifest] = useState<ManifestResponse | null>(null);
  const [selectedToken, setSelectedToken] = useState(orgs[0]?.customerToken || "");

  useEffect(() => {
    fetch(`${apiBase}/api/downloads/manifest`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setManifest(data))
      .catch(() => setManifest(null));
  }, [apiBase]);

  return (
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
      <div className="card" style={{ width: "100%", maxWidth: 560, padding: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Masaüstü Uygulaması &amp; Ajan İndir</h2>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
              Sürüm {manifest?.version ?? "1.1.0"} • Windows, macOS ve Linux
            </div>
          </div>
          <button onClick={onClose} className="btn-dark">✕</button>
        </div>

        {/* Organization Token selector for pre-configured agent-config.json */}
        <div style={{ marginBottom: 14, padding: 12, background: "#141417", border: "1px solid #27272a", borderRadius: 8 }}>
          <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>
            Önceden Yapılandırılmış Ayar Dosyası (`agent-config.json`)
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <input
              value={selectedToken}
              onChange={(e) => setSelectedToken(e.target.value)}
              placeholder="Kurum Token (opsiyonel)"
              className="input-dark"
              style={{ flex: 1 }}
            />
            <a
              href={`${apiBase}/api/downloads/config?token=${encodeURIComponent(selectedToken)}`}
              className="btn-dark"
              style={{ textDecoration: "none", whiteSpace: "nowrap" }}
            >
              ⬇ Config İndir
            </a>
          </div>
          <div style={{ fontSize: 11, color: "#71717a", marginTop: 6 }}>
            Bu dosyayı masaüstü uygulamasının yanına koyduğunuzda sunucu adresi ve token otomatik dolar.
          </div>
        </div>

        {/* Platform Release List */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {(manifest?.items ?? []).map((item) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                padding: "10px 12px",
                background: "#161618",
                border: "1px solid #27272a",
                borderRadius: 8
              }}
            >
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>{item.label}</div>
                <div style={{ fontSize: 11, color: "#71717a", fontFamily: "monospace" }}>
                  {item.fileName} {item.available ? `• ${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB` : "• Henüz yüklenmedi"}
                </div>
              </div>
              {item.available ? (
                <a href={`${apiBase}${item.downloadUrl}`} className="btn-accent" style={{ textDecoration: "none" }}>
                  ⬇ İndir
                </a>
              ) : (
                <span style={{ fontSize: 11, color: "#f59e0b" }}>Paket bekleniyor</span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
