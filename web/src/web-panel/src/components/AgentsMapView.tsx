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
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState<"all" | "online" | "offline">("all");
  const [countryFilter, setCountryFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [mapTheme, setMapTheme] = useState<"light" | "dark">("light");

  const hasCoords = (d: DeviceSummary) =>
    Boolean(
      d.location &&
        Number.isFinite(d.location.latitude) &&
        Number.isFinite(d.location.longitude) &&
        (d.location.latitude !== 0 || d.location.longitude !== 0)
    );

  const countries = useMemo(
    () => [...new Set(devices.map((d) => d.location?.country).filter(Boolean))] as string[],
    [devices]
  );

  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      if (filterStatus === "online" && !d.isOnline) return false;
      if (filterStatus === "offline" && d.isOnline) return false;
      if (countryFilter !== "all" && (d.location?.country || "") !== countryFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${d.hostname} ${d.activeUser} ${d.companyName ?? ""} ${d.location?.city ?? ""} ${d.location?.region ?? ""} ${d.location?.country ?? ""} ${d.location?.publicIp ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [devices, filterStatus, countryFilter, search]);

  const locatedDevices = useMemo(() => filteredDevices.filter(hasCoords), [filteredDevices]);

  const totalCount = devices.length;
  const locatedTotal = devices.filter(hasCoords).length;
  const onlineTotal = devices.filter((d) => d.isOnline).length;
  const offlineTotal = totalCount - onlineTotal;
  const unlocatedTotal = totalCount - locatedTotal;

  // Initialize Leaflet OSM map once
  useEffect(() => {
    let mounted = true;
    const init = async () => {
      if (!mapContainerRef.current || mapRef.current) return;
      const leaflet = (await import("leaflet")).default;
      if (!mounted || !mapContainerRef.current) return;

      const mapInstance = leaflet.map(mapContainerRef.current, {
        center: [39.0, 35.0],
        zoom: 5,
        zoomControl: true
      });

      const url =
        mapTheme === "light"
          ? "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
          : "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";

      tileLayerRef.current = leaflet
        .tileLayer(url, {
          attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
          subdomains: "abcd",
          maxZoom: 19
        })
        .addTo(mapInstance);

      markerLayerRef.current = leaflet.layerGroup().addTo(mapInstance);
      mapRef.current = mapInstance;
    };

    init();

    return () => {
      mounted = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        tileLayerRef.current = null;
        markerLayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch tile layer theme without destroying map
  useEffect(() => {
    const updateTiles = async () => {
      if (!mapRef.current) return;
      const leaflet = (await import("leaflet")).default;
      if (tileLayerRef.current) {
        mapRef.current.removeLayer(tileLayerRef.current);
      }
      const url =
        mapTheme === "light"
          ? "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
          : "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
      tileLayerRef.current = leaflet
        .tileLayer(url, {
          attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
          subdomains: "abcd",
          maxZoom: 19
        })
        .addTo(mapRef.current);
    };
    updateTiles();
  }, [mapTheme]);

  // Render markers
  useEffect(() => {
    let active = true;
    const renderMarkers = async () => {
      if (!mapRef.current || !markerLayerRef.current) return;
      const leaflet = (await import("leaflet")).default;
      if (!active || !mapRef.current || !markerLayerRef.current) return;

      markerLayerRef.current.clearLayers();
      const bounds: [number, number][] = [];

      locatedDevices.forEach((d) => {
        const loc = d.location!;
        const coords: [number, number] = [loc.latitude, loc.longitude];
        bounds.push(coords);

        const isCrit = d.cpuUsagePercent >= 85 || d.ramUsagePercent >= 85 || d.diskUsagePercent >= 85;
        const fillColor = isCrit ? "#ef4444" : d.isOnline ? "#22c55e" : "#71717a";

        const marker = leaflet.circleMarker(coords, {
          radius: selectedId === d.deviceId ? 11 : 8,
          fillColor,
          color: "#ffffff",
          weight: 2,
          opacity: 1,
          fillOpacity: 0.92
        });

        marker.bindPopup(`
          <div style="font-family:system-ui,-apple-system,sans-serif;min-width:200px;color:#111827;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
              <strong style="font-size:13.5px;">${escapeHtml(d.hostname)}</strong>
              <span style="font-size:11px;font-weight:700;color:${d.isOnline ? "#15803d" : "#6b7280"};">
                ${d.isOnline ? "● Çevrimiçi" : "○ Çevrimdışı"}
              </span>
            </div>
            <div style="font-size:12px;color:#374151;line-height:1.5;">
              <div><strong>Kullanıcı:</strong> ${escapeHtml(d.activeUser)}</div>
              <div><strong>Konum:</strong> ${escapeHtml([loc.city, loc.region, loc.country].filter(Boolean).join(", "))}</div>
              <div><strong>Public IP:</strong> <code>${escapeHtml(loc.publicIp)}</code></div>
              ${loc.isp ? `<div><strong>ISS:</strong> ${escapeHtml(loc.isp)}</div>` : ""}
            </div>
          </div>
        `);
        marker.on("click", () => setSelectedId(d.deviceId));
        marker.addTo(markerLayerRef.current!);
      });

      if (bounds.length === 1) {
        mapRef.current.setView(bounds[0], 10);
      } else if (bounds.length > 1) {
        mapRef.current.fitBounds(bounds, { padding: [45, 45], maxZoom: 11 });
      }
    };

    const t = setTimeout(renderMarkers, 120);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [locatedDevices, selectedId]);

  const focusDevice = (d: DeviceSummary) => {
    setSelectedId(d.deviceId);
    if (d.location && mapRef.current) {
      mapRef.current.flyTo([d.location.latitude, d.location.longitude], 11, { duration: 0.6 });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ fontSize: 11, color: "#71717a" }}>Ajanlar &gt; Ajan Haritası</div>
        <h1 style={{ margin: "2px 0", fontSize: 20, fontWeight: 700, color: "#fafafa" }}>Ajan Konumları</h1>
        <div style={{ fontSize: 12, color: "#a1a1aa" }}>Ajan coğrafi konumlarını ve bağlantı detaylarını görüntüleyin</div>
      </div>

      {/* 5 Top KPI Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 10 }}>
        <MapKpi icon="🌐" iconColor="#60a5fa" label="Toplam Ajan" value={totalCount} />
        <MapKpi icon="📍" iconColor="#4ade80" label="Konumlu" value={locatedTotal} />
        <MapKpi icon="●" iconColor="#22c55e" label="Çevrimiçi" value={onlineTotal} />
        <MapKpi icon="○" iconColor="#71717a" label="Çevrimdışı" value={offlineTotal} />
        <MapKpi icon="⚠" iconColor="#f97316" label="Konumsuz" value={unlocatedTotal} />
      </div>

      {/* Filter Bar */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Bilgisayar adı, şehir, IP ara..."
            className="input-dark"
            style={{ width: 240 }}
          />
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as "all" | "online" | "offline")}
            className="input-dark"
          >
            <option value="all">Tüm Durumlar</option>
            <option value="online">Çevrimiçi</option>
            <option value="offline">Çevrimdışı</option>
          </select>
          <select value={countryFilter} onChange={(e) => setCountryFilter(e.target.value)} className="input-dark">
            <option value="all">Tüm Ülkeler</option>
            {countries.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => setMapTheme((t) => (t === "light" ? "dark" : "light"))}
            className="btn-dark"
            style={{ fontSize: 12 }}
          >
            {mapTheme === "light" ? "🌙 Koyu Harita" : "☀ Açık Harita"}
          </button>
          <button onClick={onOpenSettings} className="btn-dark" style={{ fontSize: 12 }}>
            ⚙ Konum Ayarları
          </button>
        </div>
      </div>

      {/* Legend Strip */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 11.5, color: "#a1a1aa", padding: "0 2px" }}>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
          <span>Açıklama:</span>
          <span><span style={{ color: "#22c55e" }}>●</span> Çevrimiçi</span>
          <span><span style={{ color: "#71717a" }}>●</span> Çevrimdışı</span>
          <span><span style={{ color: "#f97316" }}>●</span> Konumsuz</span>
          <span><span style={{ color: "#ef4444" }}>●</span> Kritik</span>
        </div>
        <span>{filteredDevices.length} toplam ajan</span>
      </div>

      {/* Full-Width OpenStreetMap (Leaflet) */}
      <div className="card" style={{ overflow: "hidden", position: "relative" }}>
        <div ref={mapContainerRef} style={{ width: "100%", height: 390, background: mapTheme === "light" ? "#f4f4f5" : "#09090b" }} />
      </div>

      {/* Full-Width Location Table */}
      <div className="card" style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr style={{ textAlign: "left", borderBottom: "1px solid #2a2a2e", color: "#71717a", fontSize: 11.5 }}>
              <th style={{ padding: "9px 10px" }}>Bilgisayar Adı</th>
              <th style={{ padding: "9px 10px" }}>Durum</th>
              <th style={{ padding: "9px 10px" }}>Kullanıcı Adı</th>
              <th style={{ padding: "9px 10px" }}>Şehir</th>
              <th style={{ padding: "9px 10px" }}>Bölge</th>
              <th style={{ padding: "9px 10px" }}>Ülke</th>
              <th style={{ padding: "9px 10px" }}>Koordinatlar</th>
              <th style={{ padding: "9px 10px" }}>Kaynak</th>
              <th style={{ padding: "9px 10px" }}>Public IP</th>
              <th style={{ padding: "9px 10px" }}>Son Güncelleme</th>
              <th style={{ padding: "9px 10px", textAlign: "right" }}>İşlem</th>
            </tr>
          </thead>
          <tbody>
            {filteredDevices.length === 0 ? (
              <tr>
                <td colSpan={11} style={{ padding: 24, textAlign: "center", color: "#71717a" }}>
                  Kriterlere uygun ajan bulunamadı.
                </td>
              </tr>
            ) : (
              filteredDevices.map((d) => {
                const loc = d.location;
                const isSel = selectedId === d.deviceId;
                return (
                  <tr
                    key={d.deviceId}
                    onClick={() => focusDevice(d)}
                    style={{
                      borderBottom: "1px solid #242429",
                      cursor: "pointer",
                      background: isSel ? "rgba(37, 99, 235, 0.12)" : "transparent"
                    }}
                  >
                    <td style={{ padding: "9px 10px", fontWeight: 600, color: "#fafafa" }}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectAgent(d);
                        }}
                        style={{ background: "none", border: "none", color: "#60a5fa", cursor: "pointer", padding: 0, fontWeight: 600 }}
                      >
                        {d.hostname}
                      </button>
                    </td>
                    <td style={{ padding: "9px 10px", whiteSpace: "nowrap" }}>
                      <span style={{ color: d.isOnline ? "#4ade80" : "#a1a1aa", fontWeight: 600 }}>
                        {d.isOnline ? "● Çevrimiçi" : "○ Çevrimdışı"}
                      </span>
                    </td>
                    <td style={{ padding: "9px 10px", color: "#d4d4d8" }}>{d.activeUser || "-"}</td>
                    <td style={{ padding: "9px 10px", color: "#e4e4e7" }}>{loc?.city || "-"}</td>
                    <td style={{ padding: "9px 10px", color: "#a1a1aa" }}>{loc?.region || "-"}</td>
                    <td style={{ padding: "9px 10px", color: "#a1a1aa" }}>{loc?.country || "-"}</td>
                    <td style={{ padding: "9px 10px", fontFamily: "monospace", color: "#d4d4d8" }}>
                      {loc ? `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}` : "-"}
                    </td>
                    <td style={{ padding: "9px 10px", color: "#a1a1aa" }}>{loc ? "IP" : "-"}</td>
                    <td style={{ padding: "9px 10px", fontFamily: "monospace", color: "#60a5fa" }}>{loc?.publicIp || "-"}</td>
                    <td style={{ padding: "9px 10px", color: "#71717a", whiteSpace: "nowrap" }}>
                      {loc ? new Date(loc.resolvedAtUtc).toLocaleString("tr-TR") : "-"}
                    </td>
                    <td style={{ padding: "9px 10px", textAlign: "right" }}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoteConnect(d.remoteId, d.hostname);
                        }}
                        className="btn-dark"
                        style={{ fontSize: 11, padding: "3px 8px" }}
                      >
                        📡 RustDesk
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MapKpi({ icon, iconColor, label, value }: { icon: string; iconColor: string; label: string; value: number }) {
  return (
    <div className="card" style={{ padding: "11px 14px", display: "flex", alignItems: "center", gap: 10 }}>
      <span style={{ color: iconColor, fontSize: 15 }}>{icon}</span>
      <div>
        <div style={{ fontSize: 11, color: "#a1a1aa" }}>{label}</div>
        <div style={{ fontSize: 17, fontWeight: 700, color: "#fafafa", lineHeight: 1.1 }}>{value}</div>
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
