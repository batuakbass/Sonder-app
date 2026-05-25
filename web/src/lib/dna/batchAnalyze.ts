/**
 * Wave 16 — Shared DNA batch analysis core.
 *
 * Extracted from:
 *   - web/src/app/api/movies/analyze-dna-batch/route.ts
 *   - web/src/app/api/series/analyze-dna-batch/route.ts
 *
 * Both route handlers and the libraryEnrichment Inngest function call this.
 * The route handlers still own HTTP auth/validation; this module owns the
 * Gemini call + TMDB context fetch + Supabase DNA persist.
 */

import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { DNA_ANCHORS, DNA_TAG_RULES, MOVIES_FEW_SHOT, SERIES_FEW_SHOT } from "@/lib/prompts/dna/calibration";
import { getMovieKeywords, getSeriesKeywords } from "@/lib/external/tmdb";
import { extractMovieSymbolic, extractSeriesSymbolic, formatSymbolicBlock } from "@/lib/recommender/symbolicFeatures";
import { aiConfig } from "@/lib/ai/router";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { persistCanonicalTags } from "@/lib/recommender/canonicalTagPersist";

const TMDB_BASE = "https://api.themoviedb.org/3";
const MAX_BATCH = 15;

export interface DnaBatchItem {
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
}

export interface DnaResult {
  pacing: number;
  mood: number;
  complexity: number;
  visuality: number;
  atmosphere: string[];
  themes: string[];
  cinematography: string[];
  dialogueDensity?: number;
  narrativeLinearity?: number;
  emotionalIntensity?: number;
  realismLevel?: number;
}

export interface BatchAnalyzeResult {
  dnas: Record<number, DnaResult>;
  failedIds: number[];
  processed: number;
  requested: number;
}

function clampDna(d: Partial<DnaResult>): DnaResult {
  return {
    pacing: Math.max(0, Math.min(10, d.pacing ?? 5)),
    mood: Math.max(0, Math.min(10, d.mood ?? 5)),
    complexity: Math.max(0, Math.min(10, d.complexity ?? 5)),
    visuality: Math.max(0, Math.min(10, d.visuality ?? 5)),
    atmosphere: Array.isArray(d.atmosphere) ? d.atmosphere.slice(0, 3) : [],
    themes: Array.isArray(d.themes) ? d.themes.slice(0, 3) : [],
    cinematography: Array.isArray(d.cinematography) ? d.cinematography.slice(0, 3) : [],
    dialogueDensity: typeof d.dialogueDensity === "number" ? Math.max(0, Math.min(10, d.dialogueDensity)) : undefined,
    narrativeLinearity: typeof d.narrativeLinearity === "number" ? Math.max(0, Math.min(10, d.narrativeLinearity)) : undefined,
    emotionalIntensity: typeof d.emotionalIntensity === "number" ? Math.max(0, Math.min(10, d.emotionalIntensity)) : undefined,
    realismLevel: typeof d.realismLevel === "number" ? Math.max(0, Math.min(10, d.realismLevel)) : undefined,
  };
}

