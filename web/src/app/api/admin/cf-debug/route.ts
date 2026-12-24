/**
 * Wave 14 polish — Collaborative Filtering debug endpoint.
 *
 * Bir tmdb_id için `getItemNeighbors` çağırır ve dönen neighbor source'unu döker.
 * MovieLens-100k veri setinin gerçekten DB'den okunup okunmadığını doğrulamak için.
 *
 * Kullanım:
 *   GET /api/admin/cf-debug?scope=movies&tmdbId=27205&limit=20
 *
 * Response:
 *   { source: "movielens-100k" | "embedding" | "none", neighbors: [{extId, score, source}], count }
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getItemNeighbors } from "@/lib/recommender/cf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const admin = await requireAdmin(req);
  if (admin.response) return admin.response;

  const { searchParams } = new URL(req.url);
  const rawScope = (searchParams.get("scope") ?? "movie").toLowerCase();
  // EmbeddingScope tipi singular: "movie" | "series" | "music"
  const scope = (rawScope === "movies" ? "movie" : rawScope) as "movie" | "series" | "music";
  const tmdbId = searchParams.get("tmdbId");
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "20", 10) || 20, 100);

  if (!tmdbId) {
    return NextResponse.json({ error: "tmdbId required" }, { status: 400 });
  }

  try {
    const neighbors = await getItemNeighbors(scope as any, tmdbId, limit);
    // Source inference — backend ne döndürdüğüne göre etiketle.
    // `getItemNeighbors` cf.ts içinde — neighbor objesinde source field varsa kullan, yoksa heuristic.
    const sources = new Set<string>();
    (neighbors || []).forEach((n: any) => {
      if (n.source) sources.add(n.source);
    });

    return NextResponse.json({
      tmdbId,
      scope,
      requestedLimit: limit,
      count: neighbors?.length ?? 0,
      sources: Array.from(sources),
      // Tam neighbor listesi (ilk 20 max)
      neighbors: (neighbors || []).slice(0, 20).map((n: any) => ({
        extId: n.extId ?? n.id,
        score: n.score,
        source: n.source ?? "unknown",
      })),
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message ?? String(e), tmdbId, scope },
      { status: 500 }
    );
  }
}
