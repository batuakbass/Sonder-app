/**
 * POST /api/admin/recompute-dna-sync
 *
 * Admin-only. "Tümünü Analiz Et" için BİREYSEL buton ile AYNI kalitede analiz.
 *
 * Eski toplu yol (analyze-dna-batch) tek Gemini çağrısında 15 eseri flash modeliyle
 * analiz ediyordu — per-item validator YOK, outlier düzeltme YOK. Bu yüzden toplu
 * sonuçlar bireysel butondan daha zayıftı.
 *
 * Bu endpoint her eseri tek tek analyzeDnaOne() ile işler (flash-lite + TMDB bağlamı
 * + symbolic anchor + kullanıcı sinyali + validator + outlier düzeltme). Yani parite
 * tamdır. Per-item çağrı yavaş olduğundan istek başına az sayıda eser işlenir;
 * client kalan eserleri sıralı parçalar halinde gönderir.
 *
 * Yanıt şekli analyze-dna-batch ile aynıdır → client persist mantığı değişmez.
 */

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { analyzeDnaOne, type AnalyzeOneInput, type AnalyzedDna, type DnaScope } from "@/lib/dna/analyzeOne";

export const maxDuration = 60;

// Per-item analyzeDnaOne ~5-10sn (TMDB + Gemini + olası validator retry).
// 60sn bütçesinde güvenli kalmak için istek başına en fazla 4 eser.
const MAX_SYNC_ITEMS = 4;

interface SyncBody {
  scope?: "movies" | "series";
  items?: AnalyzeOneInput[];
}

export async function POST(request: NextRequest) {
  // Auth + admin check (items-without-dna / persist-dna ile aynı desen)
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll() { return cookieStore.getAll(); }, setAll() {} } }
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const adminEmails = process.env.ADMIN_EMAILS?.split(",").map((e) => e.trim().toLowerCase()) ?? [];
  if (!adminEmails.includes(user.email.toLowerCase())) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!process.env.GEMINI_API_KEY) {
    return NextResponse.json({ error: "GEMINI_API_KEY eksik." }, { status: 503 });
  }

  let body: SyncBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz JSON" }, { status: 400 });
  }

  const scopeRaw = body.scope;
  if (scopeRaw !== "movies" && scopeRaw !== "series") {
    return NextResponse.json({ error: "Scope 'movies' veya 'series' olmalı." }, { status: 400 });
  }
  const scope: DnaScope = scopeRaw === "movies" ? "movie" : "series";

  const items = (Array.isArray(body.items) ? body.items : [])
    .filter((it) => typeof it?.tmdbId === "number" && typeof it?.title === "string")
    .slice(0, MAX_SYNC_ITEMS);

  if (items.length === 0) {
    return NextResponse.json({ error: "items dizisi boş veya geçersiz." }, { status: 400 });
  }

  const dnas: Record<string, AnalyzedDna> = {};
  const failedIds: number[] = [];

  // Sıralı işleme — Gemini rate limit'ine saygı (bireysel yol da tek seferde bir eser).
  for (const item of items) {
    try {
      const dna = await analyzeDnaOne(scope, item);
      dnas[String(item.tmdbId)] = dna;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Bilinmeyen hata";
      // Kota dolarsa kalan eserleri denemek anlamsız — erken çık, işlenenleri döndür.
      if (message === "QUOTA_EXHAUSTED") {
        failedIds.push(item.tmdbId);
        for (const rest of items) {
          if (rest.tmdbId !== item.tmdbId && dnas[String(rest.tmdbId)] === undefined) {
            failedIds.push(rest.tmdbId);
          }
        }
        return NextResponse.json(
          { dnas, failedIds, processed: Object.keys(dnas).length, requested: items.length, quotaExhausted: true },
          { status: 200 }
        );
      }
      console.error(`[/api/admin/recompute-dna-sync] "${item.title}" analiz hatası:`, message);
      failedIds.push(item.tmdbId);
    }
  }

  return NextResponse.json({
    dnas,
    failedIds,
    processed: Object.keys(dnas).length,
    requested: items.length,
  });
}
