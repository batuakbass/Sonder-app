import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function PUT(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const { spotifyId } = await req.json();
  if (!spotifyId) return NextResponse.json({ error: "spotifyId gerekli." }, { status: 400 });

  const res = await fetch(`https://api.spotify.com/v1/me/tracks?ids=${spotifyId}`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) return NextResponse.json({ error: "Kayıt başarısız." }, { status: 502 });
  return NextResponse.json({ saved: true });
}
