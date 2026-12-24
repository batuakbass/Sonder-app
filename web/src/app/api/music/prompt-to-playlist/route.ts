import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";

export const maxDuration = 55;
interface TrackResult {
  id: string;
  title: string;
  artist: string;
  album?: string;
  albumArtUrl?: string;
  previewUrl?: string;
  externalUrl?: string;
  spotifyId?: string;
  spotifyUrl?: string;
  source: "deezer" | "spotify";
  duration?: number;
}

async function searchSpotify(query: string, token: string): Promise<TrackResult[]> {
  try {
    const res = await fetch(
      `https://api.spotify.com/v1/search?q=${encodeURIComponent(query)}&type=track&limit=3`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.tracks?.items || []).map((item: {
      id: string;
      name: string;
      artists: { name: string }[];
      album: { name: string; images: { url: string }[] };
      preview_url: string | null;
      external_urls: { spotify: string };
      duration_ms: number;
    }) => ({
      id: `spotify-${item.id}`,
      title: item.name,
      artist: item.artists.map((a) => a.name).join(", "),
      album: item.album.name,
      albumArtUrl: item.album.images?.[0]?.url,
      previewUrl: item.preview_url ?? undefined,
      externalUrl: item.external_urls.spotify,
      spotifyId: item.id,
      spotifyUrl: item.external_urls.spotify,
      source: "spotify" as const,
      duration: Math.round(item.duration_ms / 1000),
    }));
  } catch {
    return [];
  }
}

async function searchDeezer(query: string): Promise<TrackResult[]> {
  try {
    const res = await fetch(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=4&output=json`
    );
    if (!res.ok) return [];
    const data = await res.json();
    return (data.data || []).map((item: {
      id: number;
      title: string;
      artist: { name: string };
      album: { title: string; cover_medium: string };
      preview: string;
      link: string;
      duration: number;
    }) => ({
      id: `deezer-${item.id}`,
      title: item.title,
      artist: item.artist.name,
      album: item.album.title,
      albumArtUrl: item.album.cover_medium,
      previewUrl: item.preview,
      externalUrl: item.link,
      source: "deezer" as const,
      duration: item.duration,
    }));
  } catch {
    return [];
  }
}

export async function POST(req: NextRequest) {
  const user = await requireAuth(req);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  const { prompt } = await req.json();

  if (!prompt || typeof prompt !== "string" || prompt.trim().length < 5) {
    return NextResponse.json({ error: "Geçersiz prompt." }, { status: 400 });
  }

  const apiKey = process.env.GEMINI_API_KEY!;

  // Step 1: Prompt → Artist/Track önerileri
  const geminiPrompt = `Sen bir müzik küratörüsün. Kullanıcı isteğine göre GERÇEK şarkılar öner.

KULLANICI İSTEĞİ: "${prompt.trim()}"

KURALLAR:
- Sadece GERÇEK, var olan şarkılar öner.
- Farklı dönem ve türlerden seç.
- searchQuery alanını "sanatçı adı şarkı adı" formatında yaz.

YANIT FORMATI (sadece JSON, başka hiçbir şey yazma):
{"playlistTitle":"Türkçe başlık","playlistDescription":"1 cümle","tracks":[{"artist":"Sanatçı","title":"Şarkı","searchQuery":"arama sorgusu"},{"artist":"Sanatçı2","title":"Şarkı2","searchQuery":"arama sorgusu2"}]}

15 şarkı öner. JSON dışında hiçbir şey yazma.`;

  let playlistTitle = "Senin İçin";
  let playlistDescription = prompt.trim();
  let geminiTracks: { artist: string; title: string; searchQuery: string }[] = [];

  try {
    const rawText = await callGemini(apiKey, geminiPrompt, { model: "flash-lite", temperature: 0.7, maxOutputTokens: 2048 });
    const parsed = parseGeminiJSON<{
      playlistTitle?: string;
      title?: string;
      playlistDescription?: string;
      description?: string;
      tracks?: typeof geminiTracks;
      songs?: typeof geminiTracks;
    }>(rawText);

    if (parsed) {
      playlistTitle = parsed.playlistTitle || parsed.title || playlistTitle;
      playlistDescription = parsed.playlistDescription || parsed.description || playlistDescription;
      geminiTracks = parsed.tracks || parsed.songs || [];
    }
  } catch {
    return NextResponse.json({ error: "AI yanıt üretemedi. Lütfen tekrar dene." }, { status: 502 });
  }

  if (geminiTracks.length === 0) {
    return NextResponse.json({ error: "AI şarkı listesi oluşturamadı. Farklı bir şey yaz ve tekrar dene." }, { status: 502 });
  }

  // Step 2: Her şarkıyı ara — Spotify bağlıysa Spotify, değilse Deezer
  const spotifyToken = req.cookies.get("spotify_access_token")?.value;
  const searchPromises = geminiTracks.slice(0, 20).map((t) => {
    const q = t.searchQuery || `${t.artist} ${t.title}`;
    return spotifyToken ? searchSpotify(q, spotifyToken) : searchDeezer(q);
  });
  const searchResults = await Promise.all(searchPromises);

  // Her Gemini önerisinden ilk Deezer sonucunu al
  const tracks: TrackResult[] = [];
  const seen = new Set<string>();

  searchResults.forEach((results) => {
    if (results.length > 0) {
      const track = results[0];
      const key = `${track.artist.toLowerCase()}-${track.title.toLowerCase()}`;
      if (!seen.has(key)) {
        seen.add(key);
        tracks.push(track);
      }
    }
  });

  return NextResponse.json({
    playlistTitle,
    playlistDescription,
    prompt: prompt.trim(),
    tracks,
  });
}
