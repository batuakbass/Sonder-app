/**
 * TMDB Person detail page — server component.
 *
 * Sections:
 *  1. Hero: profile photo + name + meta (DOB, birthplace, dept)
 *  2. Biography (TMDB biography, TR/EN fallback)
 *  3. Bilinen Yapımlar — known_for films + series
 *  4. IMDb link
 */

import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";

const TMDB_KEY = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY || "";
const TMDB_IMG_LARGE = "https://image.tmdb.org/t/p/h632";
const TMDB_IMG_SMALL = "https://image.tmdb.org/t/p/w185";
const TMDB_POSTER = "https://image.tmdb.org/t/p/w342";
const TMDB_BASE = "https://api.themoviedb.org/3";

interface Credit {
  id: number;
  title?: string;
  name?: string;
  poster_path: string | null;
  character?: string;
  job?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  vote_count?: number;
  popularity?: number;
}

interface TmdbPerson {
  id: number;
  name: string;
  biography: string;
  birthday: string | null;
  deathday: string | null;
  place_of_birth: string | null;
  profile_path: string | null;
  known_for_department: string;
  movie_credits?: { cast: Credit[]; crew: Credit[] };
  tv_credits?: { cast: Credit[]; crew: Credit[] };
  external_ids?: { imdb_id: string | null };
}

async function fetchPerson(personId: number): Promise<TmdbPerson | null> {
  if (!TMDB_KEY) return null;
  try {
    // Try TR first, fallback to EN for biography
    const res = await fetch(
      `${TMDB_BASE}/person/${personId}?api_key=${TMDB_KEY}&language=tr-TR&append_to_response=movie_credits,tv_credits,external_ids`,
      { next: { revalidate: 86400 } }
    );
    if (!res.ok) return null;
    const data: TmdbPerson = await res.json();

    // TR bio çoğu zaman boş — EN fallback
    if (!data.biography || data.biography.trim().length < 40) {
      try {
        const resEn = await fetch(
          `${TMDB_BASE}/person/${personId}?api_key=${TMDB_KEY}&language=en-US`,
          { next: { revalidate: 86400 } }
        );
        if (resEn.ok) {
          const dataEn = await resEn.json();
          if (dataEn.biography) data.biography = dataEn.biography;
        }
      } catch {
        /* ignore */
      }
    }

    return data;
  } catch {
    return null;
  }
}

function dedupBySource<T extends { id: number; popularity?: number }>(items: T[]): T[] {
  const seen = new Set<number>();
  return items
    .filter((it) => {
      if (seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    })
    .sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
}

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function PersonTmdbPage({ params }: PageProps) {
  const { id: idStr } = await params;
  const personId = parseInt(idStr, 10);
  if (isNaN(personId) || personId <= 0) notFound();

  const person = await fetchPerson(personId);
  if (!person) notFound();

  // Merge cast + crew for both movies and TV
  const movieAll = [
    ...(person.movie_credits?.cast || []),
    ...(person.movie_credits?.crew || []),
  ];
  const tvAll = [
    ...(person.tv_credits?.cast || []),
    ...(person.tv_credits?.crew || []),
  ];
  const topMovies = dedupBySource(movieAll).slice(0, 12);
  const topSeries = dedupBySource(tvAll).slice(0, 12);

  const profileUrl = person.profile_path ? `${TMDB_IMG_LARGE}${person.profile_path}` : null;
  const imdbId = person.external_ids?.imdb_id ?? null;

  const formatDate = (s: string | null) => {
    if (!s) return null;
    try {
      return new Date(s).toLocaleDateString("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
    } catch {
      return s;
    }
  };

  const deptLabel = (d: string) => {
    if (d === "Directing") return "Yönetmen";
    if (d === "Acting") return "Oyuncu";
    if (d === "Writing") return "Senarist";
    if (d === "Production") return "Yapımcı";
    if (d === "Sound") return "Müzik";
    return d;
  };

  return (
    <div className="min-h-screen bg-bg text-text-primary">
      <div className="max-w-3xl mx-auto px-4 py-6">
        {/* Back */}
        <div className="pb-4">
          <Link
            href="/"
            className="inline-flex items-center gap-1 text-xs text-text-tertiary hover:text-text-primary transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">arrow_back</span>
            Geri
          </Link>
        </div>

        {/* Hero */}
        <div className="flex gap-4">
          {profileUrl ? (
            <div className="flex-shrink-0 w-32 md:w-40 rounded-xl overflow-hidden" style={{ boxShadow: "var(--shadow-float)" }}>
              <Image
                src={profileUrl}
                alt={person.name}
                width={160}
                height={240}
                className="object-cover w-full h-auto"
                priority
              />
            </div>
          ) : (
            <div className="flex-shrink-0 w-32 md:w-40 aspect-[2/3] rounded-xl bg-surface-raised flex items-center justify-center text-text-tertiary text-2xl font-medium">
              {person.name
                .split(" ")
                .map((w) => w[0])
                .join("")
                .slice(0, 2)}
            </div>
          )}
          <div className="flex flex-col justify-end py-1 gap-1.5 min-w-0">
            <h1 className="font-semibold text-xl md:text-2xl leading-tight text-text-primary">
              {person.name}
            </h1>
            {person.known_for_department && (
              <p className="text-xs text-text-secondary">
                {deptLabel(person.known_for_department)}
              </p>
            )}
            <div className="flex flex-wrap gap-2 mt-1">
              {person.birthday && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">
                  Doğum: {formatDate(person.birthday)}
                </span>
              )}
              {person.deathday && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">
                  Ölüm: {formatDate(person.deathday)}
                </span>
              )}
              {person.place_of_birth && (
                <span className="text-xs bg-surface-raised text-text-secondary rounded px-2 py-0.5">
                  {person.place_of_birth}
                </span>
              )}
              {imdbId && (
                <a
                  href={`https://www.imdb.com/name/${imdbId}/`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs bg-accent-yellow/15 text-accent-yellow hover:bg-accent-yellow/25 rounded px-2 py-0.5 transition-colors font-medium"
                >
                  IMDb ↗
                </a>
              )}
            </div>
          </div>
        </div>

        {/* Biyografi */}
        {person.biography && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-2">
              Biyografi
            </h2>
            <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-line line-clamp-[12]">
              {person.biography}
            </p>
          </div>
        )}

        {/* Bilinen Filmler */}
        {topMovies.length > 0 && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
              Bilinen Filmler
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
              {topMovies.map((m) => (
                <Link
                  key={m.id}
                  href={`/movies/${m.id}`}
                  className="group"
                >
                  <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                    {m.poster_path && (
                      <Image
                        src={`${TMDB_POSTER}${m.poster_path}`}
                        alt={m.title || ""}
                        fill
                        className="object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    )}
                  </div>
                  <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">
                    {m.title}
                  </p>
                  {m.character && (
                    <p className="text-[9px] text-text-tertiary/70 leading-tight line-clamp-1">
                      {m.character}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Bilinen Diziler */}
        {topSeries.length > 0 && (
          <div className="mt-8">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
              Bilinen Diziler
            </h2>
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
              {topSeries.map((s) => (
                <Link
                  key={s.id}
                  href={`/series/${s.id}`}
                  className="group"
                >
                  <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                    {s.poster_path && (
                      <Image
                        src={`${TMDB_POSTER}${s.poster_path}`}
                        alt={s.name || ""}
                        fill
                        className="object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    )}
                  </div>
                  <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">
                    {s.name}
                  </p>
                  {s.character && (
                    <p className="text-[9px] text-text-tertiary/70 leading-tight line-clamp-1">
                      {s.character}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
