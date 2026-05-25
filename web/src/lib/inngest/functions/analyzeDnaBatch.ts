import { inngest } from "../client";
import type { AnalyzeDnaBatchPayload } from "../types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { aiConfig } from "@/lib/ai/router";
import { DNA_ANCHORS, DNA_TAG_RULES, MOVIES_FEW_SHOT } from "@/lib/prompts/dna/calibration";
import { getMovieKeywords } from "@/lib/external/tmdb";
import { extractMovieSymbolic, formatSymbolicBlock } from "@/lib/recommender/symbolicFeatures";
import { persistCanonicalTags } from "@/lib/recommender/canonicalTagPersist";

const TMDB_BASE = "https://api.themoviedb.org/3";
const MAX_BATCH = 15; // FAZ 2.3 revize: 25 → 15 (truncation marjı)

async function fetchTmdbDetails(tmdbId: number, apiKey: string, kind: "movie" | "series") {
  const path = kind === "movie" ? `movie/${tmdbId}` : `tv/${tmdbId}`;
  const res = await fetch(
    `${TMDB_BASE}/${path}?api_key=${apiKey}&language=en-US&append_to_response=credits`,
    { next: { revalidate: 86400 } }
  );
  if (!res.ok) return null;
  return res.json();
}

interface BatchItem {
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
}

