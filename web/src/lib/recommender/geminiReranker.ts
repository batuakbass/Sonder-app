/**
 * TASK 11 — Gemini Profile-Aware Reranker.
 *
 * Top 25 skorlu adayı profil özeti ile Gemini'ye gönderir:
 *   "Kullanıcının zevkine göre top 10 seç + her biri için 'neden bu film' cümlesi üret"
 *
 * Aktif olma koşulu: profile.totalRated >= 10
 * Fallback: Gemini fail → algoritmik skor sırası korunur
 *
 * Token bütçesi: ~4.3K total (Flash 2.0 ucuz, ~2s)
 */

import { callGemini } from "@/lib/gemini";
import { aiConfig } from "@/lib/ai/router";
import type { UserTasteProfile } from "./userTasteProfile";
import { TMDB_GENRE_NAMES } from "./genreAffinity";
import { withTimeout } from "@/lib/util/withTimeout";

// ── Types ─────────────────────────────────────────────────────────────────────

export interface RerankCandidate {
  extId: string;
  title: string;
  year: string;
  overview: string;
  /** Top 3 sinyal kanıtı (explainability için) */
  topSignals: { signal: string; score: number }[];
  /** Algoritmik sıra */
  algorithmicRank: number;
  // Yeni eklenen bilişsel alanlar
  genres?: string[];
  imdbRating?: number;
  directorName?: string;
  themes?: string[];
  atmosphere?: string[];
  cinematography?: string[];
}

export interface RerankResult {
  extId: string;
  title: string;
  /** Gemini tarafından üretilen "neden bu film" cümlesi */
  reason: string;
  /** Rerank sonrası yeni sıra */
  rerankPosition: number;
}

export interface RerankerOutput {
  reranked: RerankResult[];
  /** Gemini kullanıldı mı yoksa fallback mı? */
  source: "gemini-rerank" | "algorithmic-fallback";
}

// ── Min ratings threshold ─────────────────────────────────────────────────────

const MIN_RATINGS_FOR_RERANK = 10;
const RERANK_TIMEOUT_MS = 12_000;

// ── Prompt Builder ────────────────────────────────────────────────────────────

