import { NextRequest, NextResponse } from "next/server";

export async function GET(req: NextRequest) {
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  // Tüm playlist'leri çek (sayfalama ile)
  const playlists: {
    id: string;
    name: string;
    imageUrl: string | null;
    trackCount: number;
    owner: string;
    isOwn: boolean;
  }[] = [];

  let url: string | null = "https://api.spotify.com/v1/me/playlists?limit=50";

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
  }

  return NextResponse.json({ playlists });
}
