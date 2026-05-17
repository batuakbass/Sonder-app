import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { checkAndIncrementQuota } from "@/lib/quota/perUser";
import { getSimilarArtists, getArtistTopTracks } from "@/lib/external/lastfm";
import { cacheOrFetch } from "@/lib/cache/external";
// TODO: ListenBrainz fresh releases + similar artists for music discover (Wave 12)
// import { getListenBrainzFreshReleases } from "@/lib/external/listenbrainz";
// TODO: Discogs genre enrich (when discogs.ts is created)
// import {} from "@/lib/external/discogs";

export const maxDuration = 55;

// ─── Input validation ─────────────────────────────────────────────────────────

interface DiscoverMusicBody {
  favoriteTrackIds?: string[];
  excludeTrackIds?: string[];
  topArtists?: Array<{ name: string; mbid?: string }>;
  filters?: {
    genres?: string[];
    sort?: "popularity" | "playcount" | "ai";
    yearRange?: [number, number];
  };
}

function validateBody(raw: unknown): DiscoverMusicBody | null {
  if (typeof raw !== "object" || raw === null) return null;
  const body = raw as Record<string, unknown>;

  const favoriteTrackIds = Array.isArray(body.favoriteTrackIds)
    ? (body.favoriteTrackIds as unknown[]).filter((x): x is string => typeof x === "string")
    : [];

  const excludeTrackIds = Array.isArray(body.excludeTrackIds)
    ? (body.excludeTrackIds as unknown[]).filter((x): x is string => typeof x === "string")
    : [];

  const topArtists = Array.isArray(body.topArtists)
    ? (body.topArtists as unknown[]).filter(
        (a): a is { name: string; mbid?: string } =>
          typeof a === "object" &&
          a !== null &&
          typeof (a as Record<string, unknown>).name === "string"
      )
    : [];

  let filters: DiscoverMusicBody["filters"];
  if (typeof body.filters === "object" && body.filters !== null) {
    const f = body.filters as Record<string, unknown>;
    const sort = ["popularity", "playcount", "ai"].includes(String(f.sort))
      ? (f.sort as "popularity" | "playcount" | "ai")
      : undefined;
    const genres = Array.isArray(f.genres)
      ? (f.genres as unknown[]).filter((x): x is string => typeof x === "string")
      : undefined;
    const yearRange =
      Array.isArray(f.yearRange) &&
      f.yearRange.length === 2 &&
      typeof f.yearRange[0] === "number" &&
      typeof f.yearRange[1] === "number"
        ? ([f.yearRange[0], f.yearRange[1]] as [number, number])
        : undefined;

    filters = { sort, genres, yearRange };
  }

  return { favoriteTrackIds, excludeTrackIds, topArtists, filters };
}

// ─── Candidate types ──────────────────────────────────────────────────────────

interface DiscoverCandidateItem {
  trackId: string;
  title: string;
  artist: string;
  albumArt?: string;
  duration?: number;
  source: string;
  reason: string;
}

export interface DiscoverCandidate {
  extId: string;
  source: "ai" | "external" | "lastfm" | "listenbrainz";
  item: DiscoverCandidateItem;
}

// ─── Gemini suggestion shape ──────────────────────────────────────────────────

interface GeminiTrackSuggestion {
  title: string;
  artist: string;
  reason: string;
}

// ─── Simple rank: Gemini first, then Last.fm, then ListenBrainz ──────────────

function rankMusicCandidates(
  candidates: DiscoverCandidate[],
  excludeSet: Set<string>
): DiscoverCandidate[] {
  // Dedup by extId
  const seen = new Set<string>();
  const deduped: DiscoverCandidate[] = [];
  for (const c of candidates) {
    if (seen.has(c.extId) || excludeSet.has(c.extId)) continue;
    seen.add(c.extId);
    deduped.push(c);
  }

  // Priority order: ai > lastfm > external > listenbrainz
  const priority: Record<DiscoverCandidate["source"], number> = {
    ai: 0,
    lastfm: 1,
    external: 2,
    listenbrainz: 3,
  };

  return deduped.sort((a, b) => priority[a.source] - priority[b.source]);
}

