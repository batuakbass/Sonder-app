/**
 * Batch DNA analiz endpoint — FAZ 2.3.
 *
 * Tek Gemini çağrısında 10-25 film analiz eder. 1M context'i kullanır.
 * Maliyet: 1 çağrı = N ayrı çağrı / ~%85 düşüş.
 *
 * Frontend: Yeni eklenen filmler için arka planda batch processor çalıştırır
 * (örn: gece cron veya kullanıcı online'ken queue).
 */

import { requireAuth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import type { MovieDNA } from "@/store/useMovieStore";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { DNA_ANCHORS, DNA_TAG_RULES, MOVIES_FEW_SHOT } from "@/lib/prompts/dna/calibration";
import { getMovieKeywords } from "@/lib/external/tmdb";
import { extractMovieSymbolic, formatSymbolicBlock } from "@/lib/recommender/symbolicFeatures";
import { aiConfig } from "@/lib/ai/router";

export const maxDuration = 60;

const TMDB_BASE = "https://api.themoviedb.org/3";
const MAX_ITEMS_PER_BATCH = 15; // FAZ 2.3 revize: 25→15 (truncation marjı; daha büyük batch async endpoint'inde)

interface BatchItem {
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
}

interface BatchBody {
  items: BatchItem[];
}

interface ItemContext {
  tmdbId: number;
  contextBlock: string; // Filme özel "Film #N — tmdbId: X..." bloğu
}

async function fetchTmdbDetails(tmdbId: number, apiKey: string) {
  const res = await fetch(
    `${TMDB_BASE}/movie/${tmdbId}?api_key=${apiKey}&language=en-US&append_to_response=credits`,
    { next: { revalidate: 86400 } }
  );
  if (!res.ok) return null;
  return res.json();
}

function clampDna(d: Partial<MovieDNA>): MovieDNA {
  return {
    pacing: Math.max(0, Math.min(10, d.pacing ?? 5)),
    mood: Math.max(0, Math.min(10, d.mood ?? 5)),
    complexity: Math.max(0, Math.min(10, d.complexity ?? 5)),
    visuality: Math.max(0, Math.min(10, d.visuality ?? 5)),
    atmosphere: Array.isArray(d.atmosphere) ? d.atmosphere.slice(0, 3) : [],
    themes: Array.isArray(d.themes) ? d.themes.slice(0, 3) : [],
    cinematography: Array.isArray(d.cinematography) ? d.cinematography.slice(0, 3) : [],
  };
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  const geminiKey = process.env.GEMINI_API_KEY;
  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;

  if (!geminiKey) {
    return NextResponse.json({ error: "GEMINI_API_KEY eksik." }, { status: 503 });
  }

  let body: BatchBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const items = (Array.isArray(body.items) ? body.items : [])
    .filter((it) => typeof it.tmdbId === "number" && typeof it.title === "string")
    .slice(0, MAX_ITEMS_PER_BATCH);

  if (items.length === 0) {
    return NextResponse.json({ error: "items dizisi boş veya geçersiz." }, { status: 400 });
  }

  // ─── Adım 1: TMDB detail + keywords paralel çek ───
  const itemContexts: ItemContext[] = await Promise.all(
    items.map(async (item, idx) => {
      let block = `Film #${idx + 1} — tmdbId: ${item.tmdbId}\nBaşlık: "${item.title}"`;

      if (tmdbKey) {
        try {
          const [details, keywords] = await Promise.all([
            fetchTmdbDetails(item.tmdbId, tmdbKey),
            getMovieKeywords(item.tmdbId).catch(() => []),
          ]);
          if (details) {
            const genres = (details.genres as { name: string }[])?.map((g) => g.name).join(", ") || "";
            const director = (details.credits?.crew as { job: string; name: string }[])
              ?.find((c) => c.job === "Director")?.name || "";
            const overview = (details.overview as string || "").slice(0, 250); // batch'te kısa tut
            const runtime = details.runtime ? `${details.runtime} dakika` : "";
            const year = details.release_date?.split("-")[0] || "";

            block = `Film #${idx + 1} — tmdbId: ${item.tmdbId}
Başlık: "${item.title}" (${year})
Türler: ${genres}
Yönetmen: ${director}
Süre: ${runtime}
Özet: ${overview}`;

            const symbolic = extractMovieSymbolic(details, keywords);
            const symBlock = formatSymbolicBlock(symbolic);
            if (symBlock) block += "\n" + symBlock;
          }
        } catch {
          // TMDB hatası → sadece title ile devam
        }
      }

      // Kullanıcı sinyali (kısa)
      const signals: string[] = [];
      if (typeof item.userRating === "number" && item.userRating > 0) signals.push(`puan ${item.userRating}/10`);
      if (item.userTags?.length) signals.push(`etiketler: ${item.userTags.slice(0, 5).join(", ")}`);
      if (item.userReview && item.userReview.trim()) signals.push(`yorum: "${item.userReview.trim().slice(0, 200)}"`);
      if (signals.length > 0) block += `\nKULLANICI SİNYALİ: ${signals.join(" | ")}`;

      return { tmdbId: item.tmdbId, contextBlock: block };
    })
  );

  // ─── Adım 2: Single batch prompt ───
  const itemsBlock = itemContexts.map((c) => c.contextBlock).join("\n\n---\n\n");

  const prompt = `Sen kıdemli bir sinema eleştirmeni ve film analistisin. Aşağıdaki ${itemContexts.length} filmin DNA'sını TEK SEFERDE analiz et.

${DNA_ANCHORS}

${DNA_TAG_RULES}

${MOVIES_FEW_SHOT}

ŞİMDİ ANALİZ EDİLECEK FİLMLER (toplam ${itemContexts.length} adet — her biri için ayrı bir DNA döndür, tmdbId ile eşleştir):

${itemsBlock}

ÇIKTI FORMATI — sadece tek satır geçerli JSON, başka açıklama yok:
{"results":[{"tmdbId":<id1>,"dna":{"pacing":<0-10>,"mood":<0-10>,"complexity":<0-10>,"visuality":<0-10>,"atmosphere":[<0-3 etiket>],"themes":[<0-3 etiket>],"cinematography":[<0-3 etiket>]}},...]}

KURALLAR:
- TAM olarak ${itemContexts.length} eleman olmalı.
- tmdbId'ler yukarıdaki sıralamada KORUNMUŞ olarak gelmeli.
- Markdown, code block, yorum YAZMA.`;

  // ─── Adım 3: Gemini batch çağrısı ───
  const config = aiConfig("dna-batch");
  let parsed: { results: Array<{ tmdbId: number; dna: Partial<MovieDNA> }> } | null = null;
  try {
    const rawText = await callGemini(geminiKey, prompt, {
      model: config.model,
      temperature: config.temperature,
      maxOutputTokens: config.maxOutputTokens,
      maxRetries: config.maxRetries,
      jsonMode: config.jsonMode,
    });
    parsed = parseGeminiJSON<{ results: Array<{ tmdbId: number; dna: Partial<MovieDNA> }> }>(rawText);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/movies/analyze-dna-batch] Gemini hatası:", message);

    if (message === "QUOTA_EXHAUSTED") {
      return NextResponse.json({ error: "Günlük AI kotası doldu. Yarın sıfırlanacak (UTC)." }, { status: 429 });
    }
    return NextResponse.json(
      { error: "Batch DNA analizi şu an yapılamıyor. Birkaç saniye sonra tekrar deneyin." },
      { status: 503 }
    );
  }

  if (!parsed || !Array.isArray(parsed.results)) {
    return NextResponse.json({ error: "Gemini geçerli sonuç döndürmedi." }, { status: 503 });
  }

  // ─── Adım 4: Sonuçları map'e dönüştür + clamp ───
  const dnas: Record<number, MovieDNA> = {};
  const failedIds: number[] = [];
  const requestedIds = new Set(items.map((i) => i.tmdbId));

  for (const r of parsed.results) {
    if (typeof r.tmdbId !== "number" || !requestedIds.has(r.tmdbId)) continue;
    if (!r.dna || typeof r.dna !== "object") {
      failedIds.push(r.tmdbId);
      continue;
    }
    dnas[r.tmdbId] = clampDna(r.dna);
  }

  // İstenen ama yanıtta olmayan ID'ler
  for (const id of requestedIds) {
    if (!(id in dnas) && !failedIds.includes(id)) failedIds.push(id);
  }

  return NextResponse.json({
    dnas,
    failedIds,
    processed: Object.keys(dnas).length,
    requested: items.length,
  });
}
