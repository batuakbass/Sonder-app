import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

type TimeRange = "short_term" | "medium_term" | "long_term";

export async function GET(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const rawRange = req.nextUrl.searchParams.get("time_range");
  const timeRange: TimeRange =
    rawRange === "medium_term" || rawRange === "long_term" ? rawRange : "short_term";
  const limitRaw = parseInt(req.nextUrl.searchParams.get("limit") || "10", 10);
  const limit = Math.min(Math.max(isNaN(limitRaw) ? 10 : limitRaw, 1), 50);

  try {
    const res = await fetch(
      `https://api.spotify.com/v1/me/top/artists?time_range=${timeRange}&limit=${limit}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (res.status === 401) return NextResponse.json({ error: "token_expired" }, { status: 401 });
    if (!res.ok) return NextResponse.json({ artists: [], timeRange });

    const data = await res.json();
    const artists = (data.items || []).map(
      (a: { id: string; name: string; images: { url: string }[]; genres: string[] }) => ({
        id: a.id,
        name: a.name,
        imageUrl: a.images?.[0]?.url ?? null,
        genres: a.genres || [],
      })
    );

    return NextResponse.json({ artists, timeRange });
  } catch {
    return NextResponse.json({ artists: [], timeRange });
  }
}