function buildRerankPrompt(
  candidates: RerankCandidate[],
  profile: UserTasteProfile,
  topN: number,
  selectedThemes?: string[],
): string {
  const parts: string[] = [];

  parts.push(`You are a world-class final-stage cinema curator. Below is a user's movie taste profile (including an 8-axis Movie DNA) and ${candidates.length} pre-scored movie candidates. Select the TOP ${topN} films that best match this user's specific deep cinema taste. For each selected film, write a highly personalized, compelling 1-sentence "why this film" explanation in TURKISH.
  
Your ultimate directive is to curate films that perfectly align with the user's movie DNA. The user absolutely loves melankoli (melancholy), visuality masterclass (görsellik), psychological complexity (psikolojik karmaşıklık), narrative depth (anlatısal derinlik), and psychological suspense (psikolojik gerilim). Keep this invariant directive at the core of your cognitive matching.`);

  // Profile summary (compact)
  parts.push(`\n## User Profile Summary`);
  if (profile.topRated.length > 0) {
    const loved = profile.topRated.slice(0, 8).map(r => `${r.title} (${r.rating}/10)`).join(", ");
    parts.push(`Loved Films & Ratings: ${loved}`);
  }
  if (profile.topDirectors.length > 0) {
    const dirs = profile.topDirectors.slice(0, 5).map(d => `${d.name} (affinity: ${d.affinityScore.toFixed(1)})`).join(", ");
    parts.push(`Fav Directors: ${dirs}`);
  }
  if (profile.topActors.length > 0) {
    const actors = profile.topActors.slice(0, 5).map(a => `${a.name} (affinity: ${a.affinityScore.toFixed(1)})`).join(", ");
    parts.push(`Fav Actors: ${actors}`);
  }
  const likedGenres = profile.genreAffinity.topGenres.slice(0, 4).map(g => TMDB_GENRE_NAMES[g]).filter(Boolean);
  if (likedGenres.length > 0) {
    parts.push(`Preferred Genres: ${likedGenres.join(", ")}`);
  }
  const dislikedGenres = [...profile.negativeProfile.dislikedGenres.entries()]
    .filter(([, c]) => c >= 0.5).map(([g]) => TMDB_GENRE_NAMES[g]).filter(Boolean);
  if (dislikedGenres.length > 0) {
    parts.push(`Genres to Avoid: ${dislikedGenres.join(", ")}`);
  }
  if (profile.negativeProfile.dislikedDirectors.size > 0) {
    parts.push(`Avoid Directors (Veto): ${[...profile.negativeProfile.dislikedDirectors].join(", ")}`);
  }

  // 8-axis Movie DNA representation
  if (profile.dna) {
    parts.push(`\n### User Movie DNA (8-Axis Radar Graph, Scale 0-10):`);
    parts.push(`- Tempo (Pacing): ${profile.dna.pacing}/10 (Higher = Fast, Lower = Slow/Contemplative/Atmospheric)`);
    parts.push(`- Ruh Hali (Mood): ${profile.dna.mood}/10 (Higher = Uplifting, Lower = Melancholic/Dark/Tragic)`);
    parts.push(`- Karmaşıklık (Complexity): ${profile.dna.complexity}/10 (Higher = Mind-bending/Complex/Arthouse, Lower = Straightforward/Linear)`);
    parts.push(`- Görsellik (Visuality): ${profile.dna.visuality}/10 (Higher = Stylized/Spectacular/Cinematography masterclass, Lower = Realist/Minimalist)`);
    if (profile.dna.dialogueDensity !== undefined) {
      parts.push(`- Diyalog (Dialogue Density): ${profile.dna.dialogueDensity}/10 (Higher = Dialogue-heavy, Lower = Quiet/Atmospheric)`);
    }
    if (profile.dna.narrativeLinearity !== undefined) {
      parts.push(`- Anlatı (Narrative Linearity): ${profile.dna.narrativeLinearity}/10 (Higher = Non-linear/Experimental, Lower = Linear/Traditional)`);
    }
    if (profile.dna.emotionalIntensity !== undefined) {
      parts.push(`- Duygu (Emotional Intensity): ${profile.dna.emotionalIntensity}/10 (Higher = Heart-wrenching/Intense/Melodramatic, Lower = Detached/Restrained)`);
    }
    if (profile.dna.realismLevel !== undefined) {
      parts.push(`- Gerçekçilik (Realism Level): ${profile.dna.realismLevel}/10 (Higher = Gritty/Documentary-style, Lower = Surreal/Fantastic/Dreamlike)`);
    }
    if (profile.dna.atmosphere && profile.dna.atmosphere.length > 0) {
      parts.push(`- Core Atmospheres: ${profile.dna.atmosphere.join(", ")}`);
    }
    if (profile.dna.themes && profile.dna.themes.length > 0) {
      parts.push(`- Core Themes: ${profile.dna.themes.join(", ")}`);
    }
    if (profile.dna.cinematography && profile.dna.cinematography.length > 0) {
      parts.push(`- Core Cinematography elements: ${profile.dna.cinematography.join(", ")}`);
    }
  }

  // Custom User Tags (Letterboxd/Kozmos tag frequencies)
  if (profile.userTagFrequency && profile.userTagFrequency.size > 0) {
    const sortedTags = [...profile.userTagFrequency.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([t, count]) => `${t} (x${count})`)
      .join(", ");
    parts.push(`User Custom Tag Frequency: ${sortedTags}`);
  }

  // 2026-05: Canonical tag frequency (item_themes tablosundan)
  if (profile.userCanonicalTagFrequency && profile.userCanonicalTagFrequency.size > 0) {
    const sortedCanonical = [...profile.userCanonicalTagFrequency.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([t, score]) => `${t} (w:${score.toFixed(1)})`)
      .join(", ");
    parts.push(`Canonical Theme Preferences (weighted): ${sortedCanonical}`);
  }

  // 2026-05: Selected themes emphasis
  if (selectedThemes && selectedThemes.length > 0) {
    parts.push(`\n### ⚡ CRITICAL: User-Selected Themes`);
    parts.push(`The user has EXPLICITLY selected these themes: [${selectedThemes.join(", ")}]`);
    parts.push(`You MUST strongly prioritize candidates that match these themes. Films matching these themes should be ranked significantly higher. If a candidate's themes/atmosphere/overview aligns with the selected themes, it is a STRONG match.`);
  }

  // Candidates
  parts.push(`\n## Candidates (pre-scored, algorithmic order)`);
  for (const c of candidates) {
    const signals = c.topSignals.map(s => `${s.signal}:${s.score.toFixed(2)}`).join(", ");
    const genresStr = c.genres ? `Genres: ${c.genres.join(", ")}` : "";
    const dirStr = c.directorName ? `Director: ${c.directorName}` : "";
    const imdbStr = c.imdbRating ? `IMDb: ${c.imdbRating}` : "";
    const themesStr = c.themes && c.themes.length > 0 ? `Themes: ${c.themes.join(", ")}` : "";
    const atmStr = c.atmosphere && c.atmosphere.length > 0 ? `Atmosphere: ${c.atmosphere.join(", ")}` : "";
    const cineStr = c.cinematography && c.cinematography.length > 0 ? `Cinematography: ${c.cinematography.join(", ")}` : "";
    
    parts.push(`${c.algorithmicRank}. "${c.title}" (${c.year}) [${signals}] ${imdbStr} ${dirStr} ${genresStr}`);
    if (themesStr || atmStr || cineStr) {
      parts.push(`   Metadata: ${[themesStr, atmStr, cineStr].filter(Boolean).join(" | ")}`);
    }
    parts.push(`   Overview: ${c.overview.slice(0, 200)}...`);
  }

  parts.push(`\n## Output Instructions`);
  parts.push(`Return a JSON array of exactly ${topN} objects in your recommended order, selecting the absolute best masterpieces from the candidates:`);
  parts.push(`[{"extId": "12345", "title": "Film Title", "reason": "Buradaki yönetmenin melankolik tonları ve yavaş temposu, en sevdiğin dramalarla birebir uyuşuyor..."}]`);
  parts.push(`Each reason MUST be a beautiful, professionally written single Turkish sentence that specifically explains why the film is a perfect fit. Do NOT be generic (e.g. avoid 'Çünkü bu filmi beğenebilirsin' or 'IMDb puanı yüksek'). Reference their DNA (e.g., 'tempo', 'görsellik', 'melankoli' etc.) or their favorite directors/actors directly. Write with a tone of authority and deep cinema knowledge.`);

  return parts.join("\n");
}

