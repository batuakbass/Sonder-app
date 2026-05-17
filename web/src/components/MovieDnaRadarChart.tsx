"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { m } from "framer-motion";
import type { MovieDNA } from "@/store/useMovieStore";

interface MovieDnaRadarChartProps {
  dna: MovieDNA;
  size?: number;
  className?: string;
  showLabels?: boolean;
  animated?: boolean;
}

const AXES_FULL = [
  { key: "pacing",             label: "Tempo",        short: "Tmp",  getValue: (d: MovieDNA) => (Number(d.pacing)             || 0) / 10, getRaw: (d: MovieDNA) => Number(d.pacing)             || 0 },
  { key: "mood",               label: "Ruh Hali",     short: "Mood", getValue: (d: MovieDNA) => (Number(d.mood)               || 0) / 10, getRaw: (d: MovieDNA) => Number(d.mood)               || 0 },
  { key: "complexity",         label: "Karmaşıklık",  short: "Krm",  getValue: (d: MovieDNA) => (Number(d.complexity)         || 0) / 10, getRaw: (d: MovieDNA) => Number(d.complexity)         || 0 },
  { key: "visuality",          label: "Görsellik",    short: "Görs", getValue: (d: MovieDNA) => (Number(d.visuality)          || 0) / 10, getRaw: (d: MovieDNA) => Number(d.visuality)          || 0 },
  { key: "dialogueDensity",    label: "Diyalog",      short: "Dlg",  getValue: (d: MovieDNA) => (Number(d.dialogueDensity   ?? 5)) / 10, getRaw: (d: MovieDNA) => Number(d.dialogueDensity   ?? 5) },
  { key: "narrativeLinearity", label: "Anlatı",       short: "Anl",  getValue: (d: MovieDNA) => (Number(d.narrativeLinearity ?? 5)) / 10, getRaw: (d: MovieDNA) => Number(d.narrativeLinearity ?? 5) },
  { key: "emotionalIntensity", label: "Duygu",        short: "Dyg",  getValue: (d: MovieDNA) => (Number(d.emotionalIntensity ?? 5)) / 10, getRaw: (d: MovieDNA) => Number(d.emotionalIntensity ?? 5) },
  { key: "realismLevel",       label: "Gerçekçilik",  short: "Grç",  getValue: (d: MovieDNA) => (Number(d.realismLevel      ?? 5)) / 10, getRaw: (d: MovieDNA) => Number(d.realismLevel      ?? 5) },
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

function isLegacyDna(dna: MovieDNA): boolean {
  return (
    dna.dialogueDensity === undefined ||
    dna.narrativeLinearity === undefined ||
    dna.emotionalIntensity === undefined ||
    dna.realismLevel === undefined
  );
}

export default function MovieDnaRadarChart({
  dna,
  size = 200,
  className = "",
  showLabels = true,
  animated = true,
}: MovieDnaRadarChartProps) {
  // DNA verisi yoksa boş placeholder göster
  if (!dna) {
    return (
      <div className={`relative flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
        <p className="font-sans text-[10px] text-[#9CA3AF] tracking-wide">DNA verisi bekleniyor…</p>
      </div>
    );
  }

  const legacy = isLegacyDna(dna);
  const AXES = AXES_FULL;

  // Mobile responsive: size prop kullanılır — parent DnaInsightCard veya caller boyutu belirler
  const cx = size / 2;
  const cy = size / 2;
  // 8 axis için label daha yakın olsun, margin artırılır
  const labelMargin = showLabels ? Math.max(24, size * 0.14) : 10;
  const maxR = size / 2 - labelMargin;
  const gridLevels = [0.25, 0.5, 0.75, 1.0];
  const angleStep = (2 * Math.PI) / AXES.length;

  // 8 axis'te label çakışmasını önlemek için küçük boyutlarda kısaltma kullan
  const useShortLabels = size <= 160;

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
    const pos = polarToCartesian(cx, cy, maxR + labelMargin * 0.7, i * angleStep);
    return {
      ...pos,
      label: useShortLabels ? axis.short : axis.label,
      fullLabel: axis.label,
      value: axis.getValue(dna),
      rawValue: axis.getRaw(dna),
    };
  });

  return (
    <div
      className={`relative ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label="DNA radar chart with 8 axes"
    >
      {/* Legacy DNA uyarı banner */}
      {legacy && showLabels && (
        <div
          className="absolute top-0 left-0 right-0 bg-amber-500/10 text-amber-200 text-xs px-2 py-1 rounded mb-2 text-center z-10"
          style={{ fontSize: 9, marginBottom: 4 }}
        >
          Eski DNA — yeniden analiz et 8 eksen için
        </div>
      )}
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="presentation"
      >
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
          <m.path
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
            <m.circle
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
            const rawVal = pos.rawValue;
            return (
              <g key={i}>
                <text
                  x={pos.x}
                  y={pos.y - 3}
                  textAnchor="middle"
                  dominantBaseline="auto"
                  fontSize={useShortLabels ? 7 : 7.5}
                  fill="#6B7280"
                  fontFamily="var(--font-inter, sans-serif)"
                  letterSpacing="0.04em"
                  aria-label={`${pos.fullLabel}: ${rawVal}/10`}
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
                  {rawVal}/10
                </text>
              </g>
            );
          })}
      </svg>
    </div>
  );
}
