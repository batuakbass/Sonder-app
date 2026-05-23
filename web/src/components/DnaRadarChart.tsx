"use client";

import { m } from "framer-motion";
import type { MusicDNA } from "@/store/useMusicStore";

interface DnaRadarChartProps {
  dna: MusicDNA;
  size?: number;
  className?: string;
  showLabels?: boolean;
  animated?: boolean;
}

// Radar'da gösterilecek 8 boyut
const AXES = [
  { key: "energy",     label: "Enerji",      getValue: (d: MusicDNA) => (Number(d.energy) || 0) / 10 },
  { key: "mood",       label: "Pozitiflik",   getValue: (d: MusicDNA) => (Number(d.mood) || 0) / 10 },
  { key: "complexity", label: "Karmaşıklık",  getValue: (d: MusicDNA) => (Number(d.complexity) || 0) / 10 },
  { key: "tempo",      label: "Tempo",        getValue: (d: MusicDNA) => {
    const map: Record<string, number> = { "very-slow": 0.1, slow: 0.3, mid: 0.5, uptempo: 0.75, fast: 1.0 };
    return map[d.tempo] ?? 0.5;
  }},
  { key: "vocal",      label: "Vokal",        getValue: (d: MusicDNA) => d.vocal === "no-vocal" ? 0.1 : 0.8 },
  { key: "texture",    label: "Doluluk",      getValue: (d: MusicDNA) => {
    const map: Record<string, number> = { sparse: 0.2, minimal: 0.3, layered: 0.6, dense: 0.8, "wall-of-sound": 1.0 };
    return map[d.texture] ?? 0.5;
  }},
  { key: "production", label: "Prodüksiyon",  getValue: (d: MusicDNA) => {
    const map: Record<string, number> = { "lo-fi": 0.2, vintage: 0.4, raw: 0.45, polished: 0.75, cinematic: 0.9, experimental: 0.6 };
    return map[d.production] ?? 0.5;
  }},
  { key: "atmosphere", label: "Atmosfer",     getValue: (d: MusicDNA) => Math.min((d.atmosphere?.length ?? 0) / 4, 1) },
] as const;

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad - Math.PI / 2),
    y: cy + r * Math.sin(angleRad - Math.PI / 2),
  };
}

function buildPath(points: { x: number; y: number }[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(" ") + " Z";
}

export default function DnaRadarChart({
  dna,
  size = 200,
  className = "",
  showLabels = true,
  animated = true,
}: DnaRadarChartProps) {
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
  const maxR = size / 2 - (showLabels ? 28 : 10);
  const gridLevels = [0.25, 0.5, 0.75, 1.0];
  const angleStep = (2 * Math.PI) / AXES.length;

  // Grid halkaları
  const gridRings = gridLevels.map((level) => {
    const pts = AXES.map((_, i) => polarToCartesian(cx, cy, maxR * level, i * angleStep));
    return buildPath(pts);
  });

  // Eksen çizgileri
  const axisLines = AXES.map((_, i) => {
    const end = polarToCartesian(cx, cy, maxR, i * angleStep);
    return { x1: cx, y1: cy, x2: end.x, y2: end.y };
  });

  // Veri noktaları
  const dataPoints = AXES.map((axis, i) => {
    const value = axis.getValue(dna);
    return polarToCartesian(cx, cy, maxR * value, i * angleStep);
  });

  const dataPath = buildPath(dataPoints);

  // Etiket pozisyonları
  const labelPositions = AXES.map((axis, i) => {
    const pos = polarToCartesian(cx, cy, maxR + 16, i * angleStep);
    return { ...pos, label: axis.label };
  });

  return (
    <div className={`relative ${className}`} style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {/* Arka plan grid halkaları */}
        {gridRings.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="currentColor"
            strokeWidth={i === gridRings.length - 1 ? 1 : 0.75}
            opacity={0.8}
            className="text-border"
          />
        ))}

        {/* Eksen çizgileri */}
        {axisLines.map((line, i) => (
          <line
            key={i}
            x1={line.x1} y1={line.y1}
            x2={line.x2} y2={line.y2}
            stroke="currentColor"
            strokeWidth={0.75}
            opacity={0.6}
            className="text-border-subtle"
          />
        ))}

        {/* DNA veri alanი */}
        {animated ? (
          <m.path
            d={dataPath}
            fill="var(--accent-green)"
            fillOpacity={0.18}
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            initial={{ opacity: 0, scale: 0.3 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.7, type: "spring", stiffness: 120, damping: 18 }}
            style={{ transformOrigin: `${cx}px ${cy}px` }}
            className="text-accent-green"
          />
        ) : (
          <path
            d={dataPath}
            fill="var(--accent-green)"
            fillOpacity={0.18}
            stroke="currentColor"
            strokeWidth={1.5}
            strokeLinejoin="round"
            className="text-accent-green"
          />
        )}

        {/* Veri noktaları */}
        {dataPoints.map((pt, i) => (
          animated ? (
            <m.circle
              key={i}
              cx={pt.x} cy={pt.y} r={3}
              fill="currentColor"
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.4 + i * 0.05, type: "spring", stiffness: 200 }}
              className="text-text-primary"
            />
          ) : (
            <circle key={i} cx={pt.x} cy={pt.y} r={3} fill="currentColor" className="text-text-primary" />
          )
        ))}

        {/* Merkez nokta */}
        <circle cx={cx} cy={cy} r={2} fill="currentColor" opacity={0.6} className="text-text-tertiary" />

        {/* Etiketler */}
        {showLabels && labelPositions.map((pos, i) => {
          const value = AXES[i].getValue(dna);
          const pct = Math.round(value * 100);
          return (
            <g key={i}>
              <text
                x={pos.x}
                y={pos.y - 3}
                textAnchor="middle"
                dominantBaseline="auto"
                fontSize={8}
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
                fill={value >= 0.7 ? "currentColor" : "currentColor"}
                fontFamily="var(--font-inter, monospace)"
                className={value >= 0.7 ? "text-text-primary" : "text-text-tertiary"}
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
