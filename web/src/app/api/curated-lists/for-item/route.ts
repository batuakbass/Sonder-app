/**
 * GET /api/curated-lists/for-item?scope=movies|series&tmdbId=123
 * Bir eserin dahil olduğu küratör listelerini döner ("Bu film şu listelerde").
 * Ters indeks: curated_list_items üzerinde tmdb_id sorgusu.
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 10;

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "series" ? "series" : "movies";
  const tmdbId = parseInt(url.searchParams.get("tmdbId") ?? "", 10);
  if (!tmdbId || isNaN(tmdbId)) return NextResponse.json({ lists: [] });

  const mediaType = scope === "movies" ? "movie" : "series";
  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ lists: [] });

  const { data: itemRows } = await sb
    .from("curated_list_items")
    .select("list_id")
    .eq("tmdb_id", tmdbId)
    .eq("media_type", mediaType)
    .limit(50);

  const ids = [...new Set((itemRows ?? []).map((r) => r.list_id as string))];
  if (ids.length === 0) return NextResponse.json({ lists: [] });

  const { data: lists } = await sb
    .from("curated_lists")
    .select("id, title, curator, likes")
    .in("id", ids)
    .eq("active", true)
    .order("likes", { ascending: false })
    .limit(20);

  return NextResponse.json({
    lists: (lists ?? []).map((l) => ({
      id: l.id as string,
      title: l.title as string,
      curator: (l.curator as string | null) ?? null,
      likes: (l.likes as number) ?? 0,
    })),
  });
}