interface Dna {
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

function clampDna(d: Partial<Dna>): Dna {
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

export const analyzeDnaBatchFn = inngest.createFunction(
  {
    id: "analyze-dna-batch",
    retries: 1,
    concurrency: { limit: 5 },
    triggers: [{ event: "dna.batch.requested" }],
  },
  async ({ event, step }) => {
    const { jobId, scope, items } = event.data as AnalyzeDnaBatchPayload;
    const sb = getSupabaseAdmin();

    // Step 1: Mark running
    await step.run("mark-running", async () => {
      if (sb) await sb.from("jobs").update({ status: "running", started_at: new Date().toISOString() }).eq("id", jobId);
    });

    const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY;
    if (!geminiKey) {
      if (sb) await sb.from("jobs").update({ status: "failed", error: "GEMINI_API_KEY missing", finished_at: new Date().toISOString() }).eq("id", jobId);
      return { ok: false };
    }

    const safeItems = items.slice(0, MAX_BATCH);

    // Step 2: TMDB context fetch (parallel)
    const itemContexts = await step.run("fetch-tmdb-context", async () => {
      return Promise.all(safeItems.map(async (item: BatchItem, idx: number) => {
        let block = `${scope === "movie" ? "Film" : "Dizi"} #${idx + 1} — tmdbId: ${item.tmdbId}\nBaşlık: "${item.title}"`;
        if (tmdbKey) {
          try {
            const [details, keywords] = await Promise.all([
              fetchTmdbDetails(item.tmdbId, tmdbKey, scope),
              getMovieKeywords(item.tmdbId).catch(() => []),
            ]);
            if (details) {
              const genres = (details.genres as { name: string }[])?.map((g) => g.name).join(", ") || "";
              const year = (details.release_date || details.first_air_date)?.split("-")[0] || "";
              const overview = (details.overview as string || "").slice(0, 250);
              block = `${scope === "movie" ? "Film" : "Dizi"} #${idx + 1} — tmdbId: ${item.tmdbId}\nBaşlık: "${item.title}" (${year})\nTürler: ${genres}\nÖzet: ${overview}`;
              const sym = extractMovieSymbolic(details, keywords);
              const symBlock = formatSymbolicBlock(sym);
              if (symBlock) block += "\n" + symBlock;
            }
          } catch { /* TMDB hatası tolere */ }
        }
        const sigs: string[] = [];
        if (typeof item.userRating === "number" && item.userRating > 0) sigs.push(`puan ${item.userRating}/10`);
        if (item.userTags?.length) sigs.push(`etiketler: ${item.userTags.slice(0, 5).join(", ")}`);
        if (item.userReview?.trim()) sigs.push(`yorum: "${item.userReview.trim().slice(0, 200)}"`);
        if (sigs.length) block += `\nKULLANICI SİNYALİ: ${sigs.join(" | ")}`;
        return { tmdbId: item.tmdbId, block };
      }));
    });

    // Step 3: Gemini batch call
    const cfg = aiConfig("dna-batch");
    const itemsBlock = itemContexts.map((c: { tmdbId: number; block: string }) => c.block).join("\n\n---\n\n");
    const prompt = `Sen kıdemli bir sinema eleştirmenisin. Aşağıdaki ${itemContexts.length} ${scope === "movie" ? "filmin" : "dizinin"} DNA'sını TEK SEFERDE analiz et.\n\n${DNA_ANCHORS}\n\n${DNA_TAG_RULES}\n\n${MOVIES_FEW_SHOT}\n\nANALİZ EDİLECEK:\n\n${itemsBlock}\n\nÇIKTI: tek satır JSON, başka açıklama yok:\n{"results":[{"tmdbId":<id>,"dna":{...}},...]}\n\nKURAL: TAM ${itemContexts.length} eleman, tmdbId'ler input sırasını koru, markdown YAZMA.`;

    const dnas: Record<number, Dna> = {};
    let failedIds: number[] = [];

    try {
      const rawText = await step.run("gemini-call", async () => {
        return await callGemini(geminiKey, prompt, {
          model: cfg.model, temperature: cfg.temperature,
          maxOutputTokens: cfg.maxOutputTokens, jsonMode: cfg.jsonMode,
          maxRetries: cfg.maxRetries,
        });
      });

      // FAZ 2.3 revize: truncation tespiti — } ile bitmiyorsa veya results parse edilemezse partial accept, retry YOK
      const trimmed = rawText.trim();
      const looksTruncated = !trimmed.endsWith("}") && !trimmed.endsWith("]");
      const parsed = parseGeminiJSON<{ results: Array<{ tmdbId: number; dna: Partial<Dna> }> }>(rawText);

      if (parsed && Array.isArray(parsed.results)) {
        const requestedIds: Set<number> = new Set(safeItems.map((i: BatchItem) => i.tmdbId));
        for (const r of parsed.results) {
          if (typeof r.tmdbId !== "number" || !requestedIds.has(r.tmdbId)) continue;
          if (!r.dna) { failedIds.push(r.tmdbId); continue; }
          dnas[r.tmdbId] = clampDna(r.dna);
        }
        requestedIds.forEach((id: number) => {
          if (!(id in dnas) && !failedIds.includes(id)) failedIds.push(id);
        });
      } else {
        failedIds = safeItems.map((i: BatchItem) => i.tmdbId);
      }

      if (looksTruncated) {
        console.warn("[analyze-dna-batch] Output likely truncated", { jobId, processed: Object.keys(dnas).length, failed: failedIds.length });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unknown";
      if (sb) await sb.from("jobs").update({ status: "failed", error: msg, finished_at: new Date().toISOString() }).eq("id", jobId);
      throw err;
    }

    // Step 4: Persist result
    await step.run("persist-result", async () => {
      if (sb) {
        await sb.from("jobs").update({
          status: Object.keys(dnas).length > 0 ? "completed" : "failed",
          result: { dnas, failedIds, processed: Object.keys(dnas).length, requested: safeItems.length },
          finished_at: new Date().toISOString(),
        }).eq("id", jobId);
      }
    });

    // Step 5: 2026-05 — Anahtar kelime mimarisi: kanonik tag persist (best-effort)
    await step.run("persist-canonical-tags", async () => {
      await Promise.allSettled(
        Object.entries(dnas).map(([tmdbIdStr, dna]) =>
          persistCanonicalTags(scope, Number(tmdbIdStr), dna)
        )
      );
    });

    return { ok: true, processed: Object.keys(dnas).length, failed: failedIds.length };
  }
);
