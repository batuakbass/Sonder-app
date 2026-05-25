export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { searchTmdbMulti } from "@/lib/external/tmdb";

const IMAGE_BASE = "https://image.tmdb.org/t/p/w185";

type SearchResult = {
  kind: "movie" | "series" | "person";
  tmdbId: number;
  title: string;
  subtitle?: string;
  posterUrl: string | null;
  year?: number;
  dept?: string;
  href: string;
  relevance: number;
};

async function handle(query: string, limitRaw: number | undefined): Promise<NextResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    return NextResponse.json({ results: [] });
  }

  const raw = await searchTmdbMulti(trimmed, limitRaw);

  const results: SearchResult[] = raw.map((item) => {
    if (item.kind === "movie") {
      return {
        kind: "movie",
        tmdbId: item.tmdbId,
        title: item.title,
        subtitle: item.year ? String(item.year) : "",
        posterUrl: item.posterPath ? `${IMAGE_BASE}${item.posterPath}` : null,
        year: item.year ?? undefined,
        href: `/movies/${item.tmdbId}`,
        relevance: item.popularity,
      };
    }

    if (item.kind === "series") {
      return {
        kind: "series",
        tmdbId: item.tmdbId,
        title: item.title,
        subtitle: item.year ? String(item.year) : "",
        posterUrl: item.posterPath ? `${IMAGE_BASE}${item.posterPath}` : null,
        year: item.year ?? undefined,
        href: `/series/${item.tmdbId}`,
        relevance: item.popularity,
      };
    }

    // person
    const knownPart = item.knownFor.slice(0, 2).join(", ");
    const subtitle = item.dept
      ? knownPart
        ? `${item.dept} · ${knownPart}`
        : item.dept
      : knownPart || undefined;

    return {
      kind: "person",
      tmdbId: item.tmdbId,
      title: item.name,
      subtitle,
      posterUrl: item.profilePath ? `${IMAGE_BASE}${item.profilePath}` : null,
      dept: item.dept ?? undefined,
      href: `/people/tmdb/${item.tmdbId}`,
      relevance: item.popularity,
    };
  });

  return NextResponse.json({ results });
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const q = req.nextUrl.searchParams.get("q") ?? "";
  const limitParam = req.nextUrl.searchParams.get("limit");
  const limit = limitParam ? parseInt(limitParam, 10) : undefined;
  return handle(q, limit);
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ results: [] });
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ results: [] });
  }

  const b = body as Record<string, unknown>;
  const query = typeof b.query === "string" ? b.query : "";
  const limit = typeof b.limit === "number" ? b.limit : undefined;

  return handle(query, limit);
}
