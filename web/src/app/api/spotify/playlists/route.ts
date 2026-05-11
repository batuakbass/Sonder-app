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

export async function GET(req: NextRequest) {
  const accessToken = await getAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  let playlists: {
=======
export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  // Tüm playlist'leri çek (sayfalama ile)
  const playlists: {
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c
    id: string;
    name: string;
    imageUrl: string | null;
    trackCount: number;
    owner: string;
<<<<<<< HEAD
    isPublic: boolean;
=======
    isOwn: boolean;
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c
  }[] = [];

  let url: string | null = "https://api.spotify.com/v1/me/playlists?limit=50";

<<<<<<< HEAD
  while (url) {
    const res: Response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 401) return NextResponse.json({ error: "token_expired" }, { status: 401 });
    if (!res.ok) break;

    type SpotifyPlaylistRaw = {
      id: string;
      name: string;
      images?: { url: string }[];
      tracks?: { total: number };
      owner?: { display_name: string };
      public?: boolean;
    };
    const data: { items?: SpotifyPlaylistRaw[]; next?: string } = await res.json();
    for (const p of data.items || []) {
      if (!p) continue;
      playlists.push({
        id: p.id,
        name: p.name,
        imageUrl: p.images?.[0]?.url || null,
        trackCount: p.tracks?.total || 0,
        owner: p.owner?.display_name || "",
        isPublic: p.public ?? false,
      });
    }
    url = data.next || null;
=======
  // Kullanıcı ID'sini al
  const meRes = await fetch("https://api.spotify.com/v1/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const me = meRes.ok ? await meRes.json() : null;
  const userId = me?.id;

  while (url) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) break;
    const data = await res.json();

    for (const pl of data.items || []) {
      if (!pl) continue;
      playlists.push({
        id: pl.id,
        name: pl.name,
        imageUrl: pl.images?.[0]?.url ?? null,
        trackCount: pl.tracks?.total ?? 0,
        owner: pl.owner?.display_name ?? "Bilinmiyor",
        isOwn: pl.owner?.id === userId,
      });
    }

    url = data.next ?? null;
    if (playlists.length >= 100) break; // Makul bir limit
>>>>>>> 220dac6afdf67d04fc997d6127a903242872b40c
  }

  return NextResponse.json({ playlists });
}
