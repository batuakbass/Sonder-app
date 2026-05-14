import { NextRequest, NextResponse } from "next/server";

/**
 * Spotify OAuth başlatıcı.
 *
 * redirect_uri request origin'inden dinamik üretilir — böylece prod/dev fark
 * etmez ve SPOTIFY_REDIRECT_URI env hatası riski ortadan kalkar.
 *
 * KOŞUL: Spotify Developer Dashboard → App Settings → Redirect URIs'te
 *        hem production hem `http://127.0.0.1:3000/api/auth/spotify/callback`
 *        kayıtlı olmalı.
 */
export async function GET(req: NextRequest) {
  const clientId = process.env.SPOTIFY_CLIENT_ID!;
  const origin = new URL(req.url).origin;
  const redirectUri = `${origin}/api/auth/spotify/callback`;

  const scopes = [
    "user-top-read",
    "user-read-recently-played",
    "playlist-modify-private",
    "playlist-modify-public",
    "playlist-read-private",
    "playlist-read-collaborative",
    "user-read-private",
    "user-read-email",
    "user-read-playback-state",
    "user-read-currently-playing",
    "user-library-modify",
    "user-modify-playback-state",
  ].join(" ");

  const state = Math.random().toString(36).substring(2, 15);

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    scope: scopes,
    redirect_uri: redirectUri,
    state,
    show_dialog: "false",
  });

  const authUrl = `https://accounts.spotify.com/authorize?${params.toString()}`;

  const response = NextResponse.redirect(authUrl);
  response.cookies.set("spotify_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 600,
    path: "/",
  });

  return response;
}
