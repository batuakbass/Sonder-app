import { NextRequest, NextResponse } from "next/server";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export async function GET(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const res = await fetch("https://api.spotify.com/v1/me/player/devices", {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(6000),
  });

  if (res.status === 401) return NextResponse.json({ error: "token_expired" }, { status: 401 });
  if (!res.ok) return NextResponse.json({ devices: [] });

  const data = await res.json();
  const devices = (data.devices || []).map((d: {
    id: string;
    name: string;
    type: string;
    is_active: boolean;
    volume_percent: number;
  }) => ({
    id: d.id,
    name: d.name,
    type: d.type,
    isActive: d.is_active,
    volume: d.volume_percent,
    volumePercent: d.volume_percent,
  }));

  return NextResponse.json({ devices });
}
