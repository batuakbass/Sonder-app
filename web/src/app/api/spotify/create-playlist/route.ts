import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function POST(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const { title, description, tracks } = await req.json();
  // tracks: { artist: string; title: string }[]

  if (!title || !Array.isArray(tracks) || tracks.length === 0) {
    return NextResponse.json({ error: "Eksik parametre." }, { status: 400 });
  }

  // 1. Kullanıcı ID'sini al
  const meRes = await fetch("https://api.spotify.com/v1/me", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!meRes.ok) return NextResponse.json({ error: "spotify_auth_failed" }, { status: 401 });
  const me = await meRes.json();

  // 2. Playlist oluştur
  const createRes = await fetch(`https://api.spotify.com/v1/users/${me.id}/playlists`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: title,
      description: description || `Sondera tarafından oluşturuldu`,
      public: false,
    }),
  });
  if (!createRes.ok) return NextResponse.json({ error: "playlist_create_failed" }, { status: 502 });
  const playlist = await createRes.json();

  // 3. Her şarkıyı Spotify'da ara — spotifyId varsa direkt URI, yoksa arama
  const uriResults = await Promise.all(
    tracks.slice(0, 50).map(async (track: { artist: string; title: string; spotifyId?: string }) => {
      if (track.spotifyId) return `spotify:track:${track.spotifyId}`;
      try {
        const query = encodeURIComponent(`track:${track.title} artist:${track.artist}`);
        const searchRes = await fetch(
          `https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!searchRes.ok) return null;
        const searchData = await searchRes.json();
        return searchData.tracks?.items?.[0]?.uri ?? null;
      } catch {
        return null;
      }
    })
  );
  const uris = uriResults.filter((u): u is string => u !== null);

  if (uris.length === 0) {
    return NextResponse.json({ error: "Hiçbir şarkı Spotify'da bulunamadı." }, { status: 404 });
  }

  // 4. Track'leri playlist'e ekle
  await fetch(`https://api.spotify.com/v1/playlists/${playlist.id}/tracks`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ uris }),
  });

  return NextResponse.json({
    playlistId: playlist.id,
    playlistUrl: playlist.external_urls?.spotify,
    tracksAdded: uris.length,
  });
}
