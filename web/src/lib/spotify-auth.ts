import { NextRequest } from "next/server";
import { getSupabaseUser } from "@/lib/auth";

/**
 * Spotify access token'ı çöz. Fallback chain:
 *   1. spotify_access_token cookie (taze)
 *   2. spotify_refresh_token cookie → /api/auth/spotify/refresh
 *   3. Gmail user varsa → spotify_connections.refresh_token (cross-device süreklilik)
 *
 * Adım 3 sayesinde: kullanıcı laptop'ta Spotify bağladıysa, telefonda Gmail
 * ile giriş yaptığında cookie olmasa bile Spotify çalışır.
 */
export async function getSpotifyAccessToken(req: NextRequest): Promise<string | null> {
  // 1. Mevcut access token
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  if (accessToken) return accessToken;

  // 2. Cookie'de refresh token var → refresh endpoint
  const cookieRefresh = req.cookies.get("spotify_refresh_token")?.value;
  if (cookieRefresh) {
    try {
      const res = await fetch(`${req.nextUrl.origin}/api/auth/spotify/refresh`, {
        method: "POST",
        headers: { cookie: req.headers.get("cookie") || "" },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.access_token) return data.access_token;
      }
    } catch {
      // Refresh hata verdi — DB fallback'e düş
    }
  }

  // 3. DB fallback — Gmail user + spotify_connections row
  try {
    const { user, supabase } = await getSupabaseUser(req);
    if (!user) return null;

    const { data, error } = await supabase
      .from("spotify_connections")
      .select("refresh_token")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error || !data?.refresh_token) return null;

    const clientId = process.env.SPOTIFY_CLIENT_ID!;
    const clientSecret = process.env.SPOTIFY_CLIENT_SECRET!;

    const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: data.refresh_token,
      }),
    });

    if (!tokenRes.ok) return null;
    const tokens = await tokenRes.json();

    // Spotify yeni bir refresh_token verdiyse DB'yi güncelle
    if (tokens.refresh_token && tokens.refresh_token !== data.refresh_token) {
      await supabase
        .from("spotify_connections")
        .update({ refresh_token: tokens.refresh_token })
        .eq("user_id", user.id);
    }

    return tokens.access_token ?? null;
  } catch {
    return null;
  }
}