// ── Main Reranker ─────────────────────────────────────────────────────────────

/**
 * Top 25 algoritmik adayı Gemini ile yeniden sırala.
 *
 * @param candidates - Scoring sonrası top 25 aday
 * @param profile - Kullanıcı profili
 * @param topN - Kaç film dönsün (default 10)
 */
export async function geminiRerank(
  candidates: RerankCandidate[],
  profile: UserTasteProfile,
  topN: number = 10,
  selectedThemes?: string[],
): Promise<RerankerOutput> {
  // Cold start check
  if (profile.totalRated < MIN_RATINGS_FOR_RERANK) {
    return {
      reranked: candidates.slice(0, topN).map((c, i) => ({
        extId: c.extId,
        title: c.title,
        reason: c.topSignals[0]
          ? `Algoritmik eşleşme: ${c.topSignals[0].signal} (${(c.topSignals[0].score * 100).toFixed(0)}%)`
          : "Profil eşleşmesi",
        rerankPosition: i + 1,
      })),
      source: "algorithmic-fallback",
    };
  }

  try {
    const prompt = buildRerankPrompt(candidates, profile, topN, selectedThemes);
    const cfg = aiConfig("discover-seed" as never); // reuse discover-seed config for now
    
    const raw = await withTimeout(
      callGemini(
        process.env.GEMINI_API_KEY ?? "",
        prompt,
        { ...cfg, temperature: 0.3, maxOutputTokens: 2048 }
      ),
      RERANK_TIMEOUT_MS,
      null
    );

    if (!raw) throw new Error("Gemini rerank timeout");

    // Parse response
    const text = typeof raw === "string" ? raw : JSON.stringify(raw);
    const jsonMatch = text.match(/\[[\s\S]*\]/);
    if (!jsonMatch) throw new Error("No JSON array in rerank response");

    const parsed = JSON.parse(jsonMatch[0]) as Array<{ extId?: string; title?: string; reason?: string }>;
    
    const reranked: RerankResult[] = parsed
      .filter(item => item.extId && item.title && item.reason)
      .slice(0, topN)
      .map((item, i) => ({
        extId: item.extId!,
        title: item.title!,
        reason: item.reason!,
        rerankPosition: i + 1,
      }));

    if (reranked.length < topN / 2) {
      throw new Error(`Rerank returned only ${reranked.length} items`);
    }

    return { reranked, source: "gemini-rerank" };
  } catch (err) {
    console.warn("[geminiReranker] Rerank failed, using algorithmic fallback:", err);
    
    return {
      reranked: candidates.slice(0, topN).map((c, i) => ({
        extId: c.extId,
        title: c.title,
        reason: c.topSignals[0]
          ? `Algoritmik eşleşme: ${c.topSignals[0].signal} (${(c.topSignals[0].score * 100).toFixed(0)}%)`
          : "Profil eşleşmesi",
        rerankPosition: i + 1,
      })),
      source: "algorithmic-fallback",
    };
  }
}
