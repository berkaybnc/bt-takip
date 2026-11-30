"use client";

import React from "react";

export interface DonutSegment {
  label: string;
  value: number;
  color: string;
}

export function DonutChart({
  segments,
  size = 128,
  strokeWidth = 20,
  emptyLabel = "Veri yok"
}: {
  segments: DonutSegment[];
  size?: number;
  strokeWidth?: number;
  emptyLabel?: string;
}) {
  const total = segments.reduce((acc, s) => acc + s.value, 0);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  if (total === 0) {
    return (
      <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: size, color: "#71717a", fontSize: 13 }}>
        {emptyLabel}
      </div>
    );
  }

  let cumulative = 0;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap" }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: "rotate(-90deg)", flexShrink: 0 }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#27272a"
          strokeWidth={strokeWidth}
        />
        {segments
          .filter((s) => s.value > 0)
          .map((seg) => {
            const fraction = seg.value / total;
            const dash = fraction * circumference;
            const gap = circumference - dash;
            const offset = -cumulative * circumference;
            cumulative += fraction;
            return (
              <circle
                key={seg.label}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dash} ${gap}`}
                strokeDashoffset={offset}
              />
            );
          })}
      </svg>

      <div style={{ flex: 1, minWidth: 130, display: "flex", flexDirection: "column", gap: 10 }}>
        {segments.map((seg) => {
          const pct = Math.round((seg.value / total) * 100);
          return (
            <div key={seg.label} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13 }}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, color: "#d4d4d8" }}>
                <span style={{ width: 8, height: 8, borderRadius: "50%", background: seg.color, display: "inline-block" }} />
                {seg.label}
              </span>
              <span>
                <strong style={{ color: "#fff", marginRight: 6 }}>{seg.value}</strong>
                <span style={{ color: "#71717a", fontSize: 12 }}>{pct}%</span>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function HorizontalBarList({
  items,
  maxVal = 100,
  barColor = "#2563eb",
  showPercentAxis = false
}: {
  items: { label: string; value: number; color?: string }[];
  maxVal?: number;
  barColor?: string;
  showPercentAxis?: boolean;
}) {
  const safeMax = Math.max(maxVal, ...items.map((i) => i.value), 1);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {items.map((item) => {
        const widthPct = Math.min(100, Math.round((item.value / safeMax) * 100));
        return (
          <div key={item.label} style={{ display: "grid", gridTemplateColumns: "110px 1fr", alignItems: "center", gap: 10 }}>
            <span
              title={item.label}
              style={{
                fontSize: 12,
                color: "#a1a1aa",
                textAlign: "right",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {item.label}
            </span>
            <div style={{ height: 14, background: "#141417", borderRadius: 4, overflow: "hidden", position: "relative" }}>
              <div
                style={{
                  width: `${widthPct}%`,
                  height: "100%",
                  background: item.color || barColor,
                  borderRadius: 4,
                  transition: "width 0.3s ease"
                }}
              />
            </div>
          </div>
        );
      })}
      {showPercentAxis && (
        <div style={{ display: "grid", gridTemplateColumns: "110px 1fr", gap: 10, marginTop: 2 }}>
          <span />
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "#71717a" }}>
            <span>0</span>
            <span>25</span>
            <span>50</span>
            <span>75</span>
            <span>100</span>
          </div>
        </div>
      )}
    </div>
  );
}

export interface ActivityPoint {
  timestampUtc: string;
  onlineCount: number;
  totalCount: number;
}

export function AgentActivityChart({ history }: { history: ActivityPoint[] }) {
  if (history.length === 0) {
    return (
      <div style={{ height: 175, display: "flex", alignItems: "center", justifyContent: "center", color: "#71717a", fontSize: 13 }}>
        Henüz gerçek ajan aktivite verisi kaydedilmedi.
      </div>
    );
  }

  const maxY = Math.max(1, ...history.map((p) => Math.max(p.onlineCount, p.totalCount)));
  const width = 900;
  const height = 160;
  const padX = 28;
  const padY = 16;

  const coords = history.map((p, idx) => {
    const x =
      history.length === 1
        ? width / 2
        : padX + (idx / (history.length - 1)) * (width - padX * 2);
    const y = height - padY - (p.onlineCount / maxY) * (height - padY * 2);
    return { x, y, label: new Date(p.timestampUtc).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) };
  });

  const linePath = coords.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].x} ${height - padY} L ${coords[0].x} ${height - padY} Z`
      : "";

  const step = Math.max(1, Math.floor(coords.length / 8));
  const tickLabels = coords.filter((_, idx) => idx % step === 0 || idx === coords.length - 1);

  return (
    <div>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: 175, display: "block" }}>
        {[0, 0.25, 0.5, 0.75, 1].map((r) => {
          const y = padY + r * (height - padY * 2);
          return <line key={r} x1={padX} y1={y} x2={width - padX} y2={y} stroke="#27272a" strokeDasharray="3 3" />;
        })}
        {areaPath && <path d={areaPath} fill="rgba(37, 99, 235, 0.18)" />}
        {coords.length > 1 ? (
          <path d={linePath} fill="none" stroke="#2563eb" strokeWidth="2.2" />
        ) : (
          <circle cx={coords[0].x} cy={coords[0].y} r={5} fill="#2563eb" />
        )}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", padding: "0 20px", fontSize: 11, color: "#71717a" }}>
        {tickLabels.map((t, i) => (
          <span key={i}>{t.label}</span>
        ))}
      </div>
    </div>
  );
}
