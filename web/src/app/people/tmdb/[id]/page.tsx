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
import BackButton from "./BackButton";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import {
  getUserPersonOverlap,
  getPersonDnaAffinity,
  type PersonOverlap,
  type PersonDnaAffinity,
} from "@/lib/profile/personOverlap";
import { computeFavoritesCentroid } from "@/lib/profile/favorites";

const TMDB_KEY = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY || "";
const TMDB_IMG_LARGE = "https://image.tmdb.org/t/p/h632";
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

/**
 * TMDB person credits filtreleme:
 *  - cast (character != null) her zaman geçer (oyuncu rolleri)
 *  - crew (job) ise sadece kişinin baskın departmanına uyan "anlamlı" işler:
 *    Director / Writer / Producer rolleri kalır; Executive Producer, Thanks,
 *    "In Memory Of" gibi yan kayıtlar filmografi listesinde gösterilmez.
 *
 * Aksi takdirde Christopher Nolan'ın "Sinners (2025)" gibi sadece Executive
 * Producer / Thanks rolü olduğu filmler ana yönetmen filmografisinde çıkıyor.
 */
const CREATIVE_JOBS_BY_DEPT: Record<string, ReadonlyArray<string>> = {
  Directing: ["Director", "Co-Director"],
  Writing: ["Writer", "Screenplay", "Story", "Author", "Novel", "Original Story", "Original Film Writer"],
  Production: ["Producer"],
  Acting: [], // cast üzerinden zaten gelir; crew bypass edilir
};

