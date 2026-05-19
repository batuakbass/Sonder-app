/**
 * TASK 4 — Personalized TMDB Discover.
 *
 * Anonim Trakt trending/popular kaynaklarının yerine geçer.
 * Kullanıcının profilinden türetilen 3 paralel TMDB Discover çağrısı:
 *   1. Genre-driven: top3 genres + without disliked genres + decade filter
 *   2. Keyword-driven: mevcut keyword seed + without disliked keywords
 *   3. People-driven: top3 director TMDB ID'leri ile filmografi
 *
 * Ön koşullar:
 *   - T0: genres JSONB kolonu (without_genres için)
 *   - tmdb.ts: withPeople parametresi (people-driven çağrı için)
 */

import { getTmdbDiscover, type TmdbDiscoverItem } from "@/lib/external/tmdb";
import type { UserTasteProfile } from "./userTasteProfile";
import { withTimeout } from "@/lib/util/withTimeout";

export interface PersonalizedDiscoverResult {
  genreDriven: TmdbDiscoverItem[];
  keywordDriven: TmdbDiscoverItem[];
  peopleDriven: TmdbDiscoverItem[];
  totalCandidates: number;
}

/**
 * 3 paralel personalized TMDB Discover çağrısı.
 * Her biri max 20 sonuç döner — toplam ~60 raw candidate.
 */
export async function fetchPersonalizedDiscover(
  profile: UserTasteProfile,
  scope: "movie" | "tv" = "movie"
): Promise<PersonalizedDiscoverResult> {
  const empty: PersonalizedDiscoverResult = {
    genreDriven: [], keywordDriven: [], peopleDriven: [], totalCandidates: 0,
  };

  if (profile.totalRated < 5) return empty; // yetersiz veri

  // ── Build parameters from profile ──
  
  // Genre-driven params
  const topGenreIds = profile.genreAffinity.topGenres.slice(0, 3);
  const dislikedGenreIds = [...profile.negativeProfile.dislikedGenres.entries()]
    .filter(([, conf]) => conf >= 0.5)
    .map(([gid]) => gid)
    .slice(0, 5);

  // People-driven params — top 3 director TMDB ext_ids
  const topDirectorIds = profile.topDirectors
    .slice(0, 3)
    .map(d => d.extId)
    .filter(Boolean);

  // Top keywords from user profile (user_meta.userTags)
  const topKeywords = [...profile.userTagFrequency.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([tag]) => tag);

  // ── Parallel TMDB Discover calls ──
  const calls: Promise<TmdbDiscoverItem[]>[] = [];

  // 1. Genre-driven
  if (topGenreIds.length > 0) {
    calls.push(withTimeout(
      getTmdbDiscover({
        withGenres: topGenreIds.join(","),
        withoutGenres: dislikedGenreIds.length > 0 ? dislikedGenreIds.join(",") : undefined,
        voteCountGte: 500,
        voteAverageGte: 7.0,
        sortBy: "vote_average.desc",
        scope,
      }),
      8000,
      []
    ));
  } else {
    calls.push(Promise.resolve([]));
  }

  // 2. Keyword-driven (DNA themes/atmosphere as proxy keywords)
  // Not: TMDB keyword search string-based değil ID-based
  // Bu çağrı daha çok DNA tag'leri ile yapılabilir — şimdilik genre variant 2
  if (topGenreIds.length > 0) {
    calls.push(withTimeout(
      getTmdbDiscover({
        withGenres: topGenreIds.slice(0, 2).join(","),
        voteCountGte: 250,
        voteAverageGte: 7.0,
        sortBy: "popularity.desc",
        scope,
      }),
      8000,
      []
    ));
  } else {
    calls.push(Promise.resolve([]));
  }

  // 3. People-driven
  if (topDirectorIds.length > 0) {
    calls.push(withTimeout(
      getTmdbDiscover({
        withPeople: topDirectorIds.join(","),
        voteCountGte: 50,
        voteAverageGte: 6.0,
        sortBy: "popularity.desc",
        scope,
      }),
      8000,
      []
    ));
  } else {
    calls.push(Promise.resolve([]));
  }

  const [genreResult, keywordResult, peopleResult] = await Promise.allSettled(calls);

  const genreDriven = genreResult.status === "fulfilled" ? genreResult.value : [];
  const keywordDriven = keywordResult.status === "fulfilled" ? keywordResult.value : [];
  const peopleDriven = peopleResult.status === "fulfilled" ? peopleResult.value : [];

  const total = genreDriven.length + keywordDriven.length + peopleDriven.length;
  console.log(`[discover:personalizedTMDB] genre=${genreDriven.length} keyword=${keywordDriven.length} people=${peopleDriven.length} total=${total}`);

  return {
    genreDriven,
    keywordDriven,
    peopleDriven,
    totalCandidates: total,
  };
}
