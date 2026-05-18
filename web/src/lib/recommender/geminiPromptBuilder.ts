/**
 * TASK 7 — Gemini Prompt Builder V2 (Deep Profile).
 *
 * Mevcut yüzeysel prompt'u (6 DNA ekseni + birkaç başlık) değiştirir.
 * Tam UserTasteProfile ile Gemini'ye zengin bağlam gönderir:
 *   - Top 10 loved film + puanlar
 *   - Top 5 disliked film + "UZAK DUR" talimatı
 *   - Top 5 yönetmen + ortalama puan
 *   - Top 5 oyuncu
 *   - Sevilen/sevilmeyen genres
 *   - Decade dağılımı
 *   - DNA eksenleri (mevcut, korunur)
 *   - Custom list adları
 */

import type { UserTasteProfile } from "./userTasteProfile";
import { TMDB_GENRE_NAMES } from "./genreAffinity";

/**
 * Discover prompt V2 — tam profil ile.
 * Token bütçesi: ~2-3K input (8192 output budget fazlasıyla yeter).
 */
export function buildDiscoverPromptV2(
  profile: UserTasteProfile,
  existingTitles: string[] = [],
  count: number = 15
): string {
  const parts: string[] = [];

  // ── System context ──
  parts.push(`You are a hyper-personalized film curator for a single user. Your job is to recommend exactly ${count} films that this specific user would rate 8+ out of 10. Every recommendation must be strongly justified by the user's taste data below. Do NOT recommend popular films unless they match the profile.`);

  // ── DNA axes ──
  if (profile.dna) {
    const d = profile.dna;
    parts.push(`\n## User's DNA Profile (0-10 scale)`);
    parts.push(`- Pacing: ${d.pacing ?? "?"} | Mood: ${d.mood ?? "?"} | Complexity: ${d.complexity ?? "?"} | Visuality: ${d.visuality ?? "?"}`);
    if ("atmosphere" in d && Array.isArray(d.atmosphere) && d.atmosphere.length > 0) {
      parts.push(`- Preferred atmosphere: ${d.atmosphere.join(", ")}`);
    }
    if ("themes" in d && Array.isArray(d.themes) && d.themes.length > 0) {
      parts.push(`- Preferred themes: ${d.themes.join(", ")}`);
    }
  }

  // ── Top rated films (strong positive signal) ──
  if (profile.topRated.length > 0) {
    parts.push(`\n## Films This User LOVES (rated 8-10)`);
    for (const r of profile.topRated.slice(0, 10)) {
      parts.push(`- "${r.title}" → ${r.rating}/10`);
    }
    parts.push(`Use these as taste anchors. Recommend films with similar directors, themes, tone, and era.`);
  }

  // ── Low rated films (negative signal) ──
  if (profile.lowRated.length > 0) {
    parts.push(`\n## Films This User DISLIKES (rated 1-4) — AVOID similar films!`);
    for (const r of profile.lowRated.slice(0, 5)) {
      parts.push(`- "${r.title}" → ${r.rating}/10`);
    }
    parts.push(`⚠️ Do NOT recommend films similar to these in tone, genre, or style.`);
  }

  // ── Top directors ──
  if (profile.topDirectors.length > 0) {
    parts.push(`\n## Favorite Directors`);
    for (const d of profile.topDirectors.slice(0, 5)) {
      parts.push(`- ${d.name} (affinity: ${d.affinityScore.toFixed(1)}, ${d.interactionCount} films rated)`);
    }
    parts.push(`Prioritize films by these directors or directors with similar style.`);
  }

  // ── Top actors ──
  if (profile.topActors.length > 0) {
    parts.push(`\n## Favorite Actors`);
    for (const a of profile.topActors.slice(0, 5)) {
      parts.push(`- ${a.name} (affinity: ${a.affinityScore.toFixed(1)})`);
    }
  }

  // ── Genre preferences ──
  const likedGenres = profile.genreAffinity.topGenres
    .map(gid => TMDB_GENRE_NAMES[gid])
    .filter(Boolean);
  const dislikedGenres = [...profile.negativeProfile.dislikedGenres.entries()]
    .filter(([, conf]) => conf >= 0.5)
    .map(([gid]) => TMDB_GENRE_NAMES[gid])
    .filter(Boolean);

  if (likedGenres.length > 0) {
    parts.push(`\n## Genre Preferences`);
    parts.push(`- Loves: ${likedGenres.join(", ")}`);
    if (dislikedGenres.length > 0) {
      parts.push(`- Dislikes: ${dislikedGenres.join(", ")} — AVOID these genres`);
    }
  }

  // ── Disliked directors ──
  if (profile.negativeProfile.dislikedDirectors.size > 0) {
    parts.push(`\n## Disliked Directors — do NOT recommend their films`);
    const dirNames = [...profile.negativeProfile.dislikedDirectors].slice(0, 5);
    parts.push(`- ${dirNames.join(", ")}`);
  }

  // ── Hated tags ──
  if (profile.negativeProfile.hatedTags.size > 0) {
    const tags = [...profile.negativeProfile.hatedTags].slice(0, 8);
    parts.push(`\n## Disliked Themes/Atmosphere — avoid films with these tags`);
    parts.push(`- ${tags.join(", ")}`);
  }

  // ── Custom lists ──
  if (profile.customListNames.length > 0) {
    parts.push(`\n## User's Custom Lists (imported from Letterboxd/Serializd)`);
    parts.push(`- ${profile.customListNames.slice(0, 10).join(", ")}`);
  }

  // ── User tags ──
  if (profile.userTagFrequency.size > 0) {
    const topTags = [...profile.userTagFrequency.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => tag);
    parts.push(`\n## User's Frequent Tags`);
    parts.push(`- ${topTags.join(", ")}`);
  }

  // ── Exclude already known titles ──
  if (existingTitles.length > 0) {
    parts.push(`\n## Already in library — do NOT recommend these:`);
    parts.push(existingTitles.slice(0, 30).join(", "));
  }

  // ── Output format ──
  parts.push(`\n## Output Format`);
  parts.push(`Return a JSON array of exactly ${count} objects:`);
  parts.push(`[{"title": "Film Title", "year": 2024, "reason": "1-sentence explanation connecting to user's taste profile"}]`);
  parts.push(`Each "reason" MUST reference specific data from the profile above (director name, genre, similar loved film, etc.).`);
  parts.push(`Do NOT include any films the user already has in their library.`);
  parts.push(`Prioritize quality over popularity. Include hidden gems that match the profile.`);

  return parts.join("\n");
}
