import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";
import { spotifyFetchWithRetry } from "@/lib/external/spotify";

export async function GET(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ tracks: [] });

  const params = req.nextUrl.searchParams;
  const limitRaw = parseInt(params.get("limit") || "5", 10);
  const limit = Math.min(Math.max(isNaN(limitRaw) ? 5 : limitRaw, 1), 50);
  const after = params.get("after");

  const qs = new URLSearchParams({ limit: String(limit) });
  if (after && /^\d+$/.test(after)) qs.set("after", after);

  try {
    const res = await spotifyFetchWithRetry(
      `https://api.spotify.com/v1/me/player/recently-played?${qs.toString()}`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );

    if (!res.ok) return NextResponse.json({ tracks: [] });
    const data = await res.json();

    const tracks = (data.items || []).map((item: {
      track: {
        id: string;
        name: string;
        artists: { name: string }[];
        album: { name: string; images: { url: string }[] };
        external_urls: { spotify: string };
        duration_ms: number;
        preview_url: string | null;
      };
    }) => ({
      id: `spotify-${item.track.id}`,
      spotifyId: item.track.id,
      title: item.track.name,
      artist: item.track.artists.map((a) => a.name).join(", "),
      album: item.track.album.name,
      albumArtUrl: item.track.album.images?.[0]?.url ?? null,
      spotifyUrl: item.track.external_urls.spotify,
      duration: Math.round(item.track.duration_ms / 1000),
      previewUrl: item.track.preview_url ?? undefined,
      source: "spotify" as const,
    }));

    return NextResponse.json({ tracks });
  } catch {
    return NextResponse.json({ tracks: [] });
  }
}
