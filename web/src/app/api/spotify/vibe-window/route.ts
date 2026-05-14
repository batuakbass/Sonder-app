import { NextRequest, NextResponse } from "next/server";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";

export const maxDuration = 55;

type VibeWindow = "day" | "week" | "month" | "all";

const WINDOW_LABEL: Record<VibeWindow, string> = {
  day: "son 24 saatte",
  week: "son 7 günde",
  month: "son 4 haftada",
  all: "tüm zamanlarda",
};

interface Track {
  title: string;
  artist: string;
  album: string;
}

async function fetchRecentTracks(token: string, afterMs: number): Promise<Track[]> {
  const qs = new URLSearchParams({ limit: "50", after: String(afterMs) });
  const res = await fetch(
    `https://api.spotify.com/v1/me/player/recently-played?${qs.toString()}`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return (data.items || []).map(
    (item: { track: { name: string; artists: { name: string }[]; album: { name: string } } }) => ({
      title: item.track.name,
      artist: item.track.artists.map((a) => a.name).join(", "),
      album: item.track.album.name,
    })
  );
}

async function fetchTopTracks(
  token: string,
  range: "short_term" | "medium_term" | "long_term"
): Promise<Track[]> {
  const res = await fetch(
    `https://api.spotify.com/v1/me/top/tracks?time_range=${range}&limit=20`,
    { headers: { Authorization: `Bearer ${token}` } }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return (data.items || []).map(
    (item: { name: string; artists: { name: string }[]; album: { name: string } }) => ({
      title: item.name,
      artist: item.artists.map((a) => a.name).join(", "),
      album: item.album.name,
    })
  );
}

export async function GET(req: NextRequest) {
  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const rawWindow = req.nextUrl.searchParams.get("window");
  const requested: VibeWindow =
    rawWindow === "day" || rawWindow === "week" || rawWindow === "all" ? rawWindow : "month";

  const now = Date.now();
  // Talep edilen pencereden başlayıp boşsa kademeli olarak daha geniş pencerelere düş.
  // Böylece "yeni bağlanmış / 24 saatte hiç dinlememiş" kullanıcı boş ekran görmüyor.
  const fallbackChain: VibeWindow[] =
    requested === "day"   ? ["day", "week", "month", "all"] :
    requested === "week"  ? ["week", "month", "all"] :
    requested === "month" ? ["month", "all"] :
                            ["all"];

  let tracks: Track[] = [];
  let usedWindow: VibeWindow = requested;
  for (const w of fallbackChain) {
    if (w === "day") {
      tracks = await fetchRecentTracks(accessToken, now - 24 * 60 * 60 * 1000);
    } else if (w === "week") {
      tracks = await fetchRecentTracks(accessToken, now - 7 * 24 * 60 * 60 * 1000);
      if (tracks.length < 5) tracks = await fetchTopTracks(accessToken, "short_term");
    } else if (w === "month") {
      tracks = await fetchTopTracks(accessToken, "short_term");
    } else {
      tracks = await fetchTopTracks(accessToken, "long_term");
    }
    if (tracks.length > 0) {
      usedWindow = w;
      break;
    }
  }

  if (tracks.length === 0) {
    return NextResponse.json(
      { error: "no_tracks", window: requested, tracks: [], vibe: null },
      { status: 404 }
    );
  }

  const window = usedWindow;

  const apiKey = process.env.GEMINI_API_KEY!;
  const top = tracks.slice(0, 15);
  const prompt = `Bir müzik küratörüsün. Kullanıcının ${WINDOW_LABEL[window]} dinlediği şarkılara bak ve kısa bir vibe analizi yap.

ŞARKILAR:
${top.map((t, i) => `${i + 1}. "${t.title}" — ${t.artist} (${t.album})`).join("\n")}

Aşağıdaki JSON formatında yanıt ver, başka hiçbir şey yazma:
{
  "summary": "Türkçe, 1-2 cümle kişisel vibe özeti. Müzikal atmosferi ve duygusal tonu yansıt.",
  "mood": "Tek kelime Türkçe ruh hali (örn: melankolik, enerjik, odaklı, nostaljik, huzurlu, coşkulu)",
  "genres": ["3-4 tane dominant tür"],
  "vibe_tags": ["4-5 kısa atmosfer etiketi"]
}`;

  let vibe = {
    summary: `${WINDOW_LABEL[window]} dinlediklerin analiz edildi.`,
    mood: "keşifçi",
    genres: [] as string[],
    vibe_tags: [] as string[],
  };

  try {
    const text = await callGemini(apiKey, prompt, {
      model: "flash-lite",
      temperature: 0.4,
      maxOutputTokens: 512,
      jsonMode: true,
    });
    const parsed = parseGeminiJSON<typeof vibe>(text);
    if (parsed) vibe = parsed;
  } catch {
    // Gemini hatası — default vibe
  }

  return NextResponse.json({
    window,
    requestedWindow: requested,
    fellBack: usedWindow !== requested,
    tracks: top,
    vibe,
  });
}
