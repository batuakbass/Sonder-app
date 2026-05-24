"use client";

import { m } from "framer-motion";
import type { BookDNA } from "@/store/useBookStore";

interface BookDnaRadarChartProps {
  dna: BookDNA;
  size?: number;
  className?: string;
  showLabels?: boolean;
  animated?: boolean;
}

// 2026-05 yeniden adlandırma — "Ruh Hali" → "Duygu Tonu" (atmosphere axis ile çakışmasın)
const AXES = [
  { key: "pacing",     label: "Tempo",        getValue: (d: BookDNA) => (Number(d.pacing) || 0) / 10 },
  { key: "mood",       label: "Duygu Tonu",   getValue: (d: BookDNA) => (Number(d.mood) || 0) / 10 },
  { key: "complexity", label: "Karmaşıklık",  getValue: (d: BookDNA) => (Number(d.complexity) || 0) / 10 },
  { key: "prose",      label: "Nesir Stili",  getValue: (d: BookDNA) => (Number(d.prose) || 0) / 10 },
  { key: "themes",     label: "Temalar",      getValue: (d: BookDNA) => Math.min((d.themes?.length ?? 0) / 3, 1) },
  { key: "genres",     label: "Türler",       getValue: (d: BookDNA) => Math.min((d.genres?.length ?? 0) / 3, 1) },
  { key: "atmosphere", label: "Atmosfer",     getValue: (d: BookDNA) => Math.min((d.atmosphere?.length ?? 0) / 3, 1) },
] as const;

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad - Math.PI / 2),
    y: cy + r * Math.sin(angleRad - Math.PI / 2),
  };
}

function buildPath(points: { x: number; y: number }[]): string {
  return (
    points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ") + " Z"
  );
}

export default function BookDnaRadarChart({
  dna,
  size = 200,
  className = "",
  showLabels = true,
  animated = true,
}: BookDnaRadarChartProps) {
  // DNA verisi yoksa boş placeholder göster
  if (!dna) {
    return (
      <div className={`relative flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
        <p className="font-sans text-[10px] text-text-tertiary tracking-wide">DNA verisi bekleniyor…</p>
      </div>
    );
  }

  const cx = size / 2;
  const cy = size / 2;
  const maxR = size / 2 - (showLabels ? 30 : 10);
  const gridLevels = [0.25, 0.5, 0.75, 1.0];
  const angleStep = (2 * Math.PI) / AXES.length;

  const gridRings = gridLevels.map((level) => {
    const pts = AXES.map((_, i) => polarToCartesian(cx, cy, maxR * level, i * angleStep));
    return buildPath(pts);
  });

  const axisLines = AXES.map((_, i) => {
    const end = polarToCartesian(cx, cy, maxR, i * angleStep);
    return { x1: cx, y1: cy, x2: end.x, y2: end.y };
  });

  const dataPoints = AXES.map((axis, i) => {
    const value = axis.getValue(dna);
    return polarToCartesian(cx, cy, maxR * value, i * angleStep);
  });

  const dataPath = buildPath(dataPoints);

  const labelPositions = AXES.map((axis, i) => {
    const pos = polarToCartesian(cx, cy, maxR + 18, i * angleStep);
    return { ...pos, label: axis.label, value: AXES[i].getValue(dna) };
  });

  return (
    <div className={`relative ${className}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {gridRings.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="currentColor"
            className="text-border"
            strokeWidth={i === gridRings.length - 1 ? 1 : 0.75}
            opacity={0.8}
          />
        ))}

        {axisLines.map((line, i) => (
          <line
            key={i}
            x1={line.x1} y1={line.y1}
            x2={line.x2} y2={line.y2}
            stroke="currentColor"
            className="text-border"
            strokeWidth={0.75}
            opacity={0.6}
          />
        ))}

        {animated ? (
          <m.path
            d={dataPath}
            fill="var(--accent-green)"
            fillOpacity={0.18}
            stroke="currentColor"
            className="text-accent-green"
            strokeWidth={1.5}
            strokeLinejoin="round"
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, type: "spring", stiffness: 120, damping: 18 }}
            style={{ transformOrigin: `${cx}px ${cy}px` }}
          />
        ) : (
          <path
            d={dataPath}
            fill="var(--accent-green)"
            fillOpacity={0.18}
            stroke="currentColor"
            className="text-accent-green"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        )}

        {dataPoints.map((pt, i) =>
          animated ? (
            <m.circle
              key={i}
              cx={pt.x} cy={pt.y} r={3}
              fill="currentColor"
              className="text-text-primary"
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.4 + i * 0.05, type: "spring", stiffness: 200 }}
            />
          ) : (
            <circle key={i} cx={pt.x} cy={pt.y} r={3} fill="#111827" />
          )
        )}

        <circle cx={cx} cy={cy} r={2} fill="currentColor" opacity={0.6} className="text-text-tertiary" />

        {showLabels &&
          labelPositions.map((pos, i) => {
            const pct = Math.round(pos.value * 100);
            return (
              <g key={i}>
                <text
                  x={pos.x}
                  y={pos.y - 3}
                  textAnchor="middle"
                  dominantBaseline="auto"
                  fontSize={7.5}
                  fill="currentColor"
                  fontFamily="var(--font-inter, sans-serif)"
                  letterSpacing="0.05em"
                  className="text-text-secondary"
                >
                  {pos.label.toUpperCase()}
                </text>
                <text
                  x={pos.x}
                  y={pos.y + 8}
                  textAnchor="middle"
                  dominantBaseline="auto"
                  fontSize={7}
                  fill={pos.value >= 0.7 ? "#111827" : "#9CA3AF"}
                  fontFamily="var(--font-inter, monospace)"
                >
                  {pct}%
                </text>
              </g>
            );
          })}
      </svg>
    </div>
  );
}
