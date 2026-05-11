import { NextRequest, NextResponse } from "next/server";

<<<<<<< HEAD
async function getAccessToken(req: NextRequest): Promise<string | null> {
  let accessToken = req.cookies.get("spotify_access_token")?.value;
  if (accessToken) return accessToken;

  const refreshToken = req.cookies.get("spotify_refresh_token")?.value;
  if (!refreshToken) return null;

  const res = await fetch(`${req.nextUrl.origin}/api/auth/spotify/refresh`, {
    method: "POST",
    headers: { cookie: req.headers.get("cookie") || "" },
  });
  if (!res.ok) return null;

  accessToken = req.cookies.get("spotify_access_token")?.value;
  return accessToken || null;
}

export async function POST(req: NextRequest) {
  const accessToken = await getAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const { playlistId } = await req.json();
  if (!playlistId) return NextResponse.json({ error: "playlistId required" }, { status: 400 });

  // Playlist'teki tüm parçaları çek (paginated)
  type RawTrack = { name: string; artists: { id: string; name: string }[] };
  let tracks: RawTrack[] = [];
  let url: string | null =
    `https://api.spotify.com/v1/playlists/${playlistId}/tracks?limit=100&fields=next,items(track(name,artists(id,name)))`;

  while (url) {
    const res: Response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (res.status === 401) return NextResponse.json({ error: "token_expired" }, { status: 401 });
    if (!res.ok) break;

    type TrackItem = { track?: RawTrack };
    const data: { items?: TrackItem[]; next?: string } = await res.json();
    for (const item of data.items || []) {
      if (item?.track) tracks.push(item.track);
    }
    url = data.next || null;
  }

  if (tracks.length === 0) return NextResponse.json({ error: "empty_playlist" }, { status: 404 });

  // Benzersiz sanatçı ID'lerini topla
  const artistIdToName = new Map<string, string>();
  for (const track of tracks) {
    for (const artist of track.artists || []) {
      if (artist.id) artistIdToName.set(artist.id, artist.name);
    }
  }

  // Sanatçı türlerini batch olarak çek (max 50'lik gruplar)
  const artistIds = Array.from(artistIdToName.keys());
  const genreMap = new Map<string, string[]>(); // artistId → genres

  for (let i = 0; i < artistIds.length; i += 50) {
    const batch = artistIds.slice(i, i + 50);
    const res = await fetch(
      `https://api.spotify.com/v1/artists?ids=${batch.join(",")}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.ok) {
      const data = await res.json();
      for (const artist of data.artists || []) {
        if (artist?.id) genreMap.set(artist.id, artist.genres || []);
      }
    }
  }

  // Frekans analizi
  const genreFreq = new Map<string, number>();
  const artistTrackCount = new Map<string, number>();

  for (const track of tracks) {
    for (const artist of track.artists || []) {
      artistTrackCount.set(artist.name, (artistTrackCount.get(artist.name) || 0) + 1);
      for (const genre of genreMap.get(artist.id) || []) {
        genreFreq.set(genre, (genreFreq.get(genre) || 0) + 1);
      }
    }
  }

  const topGenres = [...genreFreq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre]) => genre);

  const topArtists = [...artistTrackCount.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, trackCount]) => ({ name, trackCount }));

  const genreDistribution = Object.fromEntries(
    [...genreFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
  );

  const uniqueGenreCount = genreFreq.size;
  const diversityScore = Math.min(1, uniqueGenreCount / Math.max(tracks.length * 0.5, 1));

  const summary =
    topGenres.length > 0
      ? `Ağırlıklı olarak ${topGenres.slice(0, 2).join(" ve ")}`
      : "Çeşitli türlerden oluşan karma bir playlist";
=======
interface SpotifyTrackItem {
  track: {
    id: string;
    name: string;
    artists: { id: string; name: string }[];
  } | null;
}

interface SpotifyArtist {
  id: string;
  name: string;
  genres: string[];
}

export async function POST(req: NextRequest) {
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const { playlistId } = await req.json();
  if (!playlistId) return NextResponse.json({ error: "playlistId gerekli." }, { status: 400 });

  // ─── 1. Playlist parçalarını çek ───
  const tracks: { id: string; name: string; artistIds: string[]; artistNames: string[] }[] = [];
  let tracksUrl: string | null = `https://api.spotify.com/v1/playlists/${playlistId}/tracks?limit=100&fields=next,items(track(id,name,artists(id,name)))`;

  while (tracksUrl) {
    const res = await fetch(tracksUrl, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) break;
    const data = await res.json();

    for (const item of (data.items || []) as SpotifyTrackItem[]) {
      if (!item?.track?.id) continue;
      tracks.push({
        id: item.track.id,
        name: item.track.name,
        artistIds: item.track.artists.map((a) => a.id),
        artistNames: item.track.artists.map((a) => a.name),
      });
    }

    tracksUrl = data.next ?? null;
    if (tracks.length >= 500) break;
  }

  if (tracks.length === 0) {
    return NextResponse.json({ error: "Playlist boş veya erişilemiyor." }, { status: 404 });
  }

  // ─── 2. Benzersiz sanatçı ID'lerini topla ───
  const artistIdSet = new Set<string>();
  for (const t of tracks) {
    t.artistIds.forEach((id) => artistIdSet.add(id));
  }
  const uniqueArtistIds = [...artistIdSet].slice(0, 200);

  // ─── 3. Sanatçıları batch halinde çek (max 50'lik gruplar) ───
  const artistMap = new Map<string, SpotifyArtist>();
  const chunks: string[][] = [];
  for (let i = 0; i < uniqueArtistIds.length; i += 50) {
    chunks.push(uniqueArtistIds.slice(i, i + 50));
  }

  await Promise.allSettled(
    chunks.map(async (chunk) => {
      try {
        const res = await fetch(
          `https://api.spotify.com/v1/artists?ids=${chunk.join(",")}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
            signal: AbortSignal.timeout(8000),
          }
        );
        if (!res.ok) return;
        const data = await res.json();
        for (const artist of (data.artists || []) as SpotifyArtist[]) {
          if (artist?.id) artistMap.set(artist.id, artist);
        }
      } catch {
        // chunk hataları sessizce geç
      }
    })
  );

  // ─── 4. Tür frekans analizi ───
  const genreFreq: Record<string, number> = {};
  const artistFreq: Record<string, number> = {};

  for (const track of tracks) {
    for (const artistId of track.artistIds) {
      const artist = artistMap.get(artistId);
      if (!artist) continue;
      // Sanatçı frekansı
      artistFreq[artist.name] = (artistFreq[artist.name] || 0) + 1;
      // Tür frekansı
      for (const genre of artist.genres) {
        genreFreq[genre] = (genreFreq[genre] || 0) + 1;
      }
    }
  }

  // ─── 5. Sonuçları sırala ───
  const topGenres = Object.entries(genreFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([genre, count]) => ({ genre, count }));

  const topArtists = Object.entries(artistFreq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name, trackCount]) => ({
      name,
      trackCount,
      genres: artistMap.get(
        [...artistMap.entries()].find(([, a]) => a.name === name)?.[0] || ""
      )?.genres?.slice(0, 3) || [],
    }));

  // ─── 6. Çeşitlilik skoru ───
  const uniqueGenres = Object.keys(genreFreq).length;
  const diversityScore = Math.min(1, uniqueGenres / Math.max(1, tracks.length / 5));
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c

  return NextResponse.json({
    playlistId,
    trackCount: tracks.length,
    analysis: {
      topGenres,
      topArtists,
<<<<<<< HEAD
      genreDistribution,
      diversityScore: Math.round(diversityScore * 100) / 100,
      summary,
=======
      genreDistribution: genreFreq,
      diversityScore: Math.round(diversityScore * 100),
      uniqueGenreCount: uniqueGenres,
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c
    },
  });
}
