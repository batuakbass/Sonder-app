/**
 * TASK 2 — Negative Profile Üretimi.
 *
 * ≤4 puanlı filmlerden DERIVED dislike kümeleri:
 *   - dislikedGenres: genre → confidence (0-1)
 *   - dislikedDirectors: birden fazla filmine ≤4 verilen yönetmenler
 *   - dislikedActors: birden fazla filmine ≤4 verilen oyuncular
 *   - dislikedDecades: yoğun düşük puan verilen on yıllar
 *   - hatedAtmosphereTags: DNA atmosphere tag'lerinden negatif olanlar
 *
 * Bayesian shrinkage ile false-positive azaltılır:
 *   shrunkAvg = (sum + prior * priorCount) / (count + priorCount)
 *   threshold: shrunkAvg < 5 && count ≥ 3 → dislike
 *   confidence = (5 - shrunkAvg) / 5
 *
 * ⚠️ Bu modül DB'den okur ama YAZMAZ.
 * userTasteProfile.ts tarafından çağrılır ve profil nesnesine eklenir.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { normalizeGenreToId } from "./genreAffinity";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface NegativeProfile {
  /** Genre TMDB ID → confidence (0-1). > 0.5 ise güçlü dislike */
  dislikedGenres: Map<number, number>;
  /** Director ext_id set — birden fazla filmine ≤4 verilen yönetmenler */
  dislikedDirectors: Set<string>;
  /** Actor ext_id set — birden fazla filmine ≤4 verilen oyuncular */
  dislikedActors: Set<string>;
  /** Decade string set — örn: "1970", "1980" */
  dislikedDecades: Set<string>;
  /** DNA atmosphere/theme tag'lerinden negatif olanlar */
  hatedTags: Set<string>;
}

/** Boş negative profile (cold start veya veri yoksa) */
export function emptyNegativeProfile(): NegativeProfile {
  return {
    dislikedGenres: new Map(),
    dislikedDirectors: new Set(),
    dislikedActors: new Set(),
    dislikedDecades: new Set(),
    hatedTags: new Set(),
  };
}

// ── Bayesian Shrinkage ────────────────────────────────────────────────────────

const PRIOR = 5;       // Nötr ortalama (10 üzerinden)
const PRIOR_COUNT = 5;  // Prior strength — düşük veri sayısında agresif shrinkage
const MIN_COUNT = 3;    // Minimum veri noktası — bunun altında dislike atanmaz
const CONFIDENCE_THRESHOLD = 0.5;

interface BucketAccumulator {
  sum: number;
  count: number;
}

function computeConfidence(acc: BucketAccumulator): number {
  if (acc.count < MIN_COUNT) return 0;
  const shrunkAvg = (acc.sum + PRIOR * PRIOR_COUNT) / (acc.count + PRIOR_COUNT);
  if (shrunkAvg >= PRIOR) return 0; // 5+ ortalama → dislike yok
  return Math.min(1, (PRIOR - shrunkAvg) / PRIOR);
}

// ── DB'den Negative Profile Hesaplama ────────────────────────────────────────

/**
 * Kullanıcının ≤4 puanlı filmlerinden/dizilerinden negative profile üretir.
 *
 * @param userId - Kullanıcı ID
 * @param scope - "movies" | "series"
 * @returns NegativeProfile — dislikedGenres, dislikedDirectors, ...
 */
