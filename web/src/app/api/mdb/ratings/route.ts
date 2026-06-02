/**
 * GET /api/mdb/ratings?scope=movies|series&tmdbId=123
 * MDBList çoklu-platform puanlarını döner (IMDb/RT/Letterboxd/Metacritic/Trakt...).
 * 24 saat cache'li (mdblist wrapper içinde).
 */

import { NextRequest, NextResponse } from "next/server";
import { getMdbMediaInfo } from "@/lib/external/mdblist";

export const maxDuration = 12;

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "series" ? "series" : "movies";
  const tmdbId = url.searchParams.get("tmdbId");
  if (!tmdbId) return NextResponse.json({ info: null });

  const info = await getMdbMediaInfo("tmdb", scope === "movies" ? "movie" : "show", tmdbId);
  return NextResponse.json({ info });
}
