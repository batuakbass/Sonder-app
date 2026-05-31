"use client";

import type { MovieDNA } from "@/store/useMovieStore";
import type { SeriesDNA } from "@/store/useSeriesStore";
import MovieDnaRadarChart from "@/components/MovieDnaRadarChart";
import SeriesDnaRadarChart from "@/components/SeriesDnaRadarChart";
import TagCloud from "@/components/TagCloud";
import { favoritesMatchScore, favoriteMatchLabel } from "@/lib/profile/favoritesMatch";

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

// 2026-05-26 yeniden adlandırma — radar chart label'ları ile sync
const AXIS_LABELS: Record<AxisKey, string> = {
  pacing: "Tempo",
  mood: "Duygusal Pozitiflik",
  complexity: "Karmaşıklık",
  visuality: "Görsellik",
  dialogueDensity: "Diyalog Yoğunluğu",
  narrativeLinearity: "Kronoloji",
  emotionalIntensity: "Duygusal Yoğunluk",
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

// ─── Favori karşılaştırması (Task E) ─────────────────────────────────────────
// Kullanıcının 4 favorisinin DNA centroid'i. Verildiğinde jenerik anchor'lar
// yerine "bu film SENİN favorilerine göre nerede duruyor" gösterilir.
export interface FavoriteComparison {
  centroid: Partial<Record<AxisKey, number>>;
  /** Favorileri en çok tanımlayan eksenler (opsiyonel başlık ipucu). */
  definingAxes?: Array<{ axis: string; label: string; value: number }>;
  /** Centroid'in hesaplandığı favori sayısı. */
  sourceCount?: number;
}

interface FavoriteDelta {
  axis: AxisKey;
  label: string;
  filmValue: number;
  favValue: number;
  delta: number; // film - favori ortalaması (işaretli)
}

function buildFavoriteDeltas(
  dna: MovieDNA | SeriesDNA,
  centroid: Partial<Record<AxisKey, number>>,
): FavoriteDelta[] {
  const out: FavoriteDelta[] = [];
  for (const axis of ALL_AXES) {
    const favValue = centroid[axis];
    if (typeof favValue !== "number") continue;
    const filmValue = getAxisValue(dna, axis);
    out.push({
      axis,
      label: AXIS_LABELS[axis],
      filmValue,
      favValue,
      delta: +(filmValue - favValue).toFixed(2),
    });
  }
  // En çok ayrışan eksen önce.
  return out.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
}

// ─── Props ───────────────────────────────────────────────────────────────────
export interface DnaInsightCardProps {
  dna: MovieDNA | SeriesDNA;
  type: "movie" | "series";
  title?: string;
  compact?: boolean;
  theme?: "light" | "dark"; // default "light" (curator default)
  animated?: boolean; // 2026-05 perf: grid overlay'lerde false geç, spring animasyonu kasıyor
  /** Verilirse anchor karşılaştırması yerine favori karşılaştırması gösterilir. */
  favoriteComparison?: FavoriteComparison | null;
}

// ─── Component ───────────────────────────────────────────────────────────────
export default function DnaInsightCard({
  dna,
  type,
  title,
  compact = false,
  theme = "light",
  animated = true,
  favoriteComparison = null,
}: DnaInsightCardProps) {
  if (!dna) return null;

  const favDeltas =
    favoriteComparison && favoriteComparison.centroid
      ? buildFavoriteDeltas(dna, favoriteComparison.centroid)
      : [];
  const hasFavComparison = favDeltas.length > 0;

  // Favori uyum puanı (Faz 1) — favorilerin belirleyici eksenlerine ağırlıklı benzerlik.
  const favMatch =
    hasFavComparison && favoriteComparison?.centroid
      ? favoritesMatchScore(dna as unknown as Record<string, number>, favoriteComparison.centroid)
      : null;
  const favScore = favMatch?.score ?? null;
  const favScoreColor =
    favScore == null
      ? "var(--text-tertiary)"
      : favScore >= 80
        ? "var(--accent-green)"
        : favScore >= 65
          ? "var(--accent-green)"
          : favScore >= 45
            ? "var(--accent-orange)"
            : "var(--accent-blue)";

  // 2026-05 responsive fix: küçük ekranlarda 300px taşmasın
  // compact=true → 200, non-compact → 260 (eskiden 300 idi, modal sığmıyordu)
  const radarSize = compact ? 200 : 260;

  const atmosphere = dna.atmosphere || [];
  const themes = dna.themes || [];
  const cinematography = dna.cinematography || [];

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border p-3 max-w-full overflow-hidden ${
        theme === "dark"
          ? "bg-surface-raised border-border text-text-primary"
          : "border-border bg-bg"
      }`}
    >
      {/* Header */}
      <div className="flex items-center gap-1.5">
        <span
          className="font-sans text-[9px] tracking-[0.14em] uppercase flex-1 text-text-tertiary"
        >
          {title || "DNA Analizi"}
        </span>
        <span
          className="material-symbols-outlined text-text-tertiary"
          style={{ fontSize: 14 }}
        >
          info
        </span>
      </div>

      {/* Radar — center-aligned, container'a sığsın */}
      <div className="flex justify-center max-w-full overflow-hidden">
        {type === "movie" ? (
          <MovieDnaRadarChart
            dna={dna as MovieDNA}
            size={radarSize}
            showLabels={true}
            animated={animated}
          />
        ) : (
          <SeriesDnaRadarChart
            dna={dna as SeriesDNA}
            size={radarSize}
            showLabels={true}
            animated={animated}
          />
        )}
      </div>

      {/* Favori Uyum Puanı (Task E Faz 1) — favorilerin belirleyici eksenlerine ağırlıklı */}
      {hasFavComparison && favScore != null && (
        <div
          className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
          style={{ background: "var(--surface)", border: "1px solid var(--border)" }}
        >
          <div className="flex flex-col">
            <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-text-tertiary">
              Favori Uyumu
            </span>
            <span className="font-sans text-[10px] text-text-secondary leading-tight">
              {favoriteMatchLabel(favScore)}
            </span>
          </div>
          <span className="font-sans text-2xl font-bold tabular-nums leading-none" style={{ color: favScoreColor }}>
            %{favScore}
          </span>
        </div>
      )}

      {/* Favori karşılaştırma paneli (Task E) — compact'te de görünür, bilinç payload'u */}
      {hasFavComparison && (
        <details className="group" open={!compact}>
          <summary className="cursor-pointer list-none flex items-center gap-1.5 transition-colors select-none text-text-secondary hover:text-text-primary">
            <span className="material-symbols-outlined text-[14px] transition-transform group-open:rotate-90">
              chevron_right
            </span>
            <span className="font-sans text-[10px] tracking-wide">
              Favorilerine göre eksen farkı
              {favoriteComparison?.sourceCount ? ` (${favoriteComparison.sourceCount} favori)` : ""}
            </span>
          </summary>
          <div className="mt-2 flex flex-col gap-1.5 pl-1 rounded-lg p-2 bg-surface">
            {favDeltas.slice(0, compact ? 4 : 8).map((d) => {
              const strong = Math.abs(d.delta) >= 0.05;
              const up = d.delta > 0;
              const color = !strong
                ? "var(--text-tertiary)"
                : up
                  ? "var(--accent-orange)"
                  : "var(--accent-blue)";
              return (
                <div key={d.axis} className="flex items-center justify-between gap-2">
                  <span className="font-sans text-[10px] text-text-secondary">{d.label}</span>
                  <span className="flex items-center gap-1.5 font-sans text-[9px] tabular-nums text-text-tertiary">
                    <span>Film {d.filmValue.toFixed(1)}</span>
                    <span className="opacity-40">·</span>
                    <span>Favorin {d.favValue.toFixed(1)}</span>
                    <span className="font-semibold w-10 text-right" style={{ color }}>
                      {strong ? `${up ? "▲+" : "▼"}${d.delta.toFixed(1)}` : "≈"}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        </details>
      )}

      {/* Anchor karşılaştırma paneli — yalnız favori yokken (fallback) */}
      {!compact && !hasFavComparison && (
        <details className="group">
          <summary
            className="cursor-pointer list-none flex items-center gap-1.5 transition-colors select-none text-text-secondary hover:text-text-primary"
          >
            <span className="material-symbols-outlined text-[14px] transition-transform group-open:rotate-90">
              chevron_right
            </span>
            <span className="font-sans text-[10px] tracking-wide">Anchor&apos;larla karşılaştır</span>
          </summary>
          <div className="mt-2 flex flex-col gap-1 pl-1 rounded-lg p-2 bg-surface">
            {ALL_AXES.map((axis) => (
              <p
                key={axis}
                className="font-sans text-[9px] leading-relaxed text-text-secondary"
              >
                {buildComparisonLine(dna, axis)}
              </p>
            ))}
          </div>
        </details>
      )}

      {/* Tag clouds */}
      {(atmosphere.length > 0 || themes.length > 0 || cinematography.length > 0) && (
        <div className="flex flex-col gap-2 border-t border-border pt-2">
          <TagCloud type="atmosphere" tags={atmosphere} />
          <TagCloud type="themes" tags={themes} />
          <TagCloud type="cinematography" tags={cinematography} />
        </div>
      )}
    </div>
  );
}
