/**
 * TASK 6 — Custom Lists & User Tags Hard Signal.
 *
 * Letterboxd "Favorite Directors", "All-Time Top 100" gibi custom listelerden
 * high-trust persons kümesi çıkarır. Bu listelerdeki director/actor'lerin yeni
 * filmleri için hard positive boost sağlar.
 *
 * Ayrıca user tags Jaccard benzerliği hesaplar (tagOverlap sinyali — T10).
 */

import type { UserTasteProfile } from "./userTasteProfile";

// ── High-Trust List Detection ─────────────────────────────────────────────────

/** Whitelist regex — bu kalıplara uyan listeler "high-trust" sayılır */
const HIGH_TRUST_PATTERNS = [
  /favori/i,
  /favorite/i,
  /all[\s-]?time/i,
  /best[\s-]?of/i,
  /top[\s-]?\d+/i,
  /must[\s-]?watch/i,
  /masterpiece/i,
  /başyapıt/i,
  /en[\s-]?iyi/i,
];

/**
 * Bir liste adının "high-trust" olup olmadığını kontrol eder.
 */
export function isHighTrustList(listName: string): boolean {
  return HIGH_TRUST_PATTERNS.some(pattern => pattern.test(listName));
}

// ── Custom List Match Score ───────────────────────────────────────────────────

/**
 * Bir adayın director/actor ID'lerinin kullanıcının high-trust listelerindeki
 * persons kümesiyle eşleşip eşleşmediğini kontrol eder.
 *
 * @returns 0 veya 1.0 (binary match — high-trust listede varsa tam puan)
 */
export function customListMatchScore(
  candidateDirectorId: string | undefined,
  candidateActorIds: string[],
  profile: UserTasteProfile
): number {
  // High-trust listeleri kontrol et
  const hasHighTrustList = profile.customListNames.some(isHighTrustList);
  if (!hasHighTrustList) return 0;

  // High-trust listesindeki persons: topDirectors ve topActors zaten bu listeyi içeriyor
  // (customLists'teki filmlerden türetilmiş affiniyeler)
  // 2026-05 — Karesel affinity'ye geçildi (sum-based, unbounded).
  // Eski 0-10 average eşiği (>=7) anlamsız → top-K mantığı.
  // topDirectors zaten affinityScore desc sıralı (en fazla 20 entry).
  const highTrustDirectorIds = new Set(
    profile.topDirectors.slice(0, 5).map(d => d.extId)
  );
  const highTrustActorIds = new Set(
    profile.topActors.slice(0, 8).map(a => a.extId)
  );

  // Director match
  if (candidateDirectorId && highTrustDirectorIds.has(candidateDirectorId)) {
    return 1.0;
  }

  // Actor match
  for (const actorId of candidateActorIds) {
    if (highTrustActorIds.has(actorId)) {
      return 1.0;
    }
  }

  return 0;
}

// ── Tag Overlap (Jaccard) ─────────────────────────────────────────────────────

/**
 * DNA tag'leri arasında Jaccard benzerliği hesaplar.
 * T10'da ratingPattern yerine kullanılır — daha güvenilir kişisel sinyal.
 *
 * @param candidateTags - Adayın DNA tag'leri (atmosphere + themes + cinematography)
 * @param profile - Kullanıcı profili (userTagFrequency + dna tags)
 * @returns 0-1 arası Jaccard benzerlik skoru
 */
export function tagOverlapScore(
  candidateTags: string[],
  profile: UserTasteProfile
): number {
  if (candidateTags.length === 0) return 0;

  // Kullanıcının en sık kullandığı tag'leri al
  const userTopTags = new Set<string>();
  
  // userTagFrequency'den
  const sortedTags = [...profile.userTagFrequency.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([tag]) => tag.toLowerCase());
  
  for (const t of sortedTags) userTopTags.add(t);

  // DNA'dan da ekle
  if (profile.dna) {
    const d = profile.dna;
    if ("atmosphere" in d && Array.isArray(d.atmosphere)) {
      for (const t of d.atmosphere) userTopTags.add(t.toLowerCase());
    }
    if ("themes" in d && Array.isArray(d.themes)) {
      for (const t of d.themes) userTopTags.add(t.toLowerCase());
    }
    if ("cinematography" in d && Array.isArray(d.cinematography)) {
      for (const t of d.cinematography) userTopTags.add(t.toLowerCase());
    }
  }

  if (userTopTags.size === 0) return 0;

  // Jaccard similarity
  const candidateSet = new Set(candidateTags.map(t => t.toLowerCase()));
  let intersection = 0;
  for (const t of candidateSet) {
    if (userTopTags.has(t)) intersection++;
  }
  const union = new Set([...candidateSet, ...userTopTags]).size;
  
  return union > 0 ? intersection / union : 0;
}
