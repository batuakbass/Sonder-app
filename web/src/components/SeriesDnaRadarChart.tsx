"use client";

import { motion } from "framer-motion";
import type { SeriesDNA } from "@/store/useSeriesStore";

interface SeriesDnaRadarChartProps {
  dna: SeriesDNA;
  size?: number;
  className?: string;
  showLabels?: boolean;
  animated?: boolean;
}

const AXES = [
  { key: "pacing",        label: "Tempo",       getValue: (d: SeriesDNA) => (Number(d.pacing) || 0) / 10 },
  { key: "mood",          label: "Ruh Hali",    getValue: (d: SeriesDNA) => (Number(d.mood) || 0) / 10 },
  { key: "complexity",    label: "Karmaşıklık", getValue: (d: SeriesDNA) => (Number(d.complexity) || 0) / 10 },
  { key: "visuality",     label: "Görsellik",   getValue: (d: SeriesDNA) => (Number(d.visuality) || 0) / 10 },
  { key: "atmosphere",    label: "Atmosfer",    getValue: (d: SeriesDNA) => Math.min((d.atmosphere?.length ?? 0) / 3, 1) },
  { key: "themes",        label: "Temalar",     getValue: (d: SeriesDNA) => Math.min((d.themes?.length ?? 0) / 3, 1) },
  { key: "cinematography",label: "Sinema",      getValue: (d: SeriesDNA) => Math.min((d.cinematography?.length ?? 0) / 3, 1) },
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

export default function SeriesDnaRadarChart({
  dna,
  size = 200,
  className = "",
  showLabels = true,
  animated = true,
}: SeriesDnaRadarChartProps) {
  // DNA verisi yoksa boş placeholder göster
  if (!dna) {
    return (
      <div className={`relative flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
        <p className="font-sans text-[10px] text-[#9CA3AF] tracking-wide">DNA verisi bekleniyor…</p>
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
        {/* Grid rings */}
        {gridRings.map((d, i) => (
          <path
            key={i}
            d={d}
            fill="none"
            stroke="#E5E7EB"
            strokeWidth={i === gridRings.length - 1 ? 1 : 0.75}
            opacity={0.8}
          />
        ))}

        {/* Axis lines */}
        {axisLines.map((line, i) => (
          <line
            key={i}
            x1={line.x1} y1={line.y1}
            x2={line.x2} y2={line.y2}
            stroke="#E5E7EB"
            strokeWidth={0.75}
            opacity={0.6}
          />
        ))}

        {/* DNA data area */}
        {animated ? (
          <motion.path
            d={dataPath}
            fill="rgba(17,24,39,0.08)"
            stroke="#111827"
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
            fill="rgba(17,24,39,0.08)"
            stroke="#111827"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        )}

        {/* Data points */}
        {dataPoints.map((pt, i) =>
          animated ? (
            <motion.circle
              key={i}
              cx={pt.x} cy={pt.y} r={3}
              fill="#111827"
              initial={{ opacity: 0, scale: 0 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.4 + i * 0.05, type: "spring", stiffness: 200 }}
            />
          ) : (
            <circle key={i} cx={pt.x} cy={pt.y} r={3} fill="#111827" />
          )
        )}

        {/* Center dot */}
        <circle cx={cx} cy={cy} r={2} fill="#9CA3AF" opacity={0.6} />

        {/* Labels */}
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
                  fill="#6B7280"
                  fontFamily="var(--font-inter, sans-serif)"
                  letterSpacing="0.05em"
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
