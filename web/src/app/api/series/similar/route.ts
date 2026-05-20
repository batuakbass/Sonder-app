import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { findSimilarItems } from "@/lib/recommender/similarItems";

export const maxDuration = 30;

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";

async function fetchJson(url: string) {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
  }

  let body: { tmdbIds?: unknown[]; excludeTmdbIds?: unknown[]; limit?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const tmdbIds = ((body.tmdbIds ?? []) as unknown[])
    .filter((id): id is number => typeof id === "number" && Number.isFinite(id))
    .slice(0, 5);

  if (tmdbIds.length === 0) {
    return NextResponse.json({ error: "En az 1 tmdbId gerekli." }, { status: 400 });
  }

  const rawExclude = (body.excludeTmdbIds ?? []) as unknown[];
  const excludeIds = new Set<number>([
    ...tmdbIds,
    ...rawExclude.filter((id): id is number => typeof id === "number" && Number.isFinite(id)),
  ]);

  const limit = typeof body.limit === "number" ? Math.min(body.limit, 30) : 20;

  // 1. Algorithm
  const similar = await findSimilarItems({
    scope: "series",
    tmdbIds,
    excludeIds,
    limit,
  });

  if (similar.length === 0) {
    return NextResponse.json({ items: [], count: 0 });
  }

  // 2. TMDB enrich (5 at a time)
  const apiKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "TMDB API anahtarı eksik." }, { status: 500 });
  }

  const CHUNK = 5;
  const enriched: Array<{
    tmdbId: number;
    title: string;
    posterUrl: string;
    year: string;
    overview: string;
    vote_average: number;
    vote_count: number;
    reason: string;
    breakdown: typeof similar[0]["breakdown"];
    matchedTags: string[];
    matchedPersons: typeof similar[0]["matchedPersons"];
    finalScore: number;
  }> = [];

  for (let i = 0; i < similar.length; i += CHUNK) {
    const chunk = similar.slice(i, i + CHUNK);
    const results = await Promise.allSettled(
      chunk.map(async (item) => {
        const url = `${TMDB_BASE}/tv/${item.tmdbId}?api_key=${apiKey}&language=tr-TR`;
        const data = await fetchJson(url);
        if (!data || !data.poster_path) return null;

        const voteAvg: number = data.vote_average ?? 0;
        const voteCnt: number = data.vote_count ?? 0;
        if (voteCnt < 5 || voteAvg < 4.0) return null;

        const title = (data.name || data.original_name || "") as string;
        const year = ((data.first_air_date as string | undefined) ?? "").split("-")[0] ?? "";

        return {
          tmdbId: item.tmdbId,
          title,
          posterUrl: `${TMDB_IMG}${data.poster_path}`,
          year,
          overview: (data.overview ?? "") as string,
          vote_average: voteAvg,
          vote_count: voteCnt,
          reason: item.reason,
          breakdown: item.breakdown,
          matchedTags: item.matchedTags ?? [],
          matchedPersons: item.matchedPersons ?? [],
          finalScore: item.finalScore,
        };
      })
    );

    for (const r of results) {
      if (r.status === "fulfilled" && r.value !== null) {
        enriched.push(r.value);
      }
    }
  }

  return NextResponse.json({ items: enriched, count: enriched.length });
}
