/**
 * GET /api/calendar/me — kullanıcının takvimine eklediği içerikler (tarihe göre).
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 10;

interface Row {
  tmdb_id: number;
  media_type: string;
  title: string | null;
  poster_url: string | null;
  release_date: string | null;
}

export async function GET(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ items: [] });

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ items: [] });

  const { data } = await sb
    .from("user_calendar")
    .select("tmdb_id, media_type, title, poster_url, release_date")
    .eq("user_id", user.id)
    .order("release_date", { ascending: true });

  return NextResponse.json({
    items: ((data ?? []) as Row[]).map((r) => ({
      tmdbId: r.tmdb_id,
      mediaType: r.media_type,
      title: r.title ?? "",
      posterUrl: r.poster_url ?? "",
      releaseDate: r.release_date ?? "",
    })),
  });
}
