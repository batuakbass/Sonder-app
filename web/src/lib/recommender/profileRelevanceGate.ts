/**
 * TASK 8 — Profile Relevance Gate (POST-SCORING Filter).
 *
 * Scoring sonrası, MMR öncesi sert eleme katmanı.
 * Hiçbir profil sinyali > threshold olmayanları çıkarır.
 * 
 * ⚠️ POST-SCORING: Sinyaller scoring loop'ta hesaplandıktan sonra çağrılır.
 * Pre-scoring gate uygulanamaz çünkü person/cf/embedding sinyalleri
 * discoverPipeline.ts scoring loop içinde (line ~566-649) hesaplanıyor.
 */

import type { UserTasteProfile } from "./userTasteProfile";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ScoredCandidateForGate {
  extId: string;
  directorId?: string;
  genres?: number[];
  signals: {
    person: number;
    cf: number;
    embedding: number;
    crossDomain: number;
    customList?: number;
    [key: string]: number | undefined;
  };
  finalScore: number;
}

// ── Gate Configuration ────────────────────────────────────────────────────────

/** Minimum profil sinyali threshold — bunun altında aday elenir */
const GATE_THRESHOLD = 0.15;
/** Cold start: bu kadar rating'den azı olan kullanıcılar için gate kapalı */
const COLD_START_MIN_RATINGS = 15;
/** Graceful degradation: gate çok katıysa düşürülen threshold */
const RELAXED_THRESHOLD = 0.05;
/** Gate sonrası minimum aday sayısı (bunun altına düşerse threshold gevşetilir) */
const MIN_SURVIVORS = 20;

// ── Gate ───────────────────────────────────────────────────────────────────────

/**
 * Post-scoring profile relevance gate.
 * 
 * Scoring sonrasında çağrılır — her adayın sinyal değerleri zaten hesaplanmıştır.
 * Gate kuralları:
 *   1. Profil sinyallerinden (person, cf, embedding, crossDomain, customList)
 *      en az biri > GATE_THRESHOLD olmalı
 *   2. Negative profile veto: disliked director → çıkar
 *   3. Negative profile veto: high-confidence disliked genre → çıkar
 * 
 * @param scored - Scoring sonrası aday listesi
 * @param profile - Kullanıcı profili
 * @returns Filtrelenmiş aday listesi
 */
export function applyProfileGate<T extends ScoredCandidateForGate>(
  scored: T[],
  profile: UserTasteProfile
): T[] {
  // Cold start → gate tamamen disabled
  if (profile.totalRated < COLD_START_MIN_RATINGS) {
    console.log(`[discover:gate] DISABLED — cold start (${profile.totalRated} ratings < ${COLD_START_MIN_RATINGS})`);
    return scored;
  }

  const beforeCount = scored.length;
  
  const gated = scored.filter(item => {
    const s = item.signals;
    
    // Rule 1: En az bir profil sinyali yeterince güçlü olmalı
    const maxProfileSignal = Math.max(
      s.person ?? 0,
      s.cf ?? 0,
      s.embedding ?? 0,
      s.crossDomain ?? 0,
      s.customList ?? 0
    );
    if (maxProfileSignal < GATE_THRESHOLD) return false;

    // Rule 2: Negative profile — disliked director veto
    if (item.directorId && profile.negativeProfile.dislikedDirectors.has(item.directorId)) {
      return false;
    }

    // Rule 3: Negative profile — high-confidence disliked genre veto
    if (item.genres && item.genres.length > 0) {
      for (const gid of item.genres) {
        const conf = profile.negativeProfile.dislikedGenres.get(gid);
        if (conf !== undefined && conf > 0.7) return false;
      }
    }

    return true;
  });

  // Graceful degradation: Gate çok katıysa threshold'u gevşet
  if (gated.length < MIN_SURVIVORS && scored.length > MIN_SURVIVORS) {
    console.log(`[discover:gate] RELAXING — only ${gated.length}/${beforeCount} survived, retrying with threshold ${RELAXED_THRESHOLD}`);
    
    const relaxed = scored.filter(item => {
      const s = item.signals;
      const maxProfileSignal = Math.max(
        s.person ?? 0,
        s.cf ?? 0,
        s.embedding ?? 0,
        s.crossDomain ?? 0,
        s.customList ?? 0
      );
      return maxProfileSignal >= RELAXED_THRESHOLD;
    });

    console.log(`[discover:gate] RELAXED result: ${relaxed.length}/${beforeCount} candidates`);
    return relaxed;
  }

  const gateRate = beforeCount > 0 ? ((beforeCount - gated.length) / beforeCount * 100).toFixed(0) : "0";
  console.log(`[discover:gate] ${gated.length}/${beforeCount} candidates survived (${gateRate}% eliminated)`);
  
  return gated;
}
