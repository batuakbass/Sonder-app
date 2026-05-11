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

export async function POST(req: NextRequest) {
  const accessToken = await getAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const { action, deviceId, uri, positionMs } = await req.json();

  const headers = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
  };

  let url = "";
  let method = "PUT";
  let body: string | undefined;

  switch (action) {
    case "play":
      url = deviceId
        ? `https://api.spotify.com/v1/me/player/play?device_id=${deviceId}`
        : "https://api.spotify.com/v1/me/player/play";
      body = JSON.stringify({
        ...(uri ? { uris: [uri] } : {}),
        ...(positionMs !== undefined ? { position_ms: positionMs } : {}),
      });
      break;
    case "pause":
      url = "https://api.spotify.com/v1/me/player/pause";
      break;
    case "next":
      url = "https://api.spotify.com/v1/me/player/next";
      method = "POST";
      break;
    case "previous":
      url = "https://api.spotify.com/v1/me/player/previous";
      method = "POST";
      break;
    case "seek":
      url = `https://api.spotify.com/v1/me/player/seek?position_ms=${positionMs || 0}`;
      break;
    default:
      return NextResponse.json({ error: "Geçersiz eylem." }, { status: 400 });
  }

  const res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(6000) });

  if (res.status === 401) return NextResponse.json({ error: "token_expired" }, { status: 401 });
  if (res.status === 204 || res.status === 200) {
    return NextResponse.json({ ok: true, success: true });
  }

  // 403: Premium gerekli, 404: aktif cihaz yok
  if (res.status === 403) {
    return NextResponse.json({ error: "Spotify Premium gerekli." }, { status: 403 });
  }
  if (res.status === 404) {
    return NextResponse.json({ error: "Aktif Spotify cihazı bulunamadı." }, { status: 404 });
  }

  return NextResponse.json({ error: "Playback kontrolü başarısız." }, { status: 502 });
}
