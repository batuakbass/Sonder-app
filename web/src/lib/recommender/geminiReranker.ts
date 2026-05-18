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
  topN: number
): string {
  const parts: string[] = [];

  parts.push(`You are a final-stage film curator. Below is a user's taste profile and ${candidates.length} pre-scored candidates. Select the TOP ${topN} films that best match this user's specific taste. For each selected film, write a 1-sentence "why this film" explanation referencing the user's profile data.`);

  // Profile summary (compact)
  parts.push(`\n## User Profile Summary`);
  if (profile.topRated.length > 0) {
    const loved = profile.topRated.slice(0, 5).map(r => `${r.title} (${r.rating})`).join(", ");
    parts.push(`Loved: ${loved}`);
  }
  if (profile.topDirectors.length > 0) {
    const dirs = profile.topDirectors.slice(0, 3).map(d => d.name).join(", ");
    parts.push(`Fav directors: ${dirs}`);
  }
  const likedGenres = profile.genreAffinity.topGenres.slice(0, 3).map(g => TMDB_GENRE_NAMES[g]).filter(Boolean);
  if (likedGenres.length > 0) {
    parts.push(`Genres: ${likedGenres.join(", ")}`);
  }
  const dislikedGenres = [...profile.negativeProfile.dislikedGenres.entries()]
    .filter(([, c]) => c >= 0.5).map(([g]) => TMDB_GENRE_NAMES[g]).filter(Boolean);
  if (dislikedGenres.length > 0) {
    parts.push(`Avoids: ${dislikedGenres.join(", ")}`);
  }

  // Candidates
  parts.push(`\n## Candidates (pre-scored, algorithmic order)`);
  for (const c of candidates) {
    const signals = c.topSignals.map(s => `${s.signal}:${s.score.toFixed(2)}`).join(", ");
    parts.push(`${c.algorithmicRank}. "${c.title}" (${c.year}) [${signals}]`);
    parts.push(`   ${c.overview.slice(0, 120)}...`);
  }

  parts.push(`\n## Output`);
  parts.push(`Return a JSON array of exactly ${topN} objects in your recommended order:`);
  parts.push(`[{"extId": "12345", "title": "Film", "reason": "Because you loved X by same director..."}]`);
  parts.push(`Each reason MUST reference specific user profile data. Be specific, not generic.`);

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
  topN: number = 10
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
    const prompt = buildRerankPrompt(candidates, profile, topN);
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
