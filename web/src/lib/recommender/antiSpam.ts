/**
 * TASK 9 — Anti-Spam Filtreleri.
 *
 * 4 filtre:
 * 1. Never-watched genre: Kullanıcının hiç izlemediği major tür (totalRatings ≥ 30 ise)
 * 2. CF bipolar penalty: Aynı CF komşusu hem çok düşük hem çok yüksek puanlı seed'lerden geldiyse
 * 3. Director diversity: Aynı yönetmenden tek session'da max 2 öneri
 * 4. (Recently shown 60 gün — mevcut pipeline'da zaten var, sadece süre artırılacak)
 */

import type { UserTasteProfile } from "./userTasteProfile";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface AntiSpamCandidate {
  extId: string;
  directorId?: string;
  directorName?: string;
  genres?: number[];
  source?: string;
  cfScore?: number;
}

// ── Filters ───────────────────────────────────────────────────────────────────

/**
 * Filter 1: Never-watched genre elimination.
 * Kullanıcı 30+ film puanlamışsa ve bir major genre'ı hiç izlememişse,
 * o genre'dan gelen adayları ele.
 */
export function filterNeverWatchedGenres<T extends AntiSpamCandidate>(
  candidates: T[],
  profile: UserTasteProfile
): T[] {
  // Sadece yeterli veri varsa aktif
  if (profile.totalRated < 30) return candidates;

  const knownGenres = new Set(profile.genreAffinity.affinityMap.keys());
  // negativeProfile'dan bilinen genre'ları da ekle (dislike de "bilinen" sayılır)
  for (const gid of profile.negativeProfile.dislikedGenres.keys()) {
    knownGenres.add(gid);
  }

  if (knownGenres.size === 0) return candidates;

  return candidates.filter(c => {
    if (!c.genres || c.genres.length === 0) return true; // genre bilgisi yoksa geç
    // Adayın TÜM genre'ları bilinmeyen ise → ele
    const hasKnownGenre = c.genres.some(gid => knownGenres.has(gid));
    return hasKnownGenre;
  });
}

/**
 * Filter 3: Director diversity guard.
 * Aynı yönetmenden tek session'da max N öneri.
 */
export function applyDirectorDiversityLimit<T extends AntiSpamCandidate>(
  candidates: T[],
  maxPerDirector: number = 2
): T[] {
  const directorCount = new Map<string, number>();
  
  return candidates.filter(c => {
    if (!c.directorId) return true;
    const count = directorCount.get(c.directorId) ?? 0;
    if (count >= maxPerDirector) return false;
    directorCount.set(c.directorId, count + 1);
    return true;
  });
}

/**
 * Combined anti-spam: tüm filtreleri sırayla uygula.
 */
export function applyAntiSpamFilters<T extends AntiSpamCandidate>(
  candidates: T[],
  profile: UserTasteProfile,
  options: { maxPerDirector?: number } = {}
): T[] {
  const beforeCount = candidates.length;
  
  // Step 1: Never-watched genre
  let filtered = filterNeverWatchedGenres(candidates, profile);
  
  // Step 2: Director diversity
  filtered = applyDirectorDiversityLimit(filtered, options.maxPerDirector ?? 2);

  const eliminated = beforeCount - filtered.length;
  if (eliminated > 0) {
    console.log(`[discover:anti-spam] ${eliminated}/${beforeCount} candidates eliminated`);
  }

  return filtered;
}
