import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function POST(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const { playlistId, tracks } = await req.json();
  // tracks: { title: string; artist: string; spotifyId?: string }[]

  if (!playlistId || !Array.isArray(tracks) || tracks.length === 0) {
    return NextResponse.json({ error: "playlistId and tracks required" }, { status: 400 });
  }

  // Her parçayı Spotify'da ara → URI al
  const uriResults = await Promise.all(
    tracks.slice(0, 50).map(async (track: { title: string; artist: string; spotifyId?: string }) => {
      if (track.spotifyId) return `spotify:track:${track.spotifyId}`;
      try {
        const query = encodeURIComponent(`track:${track.title} artist:${track.artist}`);
        const res = await fetch(
          `https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`,
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (!res.ok) return null;
        const data = await res.json();
        return data.tracks?.items?.[0]?.uri ?? null;
      } catch {
        return null;
      }
    })
  );

  const uris = uriResults.filter((u): u is string => u !== null);

  if (uris.length === 0) {
    return NextResponse.json({ error: "Hiçbir parça Spotify'da bulunamadı." }, { status: 404 });
  }

  // Mevcut playlist'e ekle
  const addRes = await fetch(`https://api.spotify.com/v1/playlists/${playlistId}/tracks`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ uris }),
  });

  if (addRes.status === 401) return NextResponse.json({ error: "token_expired" }, { status: 401 });
  if (!addRes.ok) {
    const errorText = await addRes.text();
    console.error("Spotify API error during add-tracks:", addRes.status, errorText);
    const errorMsg = addRes.status === 403 ? "playlist_modify_forbidden" : "add_failed";
    return NextResponse.json({ error: errorMsg, details: errorText }, { status: 502 });
  }

  return NextResponse.json({ tracksAdded: uris.length });
}