export async function buildNegativeProfile(
  userId: string,
  scope: "movies" | "series"
): Promise<NegativeProfile> {
  const sb = getSupabaseAdmin();
  if (!sb) return emptyNegativeProfile();

  try {
    // ≤4 puanlı ve genres'ı olan filmler/diziler — T0 migration sonrası genres kolonu mevcut
    const { data: lowRated, error } = await sb
      .from(scope)
      .select("tmdb_id, rating, genres, dna, year")
      .eq("user_id", userId)
      .lte("rating", 4)
      .not("rating", "is", null)
      .limit(500);

    if (error || !lowRated || lowRated.length === 0) {
      return emptyNegativeProfile();
    }

    // ── Genre accumulation ──
    const genreBuckets = new Map<number, BucketAccumulator>();
    for (const row of lowRated) {
      const rating = row.rating as number;
      const rawGenres = row.genres as unknown[] | null;
      if (Array.isArray(rawGenres)) {
        const genres = rawGenres
          .map((g) => normalizeGenreToId(g))
          .filter((gid): gid is number => gid !== null);

        for (const gid of genres) {
          const acc = genreBuckets.get(gid) ?? { sum: 0, count: 0 };
          acc.sum += rating;
          acc.count += 1;
          genreBuckets.set(gid, acc);
        }
      }
    }

    const dislikedGenres = new Map<number, number>();
    for (const [gid, acc] of genreBuckets) {
      const conf = computeConfidence(acc);
      if (conf >= CONFIDENCE_THRESHOLD) {
        dislikedGenres.set(gid, conf);
      }
    }

    // ── Decade accumulation ──
    const decadeBuckets = new Map<string, BucketAccumulator>();
    for (const row of lowRated) {
      const year = String(row.year ?? "").slice(0, 3); // "2010" → "201"
      if (year.length < 3) continue;
      const decade = year + "0"; // "201" → "2010"
      const acc = decadeBuckets.get(decade) ?? { sum: 0, count: 0 };
      acc.sum += row.rating as number;
      acc.count += 1;
      decadeBuckets.set(decade, acc);
    }

    const dislikedDecades = new Set<string>();
    for (const [decade, acc] of decadeBuckets) {
      if (computeConfidence(acc) >= CONFIDENCE_THRESHOLD) {
        dislikedDecades.add(decade);
      }
    }

    // ── DNA tag accumulation (atmosphere + themes) ──
    const tagBuckets = new Map<string, BucketAccumulator>();
    for (const row of lowRated) {
      const dna = row.dna as { atmosphere?: string[]; themes?: string[] } | null;
      if (!dna) continue;
      const tags = [...(dna.atmosphere ?? []), ...(dna.themes ?? [])];
      for (const tag of tags) {
        if (!tag) continue;
        const acc = tagBuckets.get(tag) ?? { sum: 0, count: 0 };
        acc.sum += row.rating as number;
        acc.count += 1;
        tagBuckets.set(tag, acc);
      }
    }

    const hatedTags = new Set<string>();
    for (const [tag, acc] of tagBuckets) {
      if (computeConfidence(acc) >= CONFIDENCE_THRESHOLD) {
        hatedTags.add(tag);
      }
    }

    // ── Director/Actor dislike — user_person_affinity tablosundan ──
    // Birden fazla düşük puanlı filminde görünen yönetmen/oyuncular
    const dislikedDirectors = new Set<string>();
    const dislikedActors = new Set<string>();

    // Low-rated film tmdb_id'lerini al
    const lowRatedIds = lowRated.map(r => String(r.tmdb_id));
    if (lowRatedIds.length >= MIN_COUNT) {
      // user_person_affinity'den düşük puanlı kişileri bul
      const { data: affinities } = await sb
        .from("user_person_affinity")
        .select("ext_id, person_type, affinity_score, interaction_count")
        .eq("user_id", userId)
        .in("person_type", ["director", "actor"])
        .lte("affinity_score", 4)
        .gte("interaction_count", 2);

      if (affinities) {
        for (const aff of affinities) {
          if (aff.person_type === "director") {
            dislikedDirectors.add(aff.ext_id as string);
          } else if (aff.person_type === "actor") {
            dislikedActors.add(aff.ext_id as string);
          }
        }
      }
    }

    return {
      dislikedGenres,
      dislikedDirectors,
      dislikedActors,
      dislikedDecades,
      hatedTags,
    };
  } catch (err) {
    console.error("[negativeProfile] buildNegativeProfile error:", err);
    return emptyNegativeProfile();
  }
}
