/**
 * GET /api/admin/cf-coverage
 *
 * CF (Collaborative Filtering) coverage validation endpoint.
 * W20: ml-25m upgrade sonrasi coverage'i olcmek icin eklendi.
 *
 * Dondurulenler:
 *   - totalMovies: movies tablosundaki toplam benzersiz film sayisi
 *   - moviesWithMin10Neighbors: item_neighbors'da en az 10 neighbor'a sahip film sayisi
 *   - coveragePercent: coverage yuzdesi (hedef: %70+)
 *   - target: hedef yuzde (70)
 *
 * Yetkilendirme: x-admin-token header (ADMIN_API_TOKEN env degiskeni)
 *
 * Kullanim:
 *   curl -H "x-admin-token: $ADMIN_API_TOKEN" /api/admin/cf-coverage
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest): Promise<NextResponse> {
  // Admin auth — basit env var token check
  const adminToken = req.headers.get("x-admin-token");
  if (adminToken !== process.env.ADMIN_API_TOKEN) {
    return new NextResponse("Unauthorized", { status: 401 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) {
    return NextResponse.json(
      { error: "Supabase admin client kullanamıyor." },
      { status: 503 }
    );
  }

  // 1. Total unique movies in movies table
  const { count: totalMovies, error: moviesError } = await sb
    .from("movies")
    .select("tmdb_id", { count: "exact", head: true });

  if (moviesError) {
    return NextResponse.json(
      { error: "movies tablosu sorgulanamadı.", detail: moviesError.message },
      { status: 500 }
    );
  }

  // 2. Movies with >= 10 neighbors in item_neighbors
  // item_neighbors schema: (scope, item_ext_id, neighbors JSONB, source, computed_at)
  // neighbors JSONB array — jsonb_array_length ile count edebiliriz.
  // Supabase JS client raw SQL desteklemiyor, rpc veya manual aggregation kullaniyoruz.
  //
  // Strateji: item_neighbors'dan scope='movie' satirlari cek, client-side filtrele.
  // 62K film icin bu yeterince hizli; cok buyurse rpc'ye tasiniblir.

  let coveredCount = 0;

  try {
    // Sadece scope='movie' ve neighbor sayisini almak icin select
    // neighbors JSONB array — jsonb_array_length kontrolu server-side olmali
    // Postgrest rpc ile daha verimli, ama yoksa client-side fallback:
    const { data: neighborRows, error: neighborError } = await sb
      .from("item_neighbors")
      .select("item_ext_id, neighbors")
      .eq("scope", "movie");

    if (neighborError) {
      throw new Error(neighborError.message);
    }

    // Her film icin distinct item_ext_id ile neighbor count >= 10 olanlar
    // Bir item_ext_id'nin birden fazla source'u olabilir — toplam neighbor sayisini hesapla
    const neighborCountByItem = new Map<string, number>();

    for (const row of neighborRows ?? []) {
      const extId: string = row.item_ext_id;
      const neighbors = Array.isArray(row.neighbors) ? row.neighbors : [];
      const existing = neighborCountByItem.get(extId) ?? 0;
      neighborCountByItem.set(extId, existing + neighbors.length);
    }

    coveredCount = Array.from(neighborCountByItem.values()).filter(
      (cnt) => cnt >= 10
    ).length;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json(
      {
        error: "item_neighbors tablosu sorgulanamadı.",
        detail: message,
        hint: "item_neighbors tablosu mevcut mu? ETL calistirildi mi?",
      },
      { status: 500 }
    );
  }

  const total = totalMovies ?? 0;
  const coveragePercent =
    total > 0 ? Math.round((coveredCount / total) * 10000) / 100 : 0;

  return NextResponse.json({
    totalMovies: total,
    moviesWithMin10Neighbors: coveredCount,
    coveragePercent,
    target: 70, // %70+ hedef (W20: ml-25m ile ulasilabilir)
    ok: coveragePercent >= 70,
  });
}
