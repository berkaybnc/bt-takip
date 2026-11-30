"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import type L from "leaflet";
import "leaflet/dist/leaflet.css";
import { DeviceSummary } from "../types/api";

export function AgentsMapView({
  devices,
  onSelectAgent,
  onRemoteConnect,
  onOpenSettings
}: {
  devices: DeviceSummary[];
  onSelectAgent: (device: DeviceSummary) => void;
  onRemoteConnect: (remoteId: string, hostname: string) => void;
  onOpenSettings: () => void;
}) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"all" | "online" | "offline">("all");
  const [search, setSearch] = useState("");

  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      if (filterStatus === "online" && !d.isOnline) return false;
      if (filterStatus === "offline" && d.isOnline) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${d.hostname} ${d.activeUser} ${d.companyName ?? ""} ${d.location?.city ?? ""} ${d.location?.region ?? ""} ${d.location?.publicIp ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [devices, filterStatus, search]);

  const locatedDevices = useMemo(
    () =>
      filteredDevices.filter(
        (d) =>
          d.location &&
          Number.isFinite(d.location.latitude) &&
          Number.isFinite(d.location.longitude) &&
          (d.location.latitude !== 0 || d.location.longitude !== 0)
      ),
    [filteredDevices]
  );

  // Initialize Leaflet map once on client
  useEffect(() => {
    let mounted = true;
    let mapInstance: L.Map | null = null;

    const init = async () => {
      if (!mapContainerRef.current || mapRef.current) return;
      const leaflet = (await import("leaflet")).default;
      if (!mounted || !mapContainerRef.current) return;

      mapInstance = leaflet.map(mapContainerRef.current, {
        center: [39.0, 35.0],
        zoom: 6,
        zoomControl: true
      });

      leaflet
        .tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
          attribution: "&copy; OpenStreetMap &copy; CARTO",
          subdomains: "abcd",
          maxZoom: 19
        })
        .addTo(mapInstance);

      layerRef.current = leaflet.layerGroup().addTo(mapInstance);
      mapRef.current = mapInstance;
    };

    init();

    return () => {
      mounted = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
      }
    };
  }, []);

  // Update markers whenever locatedDevices changes
  useEffect(() => {
    let active = true;

    const renderMarkers = async () => {
      if (!mapRef.current || !layerRef.current) return;
      const leaflet = (await import("leaflet")).default;
      if (!active || !mapRef.current || !layerRef.current) return;

      layerRef.current.clearLayers();

      const bounds: [number, number][] = [];

      locatedDevices.forEach((d) => {
        const loc = d.location!;
        const coords: [number, number] = [loc.latitude, loc.longitude];
        bounds.push(coords);

        const color = d.isOnline ? "#22c55e" : "#ef4444";
        const marker = leaflet.circleMarker(coords, {
          radius: selectedId === d.deviceId ? 11 : 8,
          fillColor: color,
          color: "#ffffff",
          weight: 2,
          opacity: 1,
          fillOpacity: 0.9
        });

        const popupHtml = `
          <div style="font-family:system-ui,-apple-system,sans-serif;min-width:210px;color:#111827;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <strong style="font-size:14px;">${escapeHtml(d.hostname)}</strong>
              <span style="font-size:11px;font-weight:700;color:${d.isOnline ? "#15803d" : "#b91c1c"};">
                ${d.isOnline ? "● Çevrimiçi" : "● Çevrimdışı"}
              </span>
            </div>
            <div style="font-size:12px;color:#374151;line-height:1.5;">
              <div><strong>Kullanıcı:</strong> ${escapeHtml(d.activeUser)}</div>
              <div><strong>Firma:</strong> ${escapeHtml(d.companyName || "Atanmamış")}</div>
              <div><strong>Konum:</strong> ${escapeHtml([loc.city, loc.region, loc.country].filter(Boolean).join(", "))}</div>
              <div><strong>Genel IP:</strong> <code>${escapeHtml(loc.publicIp)}</code></div>
              ${loc.isp ? `<div><strong>ISS:</strong> ${escapeHtml(loc.isp)}</div>` : ""}
            </div>
          </div>
        `;

        marker.bindPopup(popupHtml);
        marker.on("click", () => setSelectedId(d.deviceId));
        marker.addTo(layerRef.current!);
      });

      if (bounds.length === 1) {
        mapRef.current.setView(bounds[0], 11);
      } else if (bounds.length > 1) {
        mapRef.current.fitBounds(bounds, { padding: [50, 50], maxZoom: 12 });
      }
    };

    // Slight delay on first mount so Leaflet finishes initializing
    const t = setTimeout(renderMarkers, 120);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [locatedDevices, selectedId]);

  const focusDevice = (d: DeviceSummary) => {
    setSelectedId(d.deviceId);
    if (d.location && mapRef.current) {
      mapRef.current.flyTo([d.location.latitude, d.location.longitude], 12, { duration: 0.7 });
    }
  };

  const selectedDevice = devices.find((d) => d.deviceId === selectedId) ?? null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#fafafa" }}>Ajan Haritası</h1>
          <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 2 }}>
            Konumu tespit edilen <strong style={{ color: "#4ade80" }}>{locatedDevices.length}</strong> / {filteredDevices.length} cihaz haritada gösteriliyor
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cihaz, kullanıcı veya şehir ara..."
            className="input-dark"
            style={{ width: 220 }}
          />
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as "all" | "online" | "offline")}
            className="input-dark"
          >
            <option value="all">Tümü ({devices.length})</option>
            <option value="online">Çevrimiçi ({devices.filter((d) => d.isOnline).length})</option>
            <option value="offline">Çevrimdışı ({devices.filter((d) => !d.isOnline).length})</option>
          </select>
          <button onClick={onOpenSettings} className="btn-dark">
            ⚙ Konum Ayarları
          </button>
        </div>
      </div>

      {/* Map + Side Device List */}
      <div style={{ display: "grid", gridTemplateColumns: "1.65fr 1fr", gap: 14, alignItems: "start" }}>
        <div className="card" style={{ overflow: "hidden", position: "relative" }}>
          <div ref={mapContainerRef} style={{ width: "100%", height: 520, background: "#09090b" }} />
          {locatedDevices.length === 0 && (
            <div
              style={{
                position: "absolute",
                bottom: 14,
                left: 14,
                right: 14,
                background: "rgba(24, 24, 27, 0.92)",
                border: "1px solid #3f3f46",
                borderRadius: 8,
                padding: "10px 14px",
                fontSize: 12,
                color: "#d4d4d8",
                zIndex: 500
              }}
            >
              📍 Bağlı ajanların genel IP konumları sunucu tarafından otomatik çözülür. Cihazlar bir sonraki bağlantıda haritada otomatik belirecektir.
            </div>
          )}
        </div>

        <div className="card" style={{ padding: 14, maxHeight: 520, overflowY: "auto" }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: "#fafafa", marginBottom: 10 }}>
            Cihaz Konumları ({filteredDevices.length})
          </div>

          {filteredDevices.length === 0 ? (
            <div style={{ fontSize: 13, color: "#71717a", padding: "18px 0" }}>
              Filtreye uygun cihaz bulunamadı.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {filteredDevices.map((d) => {
                const isSel = selectedId === d.deviceId;
                return (
                  <div
                    key={d.deviceId}
                    onClick={() => focusDevice(d)}
                    style={{
                      padding: "10px 12px",
                      borderRadius: 8,
                      background: isSel ? "#27272c" : "#141417",
                      border: isSel ? "1px solid #e87a1e" : "1px solid #27272a",
                      cursor: "pointer"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                      <strong style={{ fontSize: 13, color: "#fafafa" }}>{d.hostname}</strong>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background: d.isOnline ? "#14532d" : "#450a0a",
                          color: d.isOnline ? "#4ade80" : "#f87171"
                        }}
                      >
                        {d.isOnline ? "● Çevrimiçi" : "● Çevrimdışı"}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: "#a1a1aa", marginTop: 4 }}>
                      👤 {d.activeUser} • 🏢 {d.companyName || "Atanmamış"}
                    </div>
                    <div style={{ fontSize: 12, color: d.location ? "#60a5fa" : "#71717a", marginTop: 3 }}>
                      {d.location
                        ? `📍 ${[d.location.city, d.location.region, d.location.country].filter(Boolean).join(", ")} (${d.location.publicIp})`
                        : "📍 Konum bekleniyor..."}
                    </div>
                    {isSel && (
                      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectAgent(d);
                          }}
                          className="btn-dark"
                          style={{ fontSize: 11, padding: "4px 9px" }}
                        >
                          Detay →
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoteConnect(d.remoteId, d.hostname);
                          }}
                          className="btn-accent"
                          style={{ fontSize: 11, padding: "4px 9px" }}
                        >
                          📡 RustDesk
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {selectedDevice?.location && (
            <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid #26262a", fontSize: 11, color: "#71717a" }}>
              Koordinat: <code style={{ color: "#e4e4e7" }}>{selectedDevice.location.latitude.toFixed(4)}, {selectedDevice.location.longitude.toFixed(4)}</code>
              {selectedDevice.location.isp ? ` • ISS: ${selectedDevice.location.isp}` : ""}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
