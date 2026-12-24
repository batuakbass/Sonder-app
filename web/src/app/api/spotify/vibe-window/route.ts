import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";
import { getSpotifyAudioFeatures, type SpotifyAudioFeatures } from "@/lib/external/spotify";
import { aiConfig } from "@/lib/ai/router";
import { getArtistTopTags } from "@/lib/external/lastfm";

export const maxDuration = 55;

type VibeWindow = "day" | "week" | "month" | "all";

const WINDOW_LABEL: Record<VibeWindow, string> = {
  day: "son 24 saatte",
  week: "son 7 günde",
  month: "son 4 haftada",
  all: "tüm zamanlarda",
};

interface Track {
  id: string;          // FAZ 1.4: audio-features için gerekli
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
    (item: { track: { id: string; name: string; artists: { name: string }[]; album: { name: string } } }) => ({
      id: item.track.id,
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
    (item: { id: string; name: string; artists: { name: string }[]; album: { name: string } }) => ({
      id: item.id,
      title: item.name,
      artist: item.artists.map((a) => a.name).join(", "),
      album: item.album.name,
    })
  );
}

interface AudioAverages {
  tempo: number;
  energy: number;
  valence: number;
  danceability: number;
  acousticness: number;
  speechiness: number;
  instrumentalness: number;
  loudness: number;
  modeMajorRatio: number; // 0-1, kaç parça major ton
}

function computeAverages(features: SpotifyAudioFeatures[]): AudioAverages | null {
  if (features.length === 0) return null;
  const avg = (k: keyof SpotifyAudioFeatures) => {
    const nums = features.map((f) => f[k]).filter((n): n is number => typeof n === "number");
    return nums.length === 0 ? 0 : nums.reduce((s, n) => s + n, 0) / nums.length;
  };
  const majorCount = features.filter((f) => f.mode === 1).length;
  return {
    tempo: Math.round(avg("tempo")),
    energy: +avg("energy").toFixed(2),
    valence: +avg("valence").toFixed(2),
    danceability: +avg("danceability").toFixed(2),
    acousticness: +avg("acousticness").toFixed(2),
    speechiness: +avg("speechiness").toFixed(2),
    instrumentalness: +avg("instrumentalness").toFixed(2),
    loudness: +avg("loudness").toFixed(1),
    modeMajorRatio: +(majorCount / features.length).toFixed(2),
  };
}

/** Audio averages → Gemini için yorumlanabilir Türkçe blok. */
function formatAudioBlock(avg: AudioAverages, sampleSize: number): string {
  return `OBJEKTİF SES ÖLÇÜMLERİ (Spotify audio-features ortalaması, ${sampleSize} parça):
- Tempo: ${avg.tempo} BPM ${avg.tempo < 90 ? "(yavaş)" : avg.tempo > 130 ? "(hızlı)" : "(orta)"}
- Enerji: ${avg.energy} / 1.0 ${avg.energy < 0.4 ? "(düşük)" : avg.energy > 0.7 ? "(yüksek)" : "(orta)"}
- Valence (mutluluk): ${avg.valence} / 1.0 ${avg.valence < 0.4 ? "(melankolik)" : avg.valence > 0.7 ? "(neşeli)" : "(nötr)"}
- Dans Edilebilirlik: ${avg.danceability} / 1.0
- Akustik Oran: ${avg.acousticness} / 1.0 ${avg.acousticness > 0.6 ? "(çoğunlukla akustik)" : "(çoğunlukla elektronik)"}
- Konuşma Oranı: ${avg.speechiness} / 1.0 ${avg.speechiness > 0.5 ? "(rap/spoken-word ağırlıklı)" : ""}
- Enstrümantal Oran: ${avg.instrumentalness} / 1.0 ${avg.instrumentalness > 0.5 ? "(çoğunlukla vokalsiz)" : ""}
- Tonal Mod: ${(avg.modeMajorRatio * 100).toFixed(0)}% major / ${(100 - avg.modeMajorRatio * 100).toFixed(0)}% minor

YORUM TALİMATI: Bu objektif ölçüleri kullanarak vibe analizini somutlaştır. Ölçüler ile metinsel izlenimini çelişirse, ölçülere güven (örn: yüksek valence → karanlık vibe deme).`;
}

interface TagBasedVibe {
  topTags: Array<{ name: string; count: number }>;
  sampleSize: number;
}

async function computeTagBasedVibe(tracks: Track[]): Promise<TagBasedVibe | null> {
  if (!process.env.LASTFM_API_KEY) return null;
  // Sample top 5 tracks (avoid hammering Last.fm)
  const sample = tracks.slice(0, 5);
  const tagCounts = new Map<string, number>();

  for (const t of sample) {
    if (!t.artist) continue;
    // Birinci sanatçıyı al (artist string virgülle ayrılmış olabilir)
    const primaryArtist = t.artist.split(",")[0]?.trim();
    if (!primaryArtist) continue;
    const tags = await getArtistTopTags(primaryArtist, 5);
    for (const tag of tags) {
      const key = tag.name.toLowerCase();
      tagCounts.set(key, (tagCounts.get(key) || 0) + tag.count);
    }
  }

  if (tagCounts.size === 0) return null;

  const topTags = Array.from(tagCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([name, count]) => ({ name, count }));

  return { topTags, sampleSize: sample.length };
}

function formatTagBasedVibeBlock(vibe: TagBasedVibe): string {
  const tagsList = vibe.topTags.map((t) => `${t.name} (${t.count})`).join(", ");
  return `LAST.FM TAG SİNYALİ (Spotify audio-features alınamadı; ${vibe.sampleSize} sanatçının top tag'leri):
- Dominant tag'ler: ${tagsList}

YORUM TALİMATI: Bu tag'leri vibe'ı somutlaştırmak için kullan. "chill" → sakin, "upbeat" → enerjik, "melancholic" → hüzünlü gibi map'le.`;
}

export async function GET(req: NextRequest) {
  // Spotify token'ı tek başına yetmez: rota Gemini kotası harcıyor.
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "login_required" }, { status: 401 });

  const accessToken = await getSpotifyAccessToken(req);
  if (!accessToken) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const rawWindow = req.nextUrl.searchParams.get("window");
  const requested: VibeWindow =
    rawWindow === "day" || rawWindow === "week" || rawWindow === "all" ? rawWindow : "month";

  const now = Date.now();
  // Talep edilen pencereden başlayıp boşsa kademeli olarak daha geniş pencerelere düş.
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
  const top = tracks.slice(0, 15);

  // ─── FAZ 1.4: Audio-features ortalamaları paralel çek ────────────────
  const trackIds = top.map((t) => t.id).filter((id) => typeof id === "string" && id.length > 0);
  let audioAverages: AudioAverages | null = null;
  if (trackIds.length > 0) {
    try {
      const featuresMap = await getSpotifyAudioFeatures(accessToken, trackIds);
      const featuresList = Object.values(featuresMap);
      audioAverages = computeAverages(featuresList);
    } catch {
      // Audio features alınamazsa devam et — Gemini metinle çalışır
    }
  }

  // FAZ 2 fallback — Spotify audio-features yok, Last.fm tag'leri dene
  let tagVibe: TagBasedVibe | null = null;
  let audioBlock = "";
  if (audioAverages) {
    audioBlock = "\n\n" + formatAudioBlock(audioAverages, trackIds.length);
  } else {
    tagVibe = await computeTagBasedVibe(top);
    if (tagVibe) {
      audioBlock = "\n\n" + formatTagBasedVibeBlock(tagVibe);
    }
  }

  const apiKey = process.env.GEMINI_API_KEY!;

  const prompt = `Bir müzik küratörüsün. Kullanıcının ${WINDOW_LABEL[window]} dinlediği şarkılara bak ve kısa bir vibe analizi yap.

ŞARKILAR:
${top.map((t, i) => `${i + 1}. "${t.title}" — ${t.artist} (${t.album})`).join("\n")}${audioBlock}

Aşağıdaki JSON formatında yanıt ver, başka hiçbir şey yazma:
{
  "summary": "Türkçe, 1-2 cümle kişisel vibe özeti. Müzikal atmosferi ve duygusal tonu yansıt. Audio ölçümlerine de gönderme yap (örn: '110 BPM yumuşak akustik dokular').",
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
    const cfg = aiConfig("vibe-summary");
    const text = await callGemini(apiKey, prompt, {
      model: cfg.model,
      temperature: cfg.temperature,
      maxOutputTokens: cfg.maxOutputTokens,
      jsonMode: cfg.jsonMode,
      maxRetries: cfg.maxRetries,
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
    audioFeatures: audioAverages, // FAZ 1.4: frontend de gösterebilsin
    tagBasedVibe: tagVibe,
  });
}
