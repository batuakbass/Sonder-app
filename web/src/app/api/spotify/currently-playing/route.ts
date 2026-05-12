import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function GET(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ playing: false });

  try {
    const res = await fetch("https://api.spotify.com/v1/me/player/currently-playing", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    if (res.status === 204 || res.status === 401) return NextResponse.json({ playing: false });
    if (!res.ok) return NextResponse.json({ playing: false });

    const data = await res.json();
    if (!data?.item) return NextResponse.json({ playing: false });

    return NextResponse.json({
      playing: data.is_playing,
      track: {
        id: data.item.id,
        title: data.item.name,
        artist: data.item.artists.map((a: { name: string }) => a.name).join(", "),
        album: data.item.album?.name,
        albumArtUrl: data.item.album?.images?.[0]?.url ?? null,
        spotifyUrl: data.item.external_urls?.spotify,
        progressMs: data.progress_ms,
        durationMs: data.item.duration_ms,
      },
    });
  } catch {
    return NextResponse.json({ playing: false });
  }
}