async function fetchTmdbDetail(tmdbId: number, apiKey: string, scope: "movie" | "series") {
  const path = scope === "movie" ? `movie/${tmdbId}` : `tv/${tmdbId}`;
  try {
    const res = await fetch(
      `${TMDB_BASE}/${path}?api_key=${apiKey}&language=en-US&append_to_response=credits`,
      { next: { revalidate: 86400 } }
    );
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

async function buildItemContextBlock(
  item: DnaBatchItem,
  idx: number,
  scope: "movie" | "series",
  tmdbKey: string | undefined
): Promise<string> {
  const label = scope === "movie" ? "Film" : "Dizi";
  let block = `${label} #${idx + 1} — tmdbId: ${item.tmdbId}\nBaşlık: "${item.title}"`;

  if (tmdbKey) {
    try {
      const keywordsFn = scope === "movie" ? getMovieKeywords : getSeriesKeywords;
      const [details, keywords] = await Promise.all([
        fetchTmdbDetail(item.tmdbId, tmdbKey, scope),
        keywordsFn(item.tmdbId).catch(() => []),
      ]);
      if (details) {
        const genres = (details.genres as { name: string }[] | undefined)
          ?.map((g) => g.name)
          .join(", ") || "";
        const year =
          (details.release_date || details.first_air_date)?.split("-")[0] || "";
        const overview = ((details.overview as string) || "").slice(0, 250);

        if (scope === "movie") {
          const director = (details.credits?.crew as { job: string; name: string }[] | undefined)
            ?.find((c) => c.job === "Director")?.name || "";
          const runtime = details.runtime ? `${details.runtime} dakika` : "";
          block = `${label} #${idx + 1} — tmdbId: ${item.tmdbId}
Başlık: "${item.title}" (${year})
Türler: ${genres}
Yönetmen: ${director}
Süre: ${runtime}
Özet: ${overview}`;
          const sym = extractMovieSymbolic(details, keywords);
          const symBlock = formatSymbolicBlock(sym);
          if (symBlock) block += "\n" + symBlock;
        } else {
          const creator = (details.created_by as { name: string }[] | undefined)?.[0]?.name || "";
          const runtime = details.episode_run_time?.[0]
            ? `${details.episode_run_time[0]} dakika/bölüm`
            : "";
          block = `${label} #${idx + 1} — tmdbId: ${item.tmdbId}
Başlık: "${item.title}" (${year})
Türler: ${genres}
Yaratıcı: ${creator}
Süre: ${runtime}
Özet: ${overview}`;
          const sym = extractSeriesSymbolic(details, keywords);
          const symBlock = formatSymbolicBlock(sym);
          if (symBlock) block += "\n" + symBlock;
        }
      }
    } catch {
      // TMDB hatası tolere — title ile devam
    }
  }

  const signals: string[] = [];
  if (typeof item.userRating === "number" && item.userRating > 0)
    signals.push(`puan ${item.userRating}/10`);
  if (item.userTags?.length)
    signals.push(`etiketler: ${item.userTags.slice(0, 5).join(", ")}`);
  if (item.userReview?.trim())
    signals.push(`yorum: "${item.userReview.trim().slice(0, 200)}"`);
  if (signals.length > 0) block += `\nKULLANICI SİNYALİ: ${signals.join(" | ")}`;

  return block;
}

/**
 * Core DNA batch analysis — calls Gemini and returns dna map + failedIds.
 * Does NOT persist to DB — caller is responsible for persistence.
 */
export async function analyzeDnaBatchCore(
  scope: "movie" | "series",
  items: DnaBatchItem[]
): Promise<BatchAnalyzeResult> {
  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) throw new Error("GEMINI_API_KEY missing");

  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;

  const safeItems = items.slice(0, MAX_BATCH);

  // Build TMDB context blocks
  const itemContexts = await Promise.all(
    safeItems.map((item, idx) => buildItemContextBlock(item, idx, scope, tmdbKey))
  );

  const fewShot = scope === "movie" ? MOVIES_FEW_SHOT : SERIES_FEW_SHOT;
  const label = scope === "movie" ? "film" : "dizi";
  const labelPlural = scope === "movie" ? "FİLMLER" : "DİZİLER";

  const itemsBlock = itemContexts.join("\n\n---\n\n");
  const prompt = `Sen kıdemli bir sinema eleştirmeni ve ${label} analistisin. Aşağıdaki ${itemContexts.length} ${label}in DNA'sını TEK SEFERDE analiz et.

${DNA_ANCHORS}

${DNA_TAG_RULES}

${fewShot}

ŞİMDİ ANALİZ EDİLECEK ${labelPlural} (toplam ${itemContexts.length} adet — her biri için ayrı bir DNA döndür, tmdbId ile eşleştir):

${itemsBlock}

ÇIKTI FORMATI — sadece tek satır geçerli JSON, başka açıklama yok:
{"results":[{"tmdbId":<id1>,"dna":{"pacing":<0-10>,"mood":<0-10>,"complexity":<0-10>,"visuality":<0-10>,"atmosphere":[<0-3 etiket>],"themes":[<0-3 etiket>],"cinematography":[<0-3 etiket>],"dialogueDensity":<0-10, opsiyonel>,"narrativeLinearity":<0-10, opsiyonel>,"emotionalIntensity":<0-10, opsiyonel>,"realismLevel":<0-10, opsiyonel>}},...]}

KURALLAR:
- TAM olarak ${itemContexts.length} eleman olmalı.
- tmdbId'ler yukarıdaki sıralamada KORUNMUŞ olarak gelmeli.
- Markdown, code block, yorum YAZMA.`;

  const config = aiConfig("dna-batch");
  const rawText = await callGemini(geminiKey, prompt, {
    model: config.model,
    temperature: config.temperature,
    maxOutputTokens: config.maxOutputTokens,
    maxRetries: config.maxRetries,
    jsonMode: config.jsonMode,
  });

  const parsed = parseGeminiJSON<{ results: Array<{ tmdbId: number; dna: Partial<DnaResult> }> }>(rawText);

  const dnas: Record<number, DnaResult> = {};
  const failedIds: number[] = [];
  const requestedIds = new Set(safeItems.map((i) => i.tmdbId));

  if (parsed && Array.isArray(parsed.results)) {
    for (const r of parsed.results) {
      if (typeof r.tmdbId !== "number" || !requestedIds.has(r.tmdbId)) continue;
      if (!r.dna || typeof r.dna !== "object") {
        failedIds.push(r.tmdbId);
        continue;
      }
      dnas[r.tmdbId] = clampDna(r.dna);
    }
    for (const id of requestedIds) {
      if (!(id in dnas) && !failedIds.includes(id)) failedIds.push(id);
    }
  } else {
    safeItems.forEach((i) => failedIds.push(i.tmdbId));
  }

  // ── 2026-05 — Anahtar kelime mimarisi: batch kanonik tag persist (best-effort) ──
  // Promise.allSettled ile fire-and-survive — persist hatası batch sonucunu bozmaz.
  await Promise.allSettled(
    Object.entries(dnas).map(([tmdbIdStr, dna]) =>
      persistCanonicalTags(scope, Number(tmdbIdStr), dna)
    )
  );

  return {
    dnas,
    failedIds,
    processed: Object.keys(dnas).length,
    requested: safeItems.length,
  };
}

/**
 * Fetch items without DNA for a user in a given scope.
 * Returns id, title, tmdb_id for items where dna IS NULL.
 */
export async function fetchItemsWithoutDna(
  userId: string,
  scope: "movies" | "series"
): Promise<Array<{ id: string; title: string; tmdbId: number }>> {
  const sb = getSupabaseAdmin();
  if (!sb) return [];

  const { data, error } = await sb
    .from(scope)
    .select("id, title, tmdb_id")
    .eq("user_id", userId)
    .is("dna", null)
    .limit(500);

  if (error) {
    console.error(`[batchAnalyze] fetchItemsWithoutDna error (${scope}):`, error.message);
    return [];
  }

  return (data ?? []).map((row: { id: string; title: string; tmdb_id: number }) => ({
    id: row.id,
    title: row.title,
    tmdbId: row.tmdb_id,
  }));
}

/**
 * Run DNA analysis for a batch of items and persist results to Supabase.
 * Used by the libraryEnrichment Inngest function.
 */
export async function callAnalyzeDnaBatch(
  userId: string,
  scope: "movies" | "series",
  items: Array<{ id: string; title: string; tmdbId: number }>
): Promise<void> {
  const sb = getSupabaseAdmin();

  const batchItems: DnaBatchItem[] = items.map((i) => ({
    tmdbId: i.tmdbId,
    title: i.title,
  }));

  const innerScope = scope === "movies" ? "movie" : "series";
  let result: BatchAnalyzeResult;
  try {
    result = await analyzeDnaBatchCore(innerScope, batchItems);
  } catch (err) {
    console.error("[batchAnalyze] callAnalyzeDnaBatch error:", err);
    return;
  }

  if (!sb || Object.keys(result.dnas).length === 0) return;

  // Persist each DNA back to the table row
  for (const [tmdbIdStr, dna] of Object.entries(result.dnas)) {
    const tmdbId = Number(tmdbIdStr);
    await sb
      .from(scope)
      .update({ dna })
      .eq("user_id", userId)
      .eq("tmdb_id", tmdbId)
      .then(undefined, (err: unknown) => {
        console.error(`[batchAnalyze] persist dna tmdb_id=${tmdbId}:`, err);
      });
  }
}
