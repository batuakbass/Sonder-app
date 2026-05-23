import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function GET(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const title = searchParams.get("title");
  const artist = searchParams.get("artist");

  if (!title || !artist) {
    return NextResponse.json({ error: "title and artist required" }, { status: 400 });
  }

  try {
    const query = encodeURIComponent(`track:${title} artist:${artist}`);
    const res = await fetch(
      `https://api.spotify.com/v1/search?q=${query}&type=track&limit=1`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (!res.ok) return NextResponse.json({ error: "spotify_search_failed" }, { status: 502 });
    const data = await res.json();
    const track = data.tracks?.items?.[0];
    if (!track) return NextResponse.json({ error: "not_found" }, { status: 404 });

    return NextResponse.json({
      spotifyId: track.id,
      spotifyUrl: track.external_urls?.spotify,
    });
  } catch (e) {
    console.error("resolve-track endpoint error:", e);
    return NextResponse.json({ error: "internal_error" }, { status: 500 });
  }
}