// ─── Endpoint ────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 });
  }

  const quota = await checkAndIncrementQuota(user.id);
  if (!quota.allowed) {
    return NextResponse.json({ error: quota.reason }, { status: 429 });
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    return NextResponse.json({ error: "Sunucu yapılandırma hatası." }, { status: 500 });
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek formatı." }, { status: 400 });
  }

  const body = validateBody(rawBody);
  if (!body) {
    return NextResponse.json({ error: "Geçersiz istek formatı." }, { status: 400 });
  }

  const { topArtists = [], excludeTrackIds = [], filters } = body;

  if (topArtists.length === 0) {
    return NextResponse.json(
      { error: "En az 1 sanatçı sağlanmalı (topArtists)." },
      { status: 422 }
    );
  }

  // Cache key for idempotency — same user + same artists → same result (24h)
  const artistKey = topArtists
    .map((a) => a.name.toLowerCase().trim())
    .sort()
    .join(",");
  const filterKey = filters
    ? `${(filters.genres || []).join("|")}-${filters.sort || ""}-${(filters.yearRange || []).join("-")}`
    : "";
  const cacheKey = `music-discover:${user.id}:${artistKey}:${filterKey}`;

  const cached = await cacheOrFetch<{
    candidates: DiscoverCandidate[];
    sources: { ai: number; lastfm: number; listenbrainz: number };
    cached: boolean;
  }>(
    { source: "music-discover", key: cacheKey, ttlSeconds: 86400 },
    async () => {
      const seedArtistNames = topArtists.slice(0, 5).map((a) => a.name);

      // ─── Parallel source calls ──────────────────────────────────────────
      const [geminiResult, lastfmResult] = await Promise.allSettled([
        // 1. Gemini: 12 track suggestions from user's top artists
        (async (): Promise<GeminiTrackSuggestion[]> => {
          const artistList = seedArtistNames.join(", ");
          const prompt = `Müzik küratörüsün. Kullanıcının favori sanatçıları: ${artistList}.

Bu sanatçıların stiline yakın ama onların dışında 12 FARKLI parça öner. Her parça farklı bir sanatçıdan olsun.
${filters?.genres?.length ? `Türler: ${filters.genres.join(", ")}` : ""}
${filters?.yearRange ? `Yıl aralığı: ${filters.yearRange[0]}-${filters.yearRange[1]}` : ""}

Sadece JSON array döndür:
[{"title":"parça adı","artist":"sanatçı adı","reason":"neden önerildi (1 cümle Türkçe)"}]`;

          const raw = await callGemini(geminiKey, prompt, {
            model: "flash-lite",
            temperature: 0.75,
            maxOutputTokens: 1600,
            jsonMode: true,
            maxRetries: 2,
          });
          const parsed = parseGeminiJSON<GeminiTrackSuggestion[]>(raw);
          if (!Array.isArray(parsed)) return [];
          return parsed.filter(
            (t) => typeof t.title === "string" && typeof t.artist === "string"
          );
        })(),

        // 2. Last.fm: similar artists → top tracks
        (async (): Promise<DiscoverCandidate[]> => {
          const apiKey = process.env.LASTFM_API_KEY;
          if (!apiKey) return [];

          // For each seed artist, get similar artists, then get top tracks
          const similarResults = await Promise.allSettled(
            seedArtistNames.slice(0, 3).map((name) => getSimilarArtists(name, 5))
          );

          const similarArtistNames: string[] = [];
          for (const r of similarResults) {
            if (r.status === "fulfilled") {
              similarArtistNames.push(...r.value.slice(0, 3).map((a) => a.name));
            }
          }

          // Dedup similar artists (exclude seeds)
          const seedSet = new Set(seedArtistNames.map((n) => n.toLowerCase()));
          const uniqueSimilar = [
            ...new Set(
              similarArtistNames
                .filter((n) => !seedSet.has(n.toLowerCase()))
                .slice(0, 8)
            ),
          ];

          // Get top tracks for each similar artist
          const trackResults = await Promise.allSettled(
            uniqueSimilar.map((artistName) => getArtistTopTracks(artistName, 2))
          );

          const candidates: DiscoverCandidate[] = [];
          for (let i = 0; i < uniqueSimilar.length; i++) {
            const r = trackResults[i];
            if (r.status !== "fulfilled") continue;
            for (const track of r.value) {
              candidates.push({
                extId: `lastfm:${uniqueSimilar[i].toLowerCase().replace(/\s+/g, "-")}:${track.name.toLowerCase().replace(/\s+/g, "-")}`,
                source: "lastfm",
                item: {
                  trackId: track.mbid || `lastfm:${track.url}`,
                  title: track.name,
                  artist: uniqueSimilar[i],
                  source: "lastfm",
                  reason: `Last.fm: ${uniqueSimilar[i]} sanatçısının favori sanatçılarınla benzerliği nedeniyle önerildi.`,
                },
              });
            }
          }

          return candidates;
        })(),

        // 3. ListenBrainz — TODO: implement in Wave 12
        // (async (): Promise<DiscoverCandidate[]> => { return []; })(),
      ]);

      const geminiSuggestions = geminiResult.status === "fulfilled" ? geminiResult.value : [];
      const lastfmCandidates = lastfmResult.status === "fulfilled" ? lastfmResult.value : [];

      // Build AI candidates
      const aiCandidates: DiscoverCandidate[] = geminiSuggestions.map((s) => ({
        extId: `ai:${s.artist.toLowerCase().replace(/\s+/g, "-")}:${s.title.toLowerCase().replace(/\s+/g, "-")}`,
        source: "ai" as const,
        item: {
          trackId: `ai:${s.artist}:${s.title}`,
          title: s.title,
          artist: s.artist,
          source: "gemini",
          reason: s.reason,
        },
      }));

      // Merge and rank
      const allCandidates = [...aiCandidates, ...lastfmCandidates];
      const excludeSet = new Set(excludeTrackIds);
      const ranked = rankMusicCandidates(allCandidates, excludeSet);

      // Apply genre filter (best-effort, metadata from item)
      let filtered = ranked;
      if (filters?.genres?.length) {
        // Genre filtering is best-effort: keep all if no genre metadata available
        // For future integration with Discogs/MusicBrainz genre data
        filtered = ranked;
      }

      // Apply sort
      if (filters?.sort === "playcount") {
        // Playcount sort: last.fm candidates have playcount, put them first
        filtered = [
          ...filtered.filter((c) => c.source === "lastfm"),
          ...filtered.filter((c) => c.source !== "lastfm"),
        ];
      } else if (filters?.sort === "ai") {
        // AI sort: AI candidates first
        filtered = [
          ...filtered.filter((c) => c.source === "ai"),
          ...filtered.filter((c) => c.source !== "ai"),
        ];
      }
      // "popularity" sort → default order (ai first)

      const aiCount = filtered.filter((c) => c.source === "ai").length;
      const lastfmCount = filtered.filter((c) => c.source === "lastfm").length;
      const listenbrainzCount = filtered.filter((c) => c.source === "listenbrainz").length;

      return {
        candidates: filtered.slice(0, 20),
        sources: { ai: aiCount, lastfm: lastfmCount, listenbrainz: listenbrainzCount },
        cached: false,
      };
    }
  );

  // Mark as cached if returned from cache
  return NextResponse.json({ ...cached, cached: true });
}
