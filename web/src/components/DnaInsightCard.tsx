"use client";

import type { MovieDNA } from "@/store/useMovieStore";
import type { SeriesDNA } from "@/store/useSeriesStore";
import MovieDnaRadarChart from "@/components/MovieDnaRadarChart";
import SeriesDnaRadarChart from "@/components/SeriesDnaRadarChart";
import TagCloud from "@/components/TagCloud";

// ─── Anchor verileri (calibration.ts DNA_ANCHORS'dan türetildi) ──────────────
type AxisKey =
  | "pacing"
  | "mood"
  | "complexity"
  | "visuality"
  | "dialogueDensity"
  | "narrativeLinearity"
  | "emotionalIntensity"
  | "realismLevel";

interface AnchorEntry {
  name: string;
  values: Record<AxisKey, number>;
}

const ANCHORS: AnchorEntry[] = [
  {
    name: "Tarkovsky/Stalker",
    values: {
      pacing: 1,
      mood: 3,
      complexity: 9,
      visuality: 10,
      dialogueDensity: 3,
      narrativeLinearity: 2,
      emotionalIntensity: 9,
      realismLevel: 6,
    },
  },
  {
    name: "Inception",
    values: {
      pacing: 7,
      mood: 4,
      complexity: 9,
      visuality: 9,
      dialogueDensity: 6,
      narrativeLinearity: 3,
      emotionalIntensity: 8,
      realismLevel: 4,
    },
  },
  {
    name: "Mad Max Fury Road",
    values: {
      pacing: 10,
      mood: 4,
      complexity: 3,
      visuality: 9,
      dialogueDensity: 2,
      narrativeLinearity: 7,
      emotionalIntensity: 7,
      realismLevel: 5,
    },
  },
];

const AXIS_LABELS: Record<AxisKey, string> = {
  pacing: "Tempo",
  mood: "Ruh Hali",
  complexity: "Karmaşıklık",
  visuality: "Görsellik",
  dialogueDensity: "Diyalog",
  narrativeLinearity: "Anlatı",
  emotionalIntensity: "Duygu",
  realismLevel: "Gerçekçilik",
};

const ALL_AXES: AxisKey[] = [
  "pacing",
  "mood",
  "complexity",
  "visuality",
  "dialogueDensity",
  "narrativeLinearity",
  "emotionalIntensity",
  "realismLevel",
];

function getAxisValue(dna: MovieDNA | SeriesDNA, axis: AxisKey): number {
  const val = dna[axis as keyof typeof dna];
  if (typeof val === "number") return val;
  // extended axes default
  if (
    axis === "dialogueDensity" ||
    axis === "narrativeLinearity" ||
    axis === "emotionalIntensity" ||
    axis === "realismLevel"
  ) {
    return 5;
  }
  return 0;
}

function findClosestAnchor(userValue: number, axis: AxisKey): { anchor: AnchorEntry; diff: number } {
  let closest = ANCHORS[0];
  let minDiff = Math.abs(userValue - ANCHORS[0].values[axis]);

  for (const anchor of ANCHORS) {
    const diff = Math.abs(userValue - anchor.values[axis]);
    if (diff < minDiff) {
      minDiff = diff;
      closest = anchor;
    }
  }
  return { anchor: closest, diff: minDiff };
}

function buildComparisonLine(dna: MovieDNA | SeriesDNA, axis: AxisKey): string {
  const userVal = getAxisValue(dna, axis);
  const axisLabel = AXIS_LABELS[axis];
  const { anchor, diff } = findClosestAnchor(userVal, axis);
  const anchorVal = anchor.values[axis];

  let relation: string;
  if (diff === 0) {
    relation = `${anchor.name} (${anchorVal}) ile aynı`;
  } else if (diff <= 1) {
    relation = `${anchor.name} (${anchorVal}) ile neredeyse aynı`;
  } else if (userVal > anchorVal) {
    relation = `${anchor.name} (${anchorVal}) üzerinde`;
  } else {
    relation = `${anchor.name} (${anchorVal}) altında`;
  }

  return `${axisLabel} ${userVal}/10 — ${relation}`;
}

// ─── Props ───────────────────────────────────────────────────────────────────
export interface DnaInsightCardProps {
  dna: MovieDNA | SeriesDNA;
  type: "movie" | "series";
  title?: string;
  compact?: boolean;
  theme?: "light" | "dark"; // default "light" (curator default)
}

// ─── Component ───────────────────────────────────────────────────────────────
export default function DnaInsightCard({
  dna,
  type,
  title,
  compact = false,
  theme = "light",
}: DnaInsightCardProps) {
  if (!dna) return null;

  const radarSize = compact ? 200 : 300;

  const atmosphere = dna.atmosphere || [];
  const themes = dna.themes || [];
  const cinematography = dna.cinematography || [];

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border p-3 ${
        theme === "dark"
          ? "bg-white/5 border-white/10 text-white/90"
          : "border-border bg-bg"
      }`}
    >
      {/* Header */}
      <div className="flex items-center gap-1.5">
        <span
          className={`font-sans text-[9px] tracking-[0.14em] uppercase flex-1 ${
            theme === "dark" ? "text-white/60" : "text-text-tertiary"
          }`}
        >
          {title || "DNA Analizi"}
        </span>
        <span
          className={`material-symbols-outlined ${theme === "dark" ? "text-white/60" : "text-text-tertiary"}`}
          style={{ fontSize: 14 }}
        >
          info
        </span>
      </div>

      {/* Radar */}
      <div className="flex justify-center">
        {type === "movie" ? (
          <MovieDnaRadarChart
            dna={dna as MovieDNA}
            size={radarSize}
            showLabels={true}
            animated={true}
          />
        ) : (
          <SeriesDnaRadarChart
            dna={dna as SeriesDNA}
            size={radarSize}
            showLabels={true}
            animated={true}
          />
        )}
      </div>

      {/* Anchor karşılaştırma paneli */}
      {!compact && (
        <details className="group">
          <summary
            className={`cursor-pointer list-none flex items-center gap-1.5 transition-colors select-none ${
              theme === "dark"
                ? "text-white/60 hover:text-white/90"
                : "text-text-secondary hover:text-text-primary"
            }`}
          >
            <span className="material-symbols-outlined text-[14px] transition-transform group-open:rotate-90">
              chevron_right
            </span>
            <span className="font-sans text-[10px] tracking-wide">Anchor&apos;larla karşılaştır</span>
          </summary>
          <div
            className={`mt-2 flex flex-col gap-1 pl-1 rounded-lg p-2 ${
              theme === "dark" ? "bg-black/30" : ""
            }`}
          >
            {ALL_AXES.map((axis) => (
              <p
                key={axis}
                className={`font-sans text-[8px] leading-relaxed ${
                  theme === "dark" ? "text-white/75" : "text-text-primary"
                }`}
              >
                {buildComparisonLine(dna, axis)}
              </p>
            ))}
          </div>
        </details>
      )}

      {/* Tag clouds */}
      {(atmosphere.length > 0 || themes.length > 0 || cinematography.length > 0) && (
        <div
          className={`flex flex-col gap-2 border-t pt-2 ${
            theme === "dark" ? "border-white/15" : "border-border"
          }`}
        >
          <TagCloud type="atmosphere" tags={atmosphere} />
          <TagCloud type="themes" tags={themes} />
          <TagCloud type="cinematography" tags={cinematography} />
        </div>
      )}
    </div>
  );
}
