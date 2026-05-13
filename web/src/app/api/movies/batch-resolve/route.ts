import { requireAuth } from "@/lib/auth";
import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 55;
const TMDB_BASE = "https://api.themoviedb.org/3";

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });

  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!tmdbKey) return NextResponse.json({ error: "TMDB API key bulunamadı." }, { status: 503 });

  let body: {
    items: {
      name: string;
      year: string;
      rating?: number;
      status?: string;
      userReview?: string;
      userTags?: string[];
      customLists?: string[];
      originalRating?: number;
    }[];
  };
  try { body = await request.json(); } catch { return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 }); }

  const batch = (body.items || []).slice(0, 200);
  const resolved: Record<string, unknown>[] = [];
  const failed: { name: string; year: string; reason: string }[] = [];

  for (let i = 0; i < batch.length; i++) {
    const item = batch[i];
    try {
      const yearParam = item.year ? `&primary_release_year=${item.year}` : "";
      let url = `${TMDB_BASE}/search/movie?api_key=${tmdbKey}&query=${encodeURIComponent(item.name)}${yearParam}&language=tr-TR`;
      let res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      let data = res.ok ? await res.json() : { results: [] };
      let results = data.results || [];

      // Fallback without year
      if (results.length === 0 && item.year) {
        url = `${TMDB_BASE}/search/movie?api_key=${tmdbKey}&query=${encodeURIComponent(item.name)}&language=tr-TR`;
        res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        data = res.ok ? await res.json() : { results: [] };
        results = data.results || [];
      }

      if (results.length > 0) {
        const best = results.sort((a: any, b: any) => (b.vote_count || 0) - (a.vote_count || 0))[0];
        resolved.push({
          name: item.name, year: item.year, tmdbId: best.id,
          title: best.title || best.original_title || item.name,
          posterUrl: best.poster_path ? `https://image.tmdb.org/t/p/w500${best.poster_path}` : "",
          overview: best.overview || "", rating: item.rating, status: item.status,
          userReview: item.userReview,
          userTags: item.userTags,
          customLists: item.customLists,
          originalRating: item.originalRating,
        });
      } else {
        failed.push({ name: item.name, year: item.year, reason: "TMDB'de bulunamadı" });
      }
    } catch {
      failed.push({ name: item.name, year: item.year, reason: "Bağlantı hatası" });
    }
    if (i > 0 && i % 4 === 0) await delay(300);
  }

  return NextResponse.json({ resolved, failed });
}
