import { NextRequest } from "next/server";

/**
 * Spotify access token'ı cookie'den okur.
 * Token yoksa refresh endpoint'ini çağırır ve yeni token'ı response body'den alır.
 * Vercel serverless ortamında server→server cookie propagation'ı güvenilir değil;
 * bu yüzden refresh sonrası access_token'ı JSON body'den okuyoruz.
 */
export async function getSpotifyAccessToken(req: NextRequest): Promise<string | null> {
  // 1. Önce mevcut access token'ı dene
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  if (accessToken) return accessToken;

  // 2. Refresh token var mı?
  const refreshToken = req.cookies.get("spotify_refresh_token")?.value;
  if (!refreshToken) return null;

  // 3. Refresh endpoint'ini çağır — token'ı body'den al
  try {
    const res = await fetch(`${req.nextUrl.origin}/api/auth/spotify/refresh`, {
      method: "POST",
      headers: { cookie: req.headers.get("cookie") || "" },
    });

    if (!res.ok) return null;

    // ✅ access_token artık body'den geliyor — cookie'nin req'e yansımasını beklemiyoruz
    const data = await res.json();
    return data.access_token || null;
  } catch {
    return null;
  }
}
