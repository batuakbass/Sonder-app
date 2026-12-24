import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";
import { spotifyFetchWithRetry } from "@/lib/external/spotify";

export const maxDuration = 55;

type TimeRange = "short_term" | "medium_term" | "long_term";
const TIME_RANGE_LABEL: Record<TimeRange, string> = {
  short_term: "son 4 haftada",
  medium_term: "son 6 ayda",
  long_term: "tüm dinleme geçmişinde",
};

export async function GET(req: NextRequest) {
  // Spotify token'ı tek başına yetmez: rota Gemini kotası harcıyor.
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "login_required" }, { status: 401 });

  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const rawRange = req.nextUrl.searchParams.get("time_range");
  const timeRange: TimeRange =
    rawRange === "medium_term" || rawRange === "long_term" ? rawRange : "short_term";

  const topRes = await spotifyFetchWithRetry(
    `https://api.spotify.com/v1/me/top/tracks?time_range=${timeRange}&limit=10`,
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
  const geminiPrompt = `Bir müzik küratörüsün. Kullanıcının ${TIME_RANGE_LABEL[timeRange]} en çok dinlediği şarkılara bak ve kısa bir vibe analizi yap.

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
    timeRange,
  });
}
