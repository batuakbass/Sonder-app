import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function PUT(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const body = await req.json();
  let spotifyId = body.spotifyId;

  if (!spotifyId && body.title && body.artist) {
    try {
      const query = encodeURIComponent(`track:${body.title} artist:${body.artist}`);
      const searchRes = await fetch(
        `https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (searchRes.ok) {
        const searchData = await searchRes.json();
        spotifyId = searchData.tracks?.items?.[0]?.id;
      }
    } catch (e) {
      console.error("Spotify search in save-track route failed:", e);
    }
  }

  if (!spotifyId) return NextResponse.json({ error: "spotifyId or track details required." }, { status: 400 });

  const res = await fetch(`https://api.spotify.com/v1/me/tracks?ids=${spotifyId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) return NextResponse.json({ error: "Kayıt başarısız." }, { status: 502 });
  return NextResponse.json({ saved: true });
}
