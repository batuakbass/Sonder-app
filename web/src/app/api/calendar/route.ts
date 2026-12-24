/**
 * POST /api/calendar   — takvime ekle  { tmdbId, mediaType, title, posterUrl, releaseDate }
 * DELETE /api/calendar?tmdbId=&mediaType=  — takvimden çıkar
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 10;

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  let body: {
    tmdbId?: number;
    mediaType?: string;
    title?: string;
    posterUrl?: string;
    releaseDate?: string;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const tmdbId = typeof body.tmdbId === "number" ? body.tmdbId : parseInt(String(body.tmdbId), 10);
  const mediaType = body.mediaType === "series" ? "series" : "movie";
  if (!tmdbId || isNaN(tmdbId)) return NextResponse.json({ error: "tmdbId gerekli." }, { status: 400 });

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Depolama yok." }, { status: 503 });

  const { error } = await sb.from("user_calendar").upsert(
    {
      user_id: user.id,
      tmdb_id: tmdbId,
      media_type: mediaType,
      title: body.title ?? null,
      poster_url: body.posterUrl ?? null,
      release_date: body.releaseDate ?? null,
      added_at: new Date().toISOString(),
    },
    { onConflict: "user_id,tmdb_id,media_type" },
  );
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  const url = new URL(req.url);
  const tmdbId = parseInt(url.searchParams.get("tmdbId") ?? "", 10);
  const mediaType = url.searchParams.get("mediaType") === "series" ? "series" : "movie";
  if (!tmdbId || isNaN(tmdbId)) return NextResponse.json({ error: "tmdbId gerekli." }, { status: 400 });

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ error: "Depolama yok." }, { status: 503 });

  const { error } = await sb
    .from("user_calendar")
    .delete()
    .eq("user_id", user.id)
    .eq("tmdb_id", tmdbId)
    .eq("media_type", mediaType);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
