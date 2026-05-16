import type { TmdbKeyword } from "@/lib/external/tmdb";

/** Raw TMDB detail shape we care about. Permissive — many fields optional. */
export interface TmdbDetailLike {
  runtime?: number;
  episode_run_time?: number[];
  vote_average?: number;
  vote_count?: number;
  original_language?: string;
  release_date?: string;
  first_air_date?: string;
  genres?: Array<{ id: number; name: string }>;
}

/** Computed deterministic hints. Used as prompt anchor for the AI. */
export interface SymbolicHints {
  /** TMDB keywords as plain string list (human-tagged, deduped). */
  rawKeywords: string[];
  /** Numeric hints — small boost/penalty signals (0-3 scale). AI uses as anchor. */
  visualityHint?: number;
  pacingHint?: number;
  /** Boolean flags → atmosphere/theme hints */
  isEpic: boolean;
  isCanon: boolean;
  isShort: boolean;
  era: "classic" | "modern" | "current" | null;
  region: "us-uk" | "european" | "asian" | "other" | null;
  /** Genre names normalized (lowercased English). */
  genres: string[];
}

function deduped(arr: string[]): string[] {
  return Array.from(new Set(arr));
}

function parseEra(dateStr?: string): SymbolicHints["era"] {
  if (!dateStr) return null;
  const year = parseInt(dateStr.slice(0, 4), 10);
  if (isNaN(year)) return null;
  if (year < 1980) return "classic";
  if (year <= 2010) return "modern";
  return "current";
}

function parseRegion(lang?: string): SymbolicHints["region"] {
  if (!lang) return null;
  if (lang === "en") return "us-uk";
  if (["fr", "de", "it", "es", "pt", "sv", "no", "da", "nl"].includes(lang)) return "european";
  if (["ja", "ko", "zh", "hi", "th", "vi"].includes(lang)) return "asian";
  return "other";
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

/** Extract for a movie. */
export function extractMovieSymbolic(
  details: TmdbDetailLike | null,
  keywords: TmdbKeyword[] = []
): SymbolicHints {
  const rawKeywords = deduped(keywords.map((k) => k.name)).slice(0, 12);

  const runtime = details?.runtime ?? 0;
  const vote_average = details?.vote_average ?? 0;
  const vote_count = details?.vote_count ?? 0;

  const isEpic = runtime > 150;
  const isShort = runtime < 90;
  const isCanon = vote_average >= 8.0 && vote_count >= 1000;

  let visualityHint = 0;
  if (isCanon) visualityHint += 1;
  if (isEpic) visualityHint += 1;
  visualityHint = clamp(visualityHint, 0, 3);

  let pacingHint = 0;
  if (isShort) pacingHint += 1;
  if (runtime > 180) pacingHint -= 1;
  pacingHint = clamp(pacingHint, -2, 2);

  const era = parseEra(details?.release_date);
  const region = parseRegion(details?.original_language);
  const genres = details?.genres?.map((g) => g.name.toLowerCase()) ?? [];

  return {
    rawKeywords,
    visualityHint,
    pacingHint,
    isEpic,
    isCanon,
    isShort,
    era,
    region,
    genres,
  };
}

/** Extract for a TV series. */
export function extractSeriesSymbolic(
  details: TmdbDetailLike | null,
  keywords: TmdbKeyword[] = []
): SymbolicHints {
  const rawKeywords = deduped(keywords.map((k) => k.name)).slice(0, 12);

  const runtime = details?.episode_run_time?.[0] ?? 45;
  const vote_average = details?.vote_average ?? 0;
  const vote_count = details?.vote_count ?? 0;

  const isEpic = runtime > 60 || vote_average >= 8.5;
  const isShort = runtime < 25;
  const isCanon = vote_average >= 8.0 && vote_count >= 1000;

  let visualityHint = 0;
  if (isCanon) visualityHint += 1;
  if (isEpic) visualityHint += 1;
  visualityHint = clamp(visualityHint, 0, 3);

  let pacingHint = 0;
  if (isShort) pacingHint += 1;
  if (runtime > 180) pacingHint -= 1;
  pacingHint = clamp(pacingHint, -2, 2);

  const era = parseEra(details?.first_air_date);
  const region = parseRegion(details?.original_language);
  const genres = details?.genres?.map((g) => g.name.toLowerCase()) ?? [];

  return {
    rawKeywords,
    visualityHint,
    pacingHint,
    isEpic,
    isCanon,
    isShort,
    era,
    region,
    genres,
  };
}

/** Format the hints as a Turkish prompt block to inject into DNA analysis prompts. */
export function formatSymbolicBlock(hints: SymbolicHints): string {
  const lines: string[] = [];

  if (hints.rawKeywords.length > 0) {
    lines.push(`- TMDB anahtar kelimeler (insan etiketli): ${hints.rawKeywords.join(", ")}`);
  }

  if (hints.genres.length > 0) {
    lines.push(`- Türler: ${hints.genres.join(", ")}`);
  }

  const durationLabel = hints.isEpic ? "epic" : hints.isShort ? "kısa" : "standart";
  lines.push(`- Süre kategorisi: ${durationLabel}`);

  if (hints.isCanon) {
    const va = hints.isCanon ? "" : "";
    lines.push(`- Vote average: kanonik kabul ediliyor`);
  }

  if (hints.era) {
    lines.push(`- Dönem: ${hints.era}`);
  }

  if (hints.region) {
    lines.push(`- Bölge: ${hints.region}`);
  }

  const anchorParts: string[] = [];
  if (hints.visualityHint && hints.visualityHint !== 0) {
    anchorParts.push(`visuality ${hints.visualityHint > 0 ? "+" : ""}${hints.visualityHint}`);
  }
  if (hints.pacingHint && hints.pacingHint !== 0) {
    anchorParts.push(`pacing ${hints.pacingHint > 0 ? "+" : ""}${hints.pacingHint}`);
  }
  if (anchorParts.length > 0) {
    lines.push(`- Çıpa hintler: ${anchorParts.join(", ")}`);
  }

  return (
    "OBJEKTİF METADATA SİNYALLERİ (deterministik, bu sinyalleri DNA puanlarken çıpa olarak kullan ama tek başına karar verme):\n" +
    lines.join("\n") +
    "\n"
  );
}
