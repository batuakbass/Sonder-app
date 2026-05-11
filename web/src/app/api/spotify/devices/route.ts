import { NextRequest, NextResponse } from "next/server";

async function getAccessToken(req: NextRequest): Promise<string | null> {
  let accessToken = req.cookies.get("spotify_access_token")?.value;
  if (accessToken) return accessToken;

  const refreshToken = req.cookies.get("spotify_refresh_token")?.value;
  if (!refreshToken) return null;

  const res = await fetch(`${req.nextUrl.origin}/api/auth/spotify/refresh`, {
    method: "POST",
    headers: { cookie: req.headers.get("cookie") || "" },
  });
  if (!res.ok) return null;

  accessToken = req.cookies.get("spotify_access_token")?.value;
  return accessToken || null;
}

export async function GET(req: NextRequest) {
  const accessToken = await getAccessToken(req);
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
