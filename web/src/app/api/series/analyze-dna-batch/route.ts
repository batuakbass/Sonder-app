/**
 * Batch DNA analiz endpoint (DİZİ) — FAZ 2.3.
 *
 * Tek Gemini çağrısında 10-25 dizi analiz eder. 1M context'i kullanır.
 * Maliyet: 1 çağrı = N ayrı çağrı / ~%85 düşüş.
 *
 * Wave 16: Core logic moved to lib/dna/batchAnalyze.ts (analyzeDnaBatchCore).
 * This handler owns HTTP auth/validation only.
 */

import { requireAuth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";
import { analyzeDnaBatchCore, type DnaBatchItem } from "@/lib/dna/batchAnalyze";

export const maxDuration = 60;

const MAX_ITEMS_PER_BATCH = 15;

interface BatchBody {
  items: DnaBatchItem[];
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  if (!process.env.GEMINI_API_KEY) {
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
    .slice(0, MAX_ITEMS_PER_BATCH) as DnaBatchItem[];

  if (items.length === 0) {
    return NextResponse.json({ error: "items dizisi boş veya geçersiz." }, { status: 400 });
  }

  try {
    const result = await analyzeDnaBatchCore("series", items);
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/series/analyze-dna-batch] Gemini hatası:", message);

    if (message === "QUOTA_EXHAUSTED") {
      return NextResponse.json({ error: "Günlük AI kotası doldu. Yarın sıfırlanacak (UTC)." }, { status: 429 });
    }
    return NextResponse.json(
      { error: "Batch DNA analizi şu an yapılamıyor. Birkaç saniye sonra tekrar deneyin." },
      { status: 503 }
    );
  }
}
