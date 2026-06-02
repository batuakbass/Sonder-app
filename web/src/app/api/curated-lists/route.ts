/**
 * GET /api/curated-lists?scope=movies|series
 * Küratör/tema listelerini öğeleriyle birlikte döner (UI "Listeler" sekmesi).
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 15;

interface CuratedItemRow {
  list_id: string;
  tmdb_id: number;
  title: string | null;
  poster_url: string | null;
  year: string | null;
  position: number;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "series" ? "series" : "movies";

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ lists: [] });

  const { data: lists } = await sb
    .from("curated_lists")
    .select("id, title, theme, description, curator, item_count, likes, sort_order")
    .eq("scope", scope)
    .eq("active", true)
    .order("sort_order", { ascending: true })
    .limit(40);

  if (!lists || lists.length === 0) return NextResponse.json({ lists: [] });

  const ids = lists.map((l) => l.id as string);
  const { data: itemRows } = await sb
    .from("curated_list_items")
    .select("list_id, tmdb_id, title, poster_url, year, position")
    .in("list_id", ids)
    .order("position", { ascending: true })
    .limit(6000);

  const byList = new Map<string, CuratedItemRow[]>();
  for (const it of (itemRows ?? []) as CuratedItemRow[]) {
    const arr = byList.get(it.list_id) ?? [];
    arr.push(it);
    byList.set(it.list_id, arr);
  }

  const out = lists.map((l) => ({
    id: l.id as string,
    title: l.title as string,
    theme: (l.theme as string | null) ?? null,
    description: (l.description as string | null) ?? null,
    curator: (l.curator as string | null) ?? null,
    itemCount: (l.item_count as number) ?? 0,
    likes: (l.likes as number) ?? 0,
    // Genel bakış için liste başına ilk 20 öğe — tamamı /listeler/[id] sayfasında.
    items: (byList.get(l.id as string) ?? []).slice(0, 20).map((it) => ({
      tmdbId: it.tmdb_id,
      title: it.title ?? "",
      posterUrl: it.poster_url ?? "",
      year: it.year ?? "",
    })),
  }));

  return NextResponse.json({ lists: out });
}
