/**
 * GET /api/calendar/upcoming?scope=movies|series
 * TMDB'den yaklaşan film/dizileri (Türkçe başlık + poster + çıkış tarihi) döner.
 * Sayfa: kullanıcı buradan istediğini takvimine ekler.
 */

import { NextRequest, NextResponse } from "next/server";

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";

function tmdbKey(): string {
  return process.env.TMDB_API_KEY ?? process.env.NEXT_PUBLIC_TMDB_API_KEY ?? "";
}

interface UpcomingItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  releaseDate: string; // YYYY-MM-DD
  popularity: number;
}

interface TmdbRow {
  id: number;
  title?: string;
  name?: string;
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
  popularity?: number;
}

export const maxDuration = 20;

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "series" ? "series" : "movies";
  const key = tmdbKey();
  if (!key) return NextResponse.json({ items: [] });

  const today = new Date().toISOString().slice(0, 10);
  // Geniş pencere — anticipated büyük başlıklar da gelsin (Toy Story 5 vb.).
  const lte = new Date(Date.now() + 330 * 86400000).toISOString().slice(0, 10);

  // discover + popülerlik + çok sayfa → çok daha geniş kapsam (eski /movie/upcoming dardı).
  const pages = scope === "movies" ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4];
  const collected = new Map<number, UpcomingItem>();

  for (const page of pages) {
    const endpoint =
      scope === "movies"
        ? `${TMDB_BASE}/discover/movie?api_key=${key}&language=tr-TR&include_adult=false&sort_by=popularity.desc&primary_release_date.gte=${today}&primary_release_date.lte=${lte}&page=${page}`
        : `${TMDB_BASE}/discover/tv?api_key=${key}&language=tr-TR&include_adult=false&sort_by=popularity.desc&first_air_date.gte=${today}&first_air_date.lte=${lte}&page=${page}`;
    try {
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } });
      if (!res.ok) continue;
      const data = (await res.json()) as { results?: TmdbRow[] };
      if (!data.results || data.results.length === 0) break; // sayfa bitti
      for (const r of data.results) {
        const date = (scope === "movies" ? r.release_date : r.first_air_date) ?? "";
        if (!r.poster_path || !date || date < today) continue;
        if (collected.has(r.id)) continue;
        collected.set(r.id, {
          tmdbId: r.id,
          title: r.title ?? r.name ?? "",
          posterUrl: `${TMDB_IMG}${r.poster_path}`,
          year: date.slice(0, 4),
          releaseDate: date,
          popularity: typeof r.popularity === "number" ? r.popularity : 0,
        });
      }
    } catch {
      // bu sayfayı atla, devam et
    }
  }

  // Varsayılan: çıkış tarihine göre (takvim mantığı); UI popülerliğe göre de sıralayabilir.
  const items = [...collected.values()].sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  return NextResponse.json({ items });
}
