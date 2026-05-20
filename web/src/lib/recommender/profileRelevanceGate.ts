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
import { normalizeGenreToId } from "./genreAffinity";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface ScoredCandidateForGate {
  extId: string;
  directorId?: string;
  genres?: number[];
  year?: number;
  voteAverage?: number;
  voteCount?: number;
  qualityBoost?: number;
  signals: {
    person: number;
    cf: number;
    embedding: number;
    crossDomain: number;
    customList?: number;
    genreMatch?: number;
    tagOverlap?: number;
    /** 2026-05: kanonik tag frequency-weighted recall, item_themes tablosundan */
    themeMatch?: number;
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
 *   1. Profil sinyallerinden (person, cf, embedding, crossDomain, customList, genreMatch, tagOverlap)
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
  // Cold start → profile relevance check'leri atlanır ama KALİTE VETOLARI hep uygulanır.
  // (Aksi takdirde 1 oy alan, 4.0 puanlı filmler discover'a sızıyor — bkz 2026-05 fix.)
  if (profile.totalRated < COLD_START_MIN_RATINGS) {
    const survivors = scored.filter(item => {
      // Kalite tabanı — cold start'ta bile uygulanır
      if (item.voteAverage !== undefined && item.voteAverage < 5.0) return false;
      if (item.voteCount !== undefined && item.voteCount < 10) return false;
      if (item.qualityBoost !== undefined && item.qualityBoost < 0.45) return false;
      // Negatif profil vetoları (varsa) yine geçerli
      if (item.directorId && profile.negativeProfile.dislikedDirectors.has(item.directorId)) return false;
      return true;
    });
    console.log(`[discover:gate] COLD START — profile checks skipped, ${survivors.length}/${scored.length} survived quality floor`);
    return survivors;
  }

  const beforeCount = scored.length;
  
  const gated = scored.filter(item => {
    const s = item.signals;
    
    // Rule 1: En az bir profil sinyali (veya exception olarak yüksek embedding/genre) yeterince güçlü olmalı
    const hardProfileSignal = Math.max(
      s.person ?? 0,
      s.cf ?? 0,
      s.crossDomain ?? 0,
      s.customList ?? 0,
      s.genreMatch ?? 0,
      s.tagOverlap ?? 0,
      s.themeMatch ?? 0
    );
    // Embedding çok smooth olduğu için tek başına 0.15'i aşması çok kolay.
    // O yüzden sadece embedding'e dayanarak geçecekse çok yüksek bir benzerlik (>=0.75) isteriz.
    const softProfileSignal = (s.embedding ?? 0) >= 0.75 ? 0.2 : 0;
    
    const maxProfileSignal = Math.max(hardProfileSignal, softProfileSignal);
    if (maxProfileSignal < GATE_THRESHOLD) return false;

    // Rule 2: Negative profile — disliked director veto
    if (item.directorId && profile.negativeProfile.dislikedDirectors.has(item.directorId)) {
      return false;
    }

    // Rule 3: Negative profile — high-confidence disliked genre veto
    if (item.genres && item.genres.length > 0) {
      for (const gid of item.genres) {
        const normalizedGid = normalizeGenreToId(gid);
        if (normalizedGid === null) continue;
        const conf = profile.negativeProfile.dislikedGenres.get(normalizedGid);
        if (conf !== undefined && conf > 0.7) return false;
      }
    }

    // Rule 4: Rigid Age Filter — 1970 öncesi filmler eğer güçlü bir CF kanıtı yoksa ACIMASIZCA elenir.
    // Kullanıcı çok eski filmleri sevmediği için, AI'ın rastgele getirdiği veya TMDB'nin araya soktuğu
    // eski filmleri filtreliyoruz.
    if (item.year && item.year < 1970) {
      if ((s.cf ?? 0) < 0.2 && (s.person ?? 0) < 0.2) {
        return false;
      }
    }

    // Rule 5: Genel Kalite ve Popülerlik Kapısı (Masterpiece Sourcing)
    // 5a. Koşulsuz Kalite Vetosu: TMDB puanı 5.5 altı veya IMDb kalite endeksi < 0.50 ise doğrudan ele.
    if (item.voteAverage !== undefined && item.voteAverage < 5.5) return false;
    if (item.qualityBoost !== undefined && item.qualityBoost < 0.50) return false;

    // 5b. Zayıf Kişisel Eşleşme - Kalite Filtresi: 6.0 TMDB altı veya 0.58 IMDb altı ise güçlü CF/Person eşleşmesi şart.
    if (item.voteAverage !== undefined && item.voteAverage < 6.0) {
      if ((s.cf ?? 0) < 0.25 && (s.person ?? 0) < 0.25) return false;
    }
    if (item.qualityBoost !== undefined && item.qualityBoost < 0.58) {
      if ((s.cf ?? 0) < 0.25 && (s.person ?? 0) < 0.25) return false;
    }

    // 5c. Zayıf Kişisel Eşleşme - Popülerlik Filtresi: Oy sayısı 100 altı ise kişisel ilgi kanıtı şart.
    if (item.voteCount !== undefined && item.voteCount < 100) {
      if ((s.cf ?? 0) < 0.2 && (s.person ?? 0) < 0.2 && (s.crossDomain ?? 0) < 0.2) return false;
    }

    return true;
  });

  // Graceful degradation: Gate çok katıysa threshold'u gevşet
  if (gated.length < MIN_SURVIVORS && scored.length > MIN_SURVIVORS) {
    console.log(`[discover:gate] RELAXING — only ${gated.length}/${beforeCount} survived, retrying with threshold ${RELAXED_THRESHOLD}`);
    
    const relaxed = scored.filter(item => {
      const s = item.signals;
      const hardProfileSignal = Math.max(
        s.person ?? 0,
        s.cf ?? 0,
        s.crossDomain ?? 0,
        s.customList ?? 0,
        s.genreMatch ?? 0,
        s.tagOverlap ?? 0,
        s.themeMatch ?? 0
      );
      const softProfileSignal = (s.embedding ?? 0) >= 0.65 ? 0.2 : 0; // relaxed for embedding
      const maxProfileSignal = Math.max(hardProfileSignal, softProfileSignal);

      if (maxProfileSignal < RELAXED_THRESHOLD) return false;

      // Relaxed mode'da bile 1970 öncesi filmler CF/Person desteği olmadan elenmeli
      if (item.year && item.year < 1970) {
        if ((s.cf ?? 0) < 0.1 && (s.person ?? 0) < 0.1) {
          return false;
        }
      }

      // Rule 5 (Relaxed): Genel Kalite ve Popülerlik Kapısı (Hafifletilmiş)
      // 5a. Koşulsuz Kalite Vetosu: TMDB 5.0 altı veya IMDb < 0.45 ise doğrudan ele.
      if (item.voteAverage !== undefined && item.voteAverage < 5.0) return false;
      if (item.qualityBoost !== undefined && item.qualityBoost < 0.45) return false;

      // 5b. Zayıf Eşleşme - Kalite Filtresi (Hafifletilmiş): 5.5 TMDB altı veya 0.50 IMDb altı ise orta düzey eşleşme şart.
      if (item.voteAverage !== undefined && item.voteAverage < 5.5) {
        if ((s.cf ?? 0) < 0.15 && (s.person ?? 0) < 0.15) return false;
      }
      if (item.qualityBoost !== undefined && item.qualityBoost < 0.50) {
        if ((s.cf ?? 0) < 0.15 && (s.person ?? 0) < 0.15) return false;
      }

      // 5c. Zayıf Eşleşme - Popülerlik Filtresi (Hafifletilmiş): Oy sayısı 50 altı ise kişisel ilgi kanıtı şart.
      if (item.voteCount !== undefined && item.voteCount < 50) {
        if ((s.cf ?? 0) < 0.1 && (s.person ?? 0) < 0.1 && (s.crossDomain ?? 0) < 0.1) return false;
      }

      return true;
    });

    console.log(`[discover:gate] RELAXED result: ${relaxed.length}/${beforeCount} candidates`);
    return relaxed;
  }

  const gateRate = beforeCount > 0 ? ((beforeCount - gated.length) / beforeCount * 100).toFixed(0) : "0";
  console.log(`[discover:gate] ${gated.length}/${beforeCount} candidates survived (${gateRate}% eliminated)`);
  
  return gated;
}
