import { NextRequest, NextResponse } from "next/server";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";

async function refreshIfNeeded(req: NextRequest): Promise<string | null> {
  const accessToken = req.cookies.get("spotify_access_token")?.value;
  if (accessToken) return accessToken;

  const refreshToken = req.cookies.get("spotify_refresh_token")?.value;
  if (!refreshToken) return null;

  const res = await fetch(`${req.nextUrl.origin}/api/auth/spotify/refresh`, {
    method: "POST",
    headers: { cookie: req.headers.get("cookie") || "" },
  });
  if (!res.ok) return null;

  // After refresh, token is in cookie — caller must re-read from cookie on next req.
  // We return a sentinel so caller knows to re-fetch after redirect.
  return "__refreshed__";
}

export async function GET(req: NextRequest) {
  let accessToken = req.cookies.get("spotify_access_token")?.value;

  if (!accessToken) {
    const refreshResult = await refreshIfNeeded(req);
    if (!refreshResult) {
      return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
    }
    // Token was refreshed — client should retry; for server-side we read from cookie again
    accessToken = req.cookies.get("spotify_access_token")?.value;
    if (!accessToken) {
      return NextResponse.json({ error: "token_refresh_failed" }, { status: 401 });
    }
  }

  // Fetch top tracks (short_term = ~4 weeks)
  const topRes = await fetch(
    "https://api.spotify.com/v1/me/top/tracks?time_range=short_term&limit=10",
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (topRes.status === 401) {
    return NextResponse.json({ error: "token_expired" }, { status: 401 });
  }

  if (!topRes.ok) {
    return NextResponse.json({ error: "spotify_fetch_failed" }, { status: 502 });
  }

  const topData = await topRes.json();
  const tracks: { title: string; artist: string; album: string }[] = (topData.items || []).map(
    (item: { name: string; artists: { name: string }[]; album: { name: string } }) => ({
      title: item.name,
      artist: item.artists.map((a) => a.name).join(", "),
      album: item.album.name,
    })
  );

  if (tracks.length === 0) {
    return NextResponse.json({ error: "no_tracks" }, { status: 404 });
  }

  // Gemini vibe analysis
  const apiKey = process.env.GEMINI_API_KEY!;
  const geminiPrompt = `Bir müzik küratörüsün. Kullanıcının son 4 haftada en çok dinlediği şarkılara bak ve kısa bir vibe analizi yap.

ŞARKİLAR:
${tracks.map((t, i) => `${i + 1}. "${t.title}" — ${t.artist} (${t.album})`).join("\n")}

Aşağıdaki JSON formatında yanıt ver, başka hiçbir şey yazma:
{
  "summary": "Türkçe, 1-2 cümle kişisel vibe özeti. Müzikal atmosferi ve duygusal tonu yansıt.",
  "mood": "Tek kelime Türkçe ruh hali (örn: melankolik, enerjik, odaklı, nostaljik, huzurlu, coşkulu)",
  "genres": ["3-4 tane dominant tür"],
  "vibe_tags": ["4-5 kısa atmosfer etiketi"]
}`;

  let vibeData = {
    summary: "Müzikal zevkin analiz edildi.",
    mood: "keşifçi",
    genres: [] as string[],
    vibe_tags: [] as string[],
  };

  try {
    const text = await callGemini(apiKey, geminiPrompt, { model: "flash-lite", temperature: 0.4, maxOutputTokens: 512 });
    const parsed = parseGeminiJSON<typeof vibeData>(text);
    if (parsed) vibeData = parsed;
  } catch {
    // Gemini hatası — default vibe kullan
  }

  return NextResponse.json({
    tracks,
    vibe: vibeData,
  });
}
