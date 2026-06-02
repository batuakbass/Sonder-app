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
}

interface TmdbRow {
  id: number;
  title?: string;
  name?: string;
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
  vote_count?: number;
}

export const maxDuration = 15;

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const scope = url.searchParams.get("scope") === "series" ? "series" : "movies";
  const key = tmdbKey();
  if (!key) return NextResponse.json({ items: [] });

  const today = new Date().toISOString().slice(0, 10);
  const plus = new Date(Date.now() + 150 * 86400000).toISOString().slice(0, 10);

  const collected = new Map<number, UpcomingItem>();

  try {
    for (const page of [1, 2]) {
      const endpoint =
        scope === "movies"
          ? `${TMDB_BASE}/movie/upcoming?api_key=${key}&language=tr-TR&region=TR&page=${page}`
          : `${TMDB_BASE}/discover/tv?api_key=${key}&language=tr-TR&sort_by=first_air_date.asc&first_air_date.gte=${today}&first_air_date.lte=${plus}&page=${page}`;
      const res = await fetch(endpoint, { signal: AbortSignal.timeout(8000), next: { revalidate: 3600 } });
      if (!res.ok) continue;
      const data = (await res.json()) as { results?: TmdbRow[] };
      for (const r of data.results ?? []) {
        const date = (scope === "movies" ? r.release_date : r.first_air_date) ?? "";
        if (!r.poster_path || !date || date < today) continue;
        if (collected.has(r.id)) continue;
        collected.set(r.id, {
          tmdbId: r.id,
          title: r.title ?? r.name ?? "",
          posterUrl: `${TMDB_IMG}${r.poster_path}`,
          year: date.slice(0, 4),
          releaseDate: date,
        });
      }
    }
  } catch {
    // sessiz — kısmi sonuç döneriz
  }

  const items = [...collected.values()].sort((a, b) => a.releaseDate.localeCompare(b.releaseDate));
  return NextResponse.json({ items });
}
