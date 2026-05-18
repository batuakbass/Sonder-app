/**
 * TASK 12b — Explainability Evidence Generator.
 *
 * Her öneri için top 3 sinyal + somut kanıt cümlesi üretir.
 * Örnekler:
 *   - "Denis Villeneuve'in 3 filmine 9+ verdin" (person)
 *   - "Bu türde 12 filmin ortalama 8.4" (genreAffinity)
 *   - "DNA profiline %78 embedding benzerliği" (embedding)
 *
 * Frontend'de "Why this?" modalına beslenir.
 */

import type { UserTasteProfile } from "./userTasteProfile";
import { TMDB_GENRE_NAMES } from "./genreAffinity";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface WhySignal {
  /** Sinyal adı (UI'da gösterilir) */
  signal: string;
  /** İnsan-okunabilir kanıt cümlesi */
  evidence: string;
  /** Sinyal skoru (0-1) */
  score: number;
}

export interface SignalScores {
  embedding?: number;
  person?: number;
  crossDomain?: number;
  cf?: number;
  genreMatch?: number;
  customList?: number;
  tagOverlap?: number;
  decadeMatch?: number;
  external?: number;
  ai?: number;
}

// ── Evidence Generators ───────────────────────────────────────────────────────

function personEvidence(
  score: number,
  directorName: string | undefined,
  profile: UserTasteProfile
): WhySignal | null {
  if (score <= 0.05 || !directorName) return null;

  const match = profile.topDirectors.find(d => d.name === directorName);
  if (match) {
    return {
      signal: "Yönetmen Eşleşmesi",
      evidence: `${match.name}'in ${match.interactionCount} filmine ortalama ${match.affinityScore.toFixed(1)} verdin`,
      score,
    };
  }

  const actorMatch = profile.topActors.find(a => a.name === directorName);
  if (actorMatch) {
    return {
      signal: "Oyuncu Eşleşmesi",
      evidence: `${actorMatch.name} filmlerini ortalama ${actorMatch.affinityScore.toFixed(1)} puanladın`,
      score,
    };
  }

  return { signal: "Kişi Eşleşmesi", evidence: `Sevdiğin yönetmen/oyuncularla eşleşiyor`, score };
}

function genreEvidence(
  score: number,
  candidateGenres: number[],
  profile: UserTasteProfile
): WhySignal | null {
  if (score <= 0.05) return null;

  const matchedGenres = candidateGenres
    .filter(gid => profile.genreAffinity.affinityMap.has(gid))
    .map(gid => TMDB_GENRE_NAMES[gid])
    .filter(Boolean);

  if (matchedGenres.length === 0) return null;

  return {
    signal: "Tür Eşleşmesi",
    evidence: `${matchedGenres.join(", ")} türünde yüksek puanların var`,
    score,
  };
}

function embeddingEvidence(score: number): WhySignal | null {
  if (score <= 0.05) return null;
  return {
    signal: "DNA Benzerliği",
    evidence: `DNA profiline %${(score * 100).toFixed(0)} benzerlik`,
    score,
  };
}

function cfEvidence(score: number): WhySignal | null {
  if (score <= 0.05) return null;
  return {
    signal: "Benzer Zevkler",
    evidence: `Senin gibi puanlayan kullanıcılar bu filmi seviyor`,
    score,
  };
}

function crossDomainEvidence(score: number): WhySignal | null {
  if (score <= 0.05) return null;
  return {
    signal: "Cross-Domain",
    evidence: `Diğer medya tercihlerinle (müzik/kitap/dizi) örtüşüyor`,
    score,
  };
}

function tagOverlapEvidence(score: number): WhySignal | null {
  if (score <= 0.05) return null;
  return {
    signal: "Tema Eşleşmesi",
    evidence: `Sevdiğin atmosfer ve temalarla %${(score * 100).toFixed(0)} örtüşüyor`,
    score,
  };
}

// ── Main Generator ────────────────────────────────────────────────────────────

/**
 * Bir aday için top 3 sinyal + somut kanıt üret.
 *
 * @param signals - Scoring'den gelen sinyal skorları
 * @param candidateDirectorName - Adayın yönetmen adı
 * @param candidateGenres - Adayın TMDB genre ID'leri
 * @param profile - Kullanıcı profili
 * @returns Top 3 WhySignal (azalan skor sırasında)
 */
export function generateWhySignals(
  signals: SignalScores,
  candidateDirectorName: string | undefined,
  candidateGenres: number[],
  profile: UserTasteProfile
): WhySignal[] {
  const allSignals: WhySignal[] = [];

  // Generate evidence for each signal
  const personSig = personEvidence(signals.person ?? 0, candidateDirectorName, profile);
  if (personSig) allSignals.push(personSig);

  const genreSig = genreEvidence(signals.genreMatch ?? 0, candidateGenres, profile);
  if (genreSig) allSignals.push(genreSig);

  const embSig = embeddingEvidence(signals.embedding ?? 0);
  if (embSig) allSignals.push(embSig);

  const cfSig = cfEvidence(signals.cf ?? 0);
  if (cfSig) allSignals.push(cfSig);

  const crossSig = crossDomainEvidence(signals.crossDomain ?? 0);
  if (crossSig) allSignals.push(crossSig);

  const tagSig = tagOverlapEvidence(signals.tagOverlap ?? 0);
  if (tagSig) allSignals.push(tagSig);

  // Sort by score and return top 3
  allSignals.sort((a, b) => b.score - a.score);
  return allSignals.slice(0, 3);
}

/**
 * Cold start kullanıcılar için genel mesaj.
 */
export function coldStartExplanation(): WhySignal[] {
  return [{
    signal: "Keşif",
    evidence: "Profilin gelişiyor — daha fazla film puanladıkça öneriler kişiselleşecek",
    score: 0.5,
  }];
}