function filterRelevantCredits(dept: string, credits: Credit[]): Credit[] {
  const allowedJobs = new Set(CREATIVE_JOBS_BY_DEPT[dept] ?? ["Director", "Writer"]);
  return credits.filter((c) => {
    // cast item: character alanı dolu, job yok
    const isCast = c.character !== undefined && c.character !== null;
    if (isCast) return true;
    // crew item: dept'e uygun yaratıcı rol mü?
    if (!c.job) return false;
    return allowedJobs.has(c.job);
  });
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

  // Merge cast + crew, sonra known_for_department'a göre crew'u daralt
  // (Executive Producer / Thanks / yan kayıtlar filmografide gözükmesin)
  const dept = person.known_for_department || "Acting";
  const movieAllRaw = [
    ...(person.movie_credits?.cast || []),
    ...(person.movie_credits?.crew || []),
  ];
  const tvAllRaw = [
    ...(person.tv_credits?.cast || []),
    ...(person.tv_credits?.crew || []),
  ];
  const allMovies = dedupBySource(filterRelevantCredits(dept, movieAllRaw));
  const allSeries = dedupBySource(filterRelevantCredits(dept, tvAllRaw));
  const topMovies = allMovies.slice(0, 12);
  const topSeries = allSeries.slice(0, 12);

  const profileUrl = person.profile_path ? `${TMDB_IMG_LARGE}${person.profile_path}` : null;
  const imdbId = person.external_ids?.imdb_id ?? null;

  // ── Auth + per-user enrichment ──────────────────────────────────────────────
  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { cookies: { getAll() { return cookieStore.getAll(); }, setAll() {} } }
  );
  const { data: { user } } = await supabase.auth.getUser();

  let overlap: PersonOverlap | null = null;
  let dnaAffinity: PersonDnaAffinity | null = null;

  if (user && user.id !== "guest-local") {
    const movieIds = allMovies.map((m) => m.id);
    const seriesIds = allSeries.map((s) => s.id);
    const personExtId = String(personId);

    // Favori centroid'leri — kırılım "favorilerine göre" hesaplansın (#6)
    const [favMov, favSer] = await Promise.all([
      computeFavoritesCentroid(user.id, "movies"),
      computeFavoritesCentroid(user.id, "series"),
    ]);

    // Run overlap + both-scope DNA in parallel
    const [ov, dnaMov, dnaSer] = await Promise.all([
      getUserPersonOverlap(user.id, movieIds, seriesIds),
      getPersonDnaAffinity(user.id, personExtId, "movies", (favMov?.centroid as Record<string, number> | undefined) ?? null),
      getPersonDnaAffinity(user.id, personExtId, "series", (favSer?.centroid as Record<string, number> | undefined) ?? null),
    ]);
    overlap = ov;
    // Pick whichever DNA scope has a match (or highest)
    if (dnaMov.hasSignature || dnaSer.hasSignature) {
      const movPct = dnaMov.matchPercent ?? -1;
      const serPct = dnaSer.matchPercent ?? -1;
      dnaAffinity = movPct >= serPct ? dnaMov : dnaSer;
    } else {
      // imza henüz yok (ör. yeni oyuncu)
      dnaAffinity = { hasSignature: false, matchPercent: null, breakdown: [], sharedAxisCount: 0, breakdownBaseline: "taste" };
    }
  }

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
          <BackButton />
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

        {/* ── Senin için overlay (login gerekli) ───────────────────────────── */}
        {overlap && (
          <div
            className="mt-8 rounded-2xl p-5"
            style={{ background: "var(--surface-raised)", border: "1px solid var(--border)" }}
          >
            <p
              className="text-[10px] font-semibold tracking-widest uppercase mb-4"
              style={{ color: "var(--text-tertiary)" }}
            >
              Senin İçin
            </p>
            <div className="grid grid-cols-3 gap-4 text-center">
              <div>
                <p className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>
                  {overlap.watchedCount}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                  İzlenen
                </p>
              </div>
              <div>
                <p className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>
                  {overlap.avgUserRating !== null ? (
                    <>
                      {overlap.avgUserRating}
                      <span className="text-sm font-normal" style={{ color: "var(--text-tertiary)" }}>/10</span>
                    </>
                  ) : "—"}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                  Ort. Puanın
                </p>
              </div>
              <div>
                <p className="text-2xl font-bold" style={{ color: "var(--text-primary)" }}>
                  {dnaAffinity?.matchPercent != null
                    ? `%${dnaAffinity.matchPercent}`
                    : "—"}
                  {dnaAffinity !== null && !dnaAffinity.hasSignature && (
                    <span
                      className="ml-1 text-[9px] font-normal align-middle px-1.5 py-0.5 rounded-full"
                      style={{ background: "var(--pill-active)", color: "var(--text-secondary)" }}
                    >
                      Yakında
                    </span>
                  )}
                </p>
                <p className="text-[11px] mt-0.5" style={{ color: "var(--text-tertiary)" }}>
                  DNA Uyumu
                </p>
              </div>
            </div>
            {overlap.topRatedWork && (() => {
              // Başlığı önce DB title'dan, yoksa TMDB credits'inden çek
              const work = overlap.topRatedWork;
              const fallback =
                work.scope === "movies"
                  ? allMovies.find((m) => m.id === work.tmdbId)?.title
                  : allSeries.find((s) => s.id === work.tmdbId)?.name;
              const label = work.title || fallback || `${work.scope === "movies" ? "Film" : "Dizi"} #${work.tmdbId}`;
              return (
                <p className="text-[11px] mt-4" style={{ color: "var(--text-tertiary)" }}>
                  En yüksek puan verdiğin:{" "}
                  <Link
                    href={`/${work.scope === "movies" ? "movies" : "series"}/${work.tmdbId}`}
                    className="underline hover:opacity-80 transition-opacity"
                    style={{ color: "var(--accent-green)" }}
                  >
                    {label}
                  </Link>
                  <span className="ml-1" style={{ color: "var(--accent-orange)" }}>
                    ★ {work.rating}
                  </span>
                </p>
              );
            })()}
          </div>
        )}

        {/* ── DNA Farkı (bilinç katmanı): kişinin imzası vs senin zevkin ────── */}
        {dnaAffinity?.matchPercent != null && dnaAffinity.breakdown.length > 0 && (
          <div
            className="mt-4 rounded-2xl p-5"
            style={{ background: "var(--surface-raised)", border: "1px solid var(--border)" }}
          >
            <p
              className="text-[10px] font-semibold tracking-widest uppercase mb-1"
              style={{ color: "var(--text-tertiary)" }}
            >
              {dnaAffinity.breakdownBaseline === "favorites" ? "Favorilerine Göre Farkı" : "DNA Farkı"}
            </p>
            <p className="text-[11px] mb-4" style={{ color: "var(--text-tertiary)" }}>
              {dnaAffinity.breakdownBaseline === "favorites"
                ? "Bu kişinin imzası, senin 4 favorinin ortalamasına göre nerede ayrışıyor:"
                : "Bu kişinin imzası, senin ortalama zevkine göre nerede ayrışıyor:"}
            </p>
            <div className="space-y-2.5">
              {dnaAffinity.breakdown.slice(0, 4).map((d) => {
                const up = d.delta > 0;
                const strong = Math.abs(d.delta) >= 0.05;
                const color = !strong
                  ? "var(--text-tertiary)"
                  : up
                    ? "var(--accent-orange)"
                    : "var(--accent-blue)";
                return (
                  <div key={d.axis} className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                      {d.label}
                    </span>
                    <span className="flex items-center gap-2 text-[11px] tabular-nums" style={{ color: "var(--text-tertiary)" }}>
                      <span>Onun {d.personValue.toFixed(1)}</span>
                      <span className="opacity-50">·</span>
                      <span>
                        {dnaAffinity.breakdownBaseline === "favorites" ? "Favorin" : "Sen"} {d.userValue.toFixed(1)}
                      </span>
                      <span className="font-semibold w-12 text-right" style={{ color }}>
                        {strong ? `${up ? "▲ +" : "▼ "}${d.delta.toFixed(1)}` : "≈ eşit"}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ── Filmografi (split when logged in) ────────────────────────────── */}
        {overlap ? (
          <>
            {/* İzlediğin filmler */}
            {overlap.watchedMovies.length > 0 && (() => {
              const watchedIds = new Set(overlap!.watchedMovies.map((w) => w.tmdbId));
              const ratingMap = new Map(overlap!.watchedMovies.map((w) => [w.tmdbId, w.userRating]));
              const watched = allMovies.filter((m) => watchedIds.has(m.id));
              return (
                <div className="mt-8">
                  <h2 className="text-xs font-semibold tracking-widest uppercase mb-3" style={{ color: "var(--text-tertiary)" }}>
                    İzlediklerin ({watched.length})
                  </h2>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                    {watched.map((m) => (
                      <Link key={m.id} href={`/movies/${m.id}`} className="group">
                        <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                          {m.poster_path && (
                            <Image src={`${TMDB_POSTER}${m.poster_path}`} alt={m.title || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-200" />
                          )}
                          {ratingMap.get(m.id) !== undefined && ratingMap.get(m.id) !== null && (
                            <span className="absolute bottom-1 right-1 text-[9px] font-semibold px-1 py-0.5 rounded" style={{ background: "var(--surface-raised)", color: "var(--accent-orange)" }}>
                              ★ {ratingMap.get(m.id)}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">{m.title}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Henüz izlemediğin filmler */}
            {(() => {
              const watchedIds = new Set(overlap!.watchedMovies.map((w) => w.tmdbId));
              const unwatched = allMovies.filter((m) => !watchedIds.has(m.id));
              const shown = unwatched.slice(0, 12);
              const extra = unwatched.length - shown.length;
              if (shown.length === 0) return null;
              return (
                <div className="mt-8">
                  <h2 className="text-xs font-semibold tracking-widest uppercase mb-3 flex items-center gap-2" style={{ color: "var(--text-tertiary)" }}>
                    Henüz İzlemediğin ({unwatched.length})
                    {extra > 0 && (
                      <span className="text-[9px] font-normal px-1.5 py-0.5 rounded-full" style={{ background: "var(--pill-active)", color: "var(--text-secondary)" }}>
                        +{extra} daha
                      </span>
                    )}
                  </h2>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                    {shown.map((m) => (
                      <Link key={m.id} href={`/movies/${m.id}`} className="group">
                        <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                          {m.poster_path && (
                            <Image src={`${TMDB_POSTER}${m.poster_path}`} alt={m.title || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-200" />
                          )}
                        </div>
                        <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">{m.title}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* İzlediğin diziler */}
            {overlap.watchedSeries.length > 0 && (() => {
              const watchedIds = new Set(overlap!.watchedSeries.map((w) => w.tmdbId));
              const ratingMap = new Map(overlap!.watchedSeries.map((w) => [w.tmdbId, w.userRating]));
              const watched = allSeries.filter((s) => watchedIds.has(s.id));
              return (
                <div className="mt-8">
                  <h2 className="text-xs font-semibold tracking-widest uppercase mb-3" style={{ color: "var(--text-tertiary)" }}>
                    İzlediğin Diziler ({watched.length})
                  </h2>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                    {watched.map((s) => (
                      <Link key={s.id} href={`/series/${s.id}`} className="group">
                        <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                          {s.poster_path && (
                            <Image src={`${TMDB_POSTER}${s.poster_path}`} alt={s.name || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-200" />
                          )}
                          {ratingMap.get(s.id) !== undefined && ratingMap.get(s.id) !== null && (
                            <span className="absolute bottom-1 right-1 text-[9px] font-semibold px-1 py-0.5 rounded" style={{ background: "var(--surface-raised)", color: "var(--accent-orange)" }}>
                              ★ {ratingMap.get(s.id)}
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">{s.name}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Henüz izlemediğin diziler */}
            {(() => {
              const watchedIds = new Set(overlap!.watchedSeries.map((w) => w.tmdbId));
              const unwatched = allSeries.filter((s) => !watchedIds.has(s.id));
              const shown = unwatched.slice(0, 12);
              const extra = unwatched.length - shown.length;
              if (shown.length === 0) return null;
              return (
                <div className="mt-8">
                  <h2 className="text-xs font-semibold tracking-widest uppercase mb-3 flex items-center gap-2" style={{ color: "var(--text-tertiary)" }}>
                    Henüz İzlemediğin Diziler ({unwatched.length})
                    {extra > 0 && (
                      <span className="text-[9px] font-normal px-1.5 py-0.5 rounded-full" style={{ background: "var(--pill-active)", color: "var(--text-secondary)" }}>
                        +{extra} daha
                      </span>
                    )}
                  </h2>
                  <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                    {shown.map((s) => (
                      <Link key={s.id} href={`/series/${s.id}`} className="group">
                        <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                          {s.poster_path && (
                            <Image src={`${TMDB_POSTER}${s.poster_path}`} alt={s.name || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-200" />
                          )}
                        </div>
                        <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">{s.name}</p>
                      </Link>
                    ))}
                  </div>
                </div>
              );
            })()}
          </>
        ) : (
          <>
            {/* Bilinen Filmler — unauthenticated fallback */}
            {topMovies.length > 0 && (
              <div className="mt-8">
                <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
                  Bilinen Filmler
                </h2>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                  {topMovies.map((m) => (
                    <Link key={m.id} href={`/movies/${m.id}`} className="group">
                      <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                        {m.poster_path && (
                          <Image src={`${TMDB_POSTER}${m.poster_path}`} alt={m.title || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-200" />
                        )}
                      </div>
                      <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">{m.title}</p>
                      {m.character && (
                        <p className="text-[9px] text-text-tertiary/70 leading-tight line-clamp-1">{m.character}</p>
                      )}
                    </Link>
                  ))}
                </div>
              </div>
            )}

            {/* Bilinen Diziler — unauthenticated fallback */}
            {topSeries.length > 0 && (
              <div className="mt-8">
                <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
                  Bilinen Diziler
                </h2>
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2 sm:gap-3">
                  {topSeries.map((s) => (
                    <Link key={s.id} href={`/series/${s.id}`} className="group">
                      <div className="relative aspect-[2/3] rounded-lg overflow-hidden bg-surface-raised">
                        {s.poster_path && (
                          <Image src={`${TMDB_POSTER}${s.poster_path}`} alt={s.name || ""} fill className="object-cover group-hover:scale-105 transition-transform duration-200" />
                        )}
                      </div>
                      <p className="text-[10px] text-text-tertiary mt-1 leading-tight line-clamp-2 group-hover:text-text-primary transition-colors">{s.name}</p>
                      {s.character && (
                        <p className="text-[9px] text-text-tertiary/70 leading-tight line-clamp-1">{s.character}</p>
                      )}
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
