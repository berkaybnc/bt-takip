"use client";

import React, { useEffect, useState } from "react";
import { Organization } from "../types/api";
import { authFetch } from "../lib/authFetch";

interface ReleaseItem {
  id: string;
  label: string;
  fileName: string;
  available: boolean;
  version?: string | null;
  uploadedAtUtc?: string | null;
  sizeBytes: number;
  sha256?: string | null;
  downloadUrl: string;
}

interface ManifestResponse {
  version: string;
  items: ReleaseItem[];
}

export function DownloadAgentModal({
  apiBase,
  isSuperAdmin,
  defaultCustomerToken,
  orgs,
  onClose
}: {
  apiBase: string;
  isSuperAdmin: boolean;
  defaultCustomerToken?: string;
  orgs: Organization[];
  onClose: () => void;
}) {
  const [manifest, setManifest] = useState<ManifestResponse | null>(null);
  const [selectedToken, setSelectedToken] = useState(
    defaultCustomerToken || orgs[0]?.customerToken || ""
  );
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [uploadMsg, setUploadMsg] = useState("");
  const [uploadVersion, setUploadVersion] = useState("1.2.0");

  useEffect(() => {
    if (!selectedToken) {
      const next = defaultCustomerToken || orgs[0]?.customerToken || "";
      if (next) setSelectedToken(next);
    }
  }, [defaultCustomerToken, orgs, selectedToken]);

  const loadManifest = () => {
    fetch(`${apiBase}/api/downloads/manifest`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ManifestResponse | null) => {
        setManifest(data);
        if (data?.version) {
          const parts = data.version.split(".").map((n) => parseInt(n, 10));
          if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
            setUploadVersion(`${parts[0]}.${parts[1]}.${parts[2] + 1}`);
          }
        }
      })
      .catch(() => setManifest(null));
  };

  useEffect(() => {
    loadManifest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase]);

  const handleUpload = async (platformId: string, file: File | undefined) => {
    if (!file) return;
    setUploadingId(platformId);
    const chunkSize = 2 * 1024 * 1024; // 2 MB chunks (safe through Next.js & Cloudflare)
    const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));

    try {
      for (let i = 0; i < totalChunks; i++) {
        const start = i * chunkSize;
        const end = Math.min(file.size, start + chunkSize);
        const blob = file.slice(start, end);
        const pct = Math.round(((i + 1) / totalChunks) * 100);
        setUploadMsg(`${file.name} yükleniyor... %${pct} (${i + 1}/${totalChunks})`);

        const res = await authFetch(
          `${apiBase}/api/downloads/upload/${platformId}?chunkIndex=${i}&totalChunks=${totalChunks}&version=${encodeURIComponent(uploadVersion.trim() || "1.2.0")}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/octet-stream" },
            body: blob
          }
        );

        if (!res.ok) {
          setUploadMsg(`Yükleme başarısız oldu (Parça ${i + 1}/${totalChunks}, HTTP ${res.status}).`);
          return;
        }
      }

      setUploadMsg(`✓ ${file.name} başarıyla sunucuya yüklendi.`);
      loadManifest();
    } catch {
      setUploadMsg("Yükleme sırasında bağlantı hatası oluştu.");
    } finally {
      setUploadingId(null);
    }
  };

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
      <div className="card" style={{ width: "100%", maxWidth: 620, padding: 22 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18 }}>Masaüstü Uygulaması &amp; Ajan İndir</h2>
            <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
              Sürüm {manifest?.version ?? "1.1.0"} • Windows, macOS ve Linux
            </div>
          </div>
          <button onClick={onClose} className="btn-dark">✕</button>
        </div>

        {/* Organization Token selector for auto-embedded agent-config.json */}
        <div style={{ marginBottom: 14, padding: 12, background: "#141417", border: "1px solid #27272a", borderRadius: 8 }}>
          <div style={{ fontSize: 12, color: "#a1a1aa", marginBottom: 6 }}>
            Firma Seçimi — İndirilen ZIP paketinin içine <code>agent-config.json</code> otomatik olarak gömülür
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            {isSuperAdmin && orgs.length > 0 ? (
              <select
                value={selectedToken}
                onChange={(e) => setSelectedToken(e.target.value)}
                className="input-dark"
                style={{ flex: 1 }}
              >
                <option value="">-- Firma seçin (Atanmamış) --</option>
                {orgs.map((o) => (
                  <option key={o.id} value={o.customerToken}>
                    {o.name} ({o.customerToken})
                  </option>
                ))}
              </select>
            ) : (
              <input
                value={selectedToken}
                onChange={(e) => setSelectedToken(e.target.value)}
                readOnly={!isSuperAdmin && Boolean(defaultCustomerToken)}
                placeholder="Kurum Token"
                className="input-dark"
                style={{ flex: 1 }}
              />
            )}
            <a
              href={`${apiBase}/api/downloads/config?token=${encodeURIComponent(selectedToken)}`}
              className="btn-dark"
              style={{ textDecoration: "none", whiteSpace: "nowrap" }}
            >
              ⬇ Config İndir
            </a>
          </div>
        </div>

        {uploadMsg && (
          <div style={{ marginBottom: 10, padding: "8px 10px", borderRadius: 6, background: "#1e293b", color: "#93c5fd", fontSize: 12 }}>
            {uploadMsg}
          </div>
        )}

        {isSuperAdmin && (
          <div style={{ marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "8px 12px", background: "#141417", border: "1px solid #27272a", borderRadius: 8 }}>
            <span style={{ fontSize: 12, color: "#a1a1aa" }}>Yüklenecek Paket Sürüm Etiketi:</span>
            <input
              value={uploadVersion}
              onChange={(e) => setUploadVersion(e.target.value)}
              placeholder="1.2.0"
              className="input-dark"
              style={{ width: 110, textAlign: "center", fontWeight: 600 }}
            />
          </div>
        )}

        {/* Platform Release List */}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {(manifest?.items ?? []).map((item) => (
            <div
              key={item.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
                padding: "10px 12px",
                background: "#161618",
                border: "1px solid #27272a",
                borderRadius: 8
              }}
            >
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: "#fafafa" }}>{item.label}</span>
                  {item.available && (
                    <span style={{ padding: "1px 7px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: item.version === manifest?.version ? "#14532d" : "#78350f", color: item.version === manifest?.version ? "#86efac" : "#fde68a" }}>
                      v{item.version || "1.0.0"}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: 11, color: "#71717a", fontFamily: "monospace", marginTop: 2 }}>
                  {item.fileName}{" "}
                  {item.available
                    ? `• ${(item.sizeBytes / (1024 * 1024)).toFixed(1)} MB${item.uploadedAtUtc ? ` • ${new Date(item.uploadedAtUtc).toLocaleString("tr-TR")}` : ""}`
                    : "• Henüz yüklenmedi"}
                </div>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                {item.available && (
                  <a
                    href={`${apiBase}${item.downloadUrl}${selectedToken ? `?token=${encodeURIComponent(selectedToken)}` : ""}`}
                    className="btn-accent"
                    style={{ textDecoration: "none" }}
                  >
                    ⬇ İndir
                  </a>
                )}
                {isSuperAdmin && (
                  <label className="btn-dark" style={{ cursor: "pointer" }}>
                    {uploadingId === item.id ? "Yükleniyor..." : "⬆ Yükle"}
                    <input
                      type="file"
                      style={{ display: "none" }}
                      onChange={(e) => handleUpload(item.id, e.target.files?.[0])}
                    />
                  </label>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
