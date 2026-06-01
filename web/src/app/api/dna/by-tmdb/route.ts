/**
 * GET /api/dna/by-tmdb?scope=movies|series&tmdbId=123
 *
 * dna_profiles cache'inden bir eserin DNA'sını döner (paylaşılan, sinyalsiz DNA).
 * Kütüphanede OLMAYAN keşfet/keyword/prompt filmlerinin detay sayfasında uyum
 * hesaplayabilmek için. DNA yoksa { dna: null } döner (on-demand analiz YOK).
 */

import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase-admin";

export const maxDuration = 15;

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const scope = url.searchParams.get("scope");
  const tmdbId = url.searchParams.get("tmdbId");

  if ((scope !== "movies" && scope !== "series") || !tmdbId) {
    return NextResponse.json({ error: "scope ve tmdbId gerekli." }, { status: 400 });
  }

  const sb = getSupabaseAdmin();
  if (!sb) return NextResponse.json({ dna: null });

  const mediaType = scope === "series" ? "series" : "movie";
  const { data } = await sb
    .from("dna_profiles")
    .select("dna")
    .eq("media_type", mediaType)
    .eq("external_id", String(tmdbId))
    .maybeSingle();

  return NextResponse.json({ dna: data?.dna ?? null });
}
