import { NextRequest, NextResponse } from "next/server";
import type { MusicDNA } from "@/store/useMusicStore";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
// FAZ Wave 6-B: Discogs tür/stil zenginleştirme
import { enrichWithDiscogsTags } from "@/lib/recommender/musicEnrich";
// Wave 12: Unified audio features (Spotify → AcousticBrainz fallback)
import { getUnifiedAudioFeatures } from "@/lib/external/audioFeaturesUnified";

export const maxDuration = 55;
// Spotify Audio Features → MusicDNA mapping (0 Gemini token)
function audioFeaturesToDNA(f: {
  energy: number; valence: number; danceability: number;
  acousticness: number; instrumentalness: number; speechiness: number;
  tempo: number; loudness: number;
}): MusicDNA {
  const tempo: MusicDNA["tempo"] =
    f.tempo < 65 ? "very-slow" : f.tempo < 90 ? "slow" : f.tempo < 120 ? "mid" : f.tempo < 150 ? "uptempo" : "fast";

  const texture: MusicDNA["texture"] =
    f.loudness < -20 ? "sparse" : f.loudness < -14 ? "minimal" : f.loudness < -8 ? "layered" : f.loudness < -4 ? "wall-of-sound" : "dense";

  const vocal: MusicDNA["vocal"] = f.instrumentalness > 0.6 ? "no-vocal" : "mixed-gender";

  const instruments: string[] = [];
  if (f.acousticness > 0.6) instruments.push("acoustic guitar");
  if (f.acousticness > 0.4 && instruments.length < 2) instruments.push("piano");
  if (f.acousticness < 0.3 && f.energy > 0.5) instruments.push("electric guitar");
  if (f.energy > 0.6) instruments.push("drums");
  if (f.acousticness < 0.2 && f.danceability > 0.5) instruments.push("synthesizer");
  if (instruments.length === 0) instruments.push("piano");

  const atmosphere: string[] = [];
  if (f.valence < 0.3 && f.energy < 0.4) atmosphere.push("melancholic");
  else if (f.valence > 0.7 && f.energy > 0.6) atmosphere.push("epic");
  if (f.acousticness > 0.6) atmosphere.push("intimate");
  else if (f.energy > 0.8) atmosphere.push("raw");
  if (f.instrumentalness > 0.5) atmosphere.push("ethereal");
  if (atmosphere.length === 0) atmosphere.push("peaceful");

  return {
    energy: Math.round(f.energy * 10),
    mood: Math.round(f.valence * 10),
    complexity: Math.round(((f.speechiness * 3) + (f.danceability * 4) + ((1 - f.instrumentalness) * 3)) * 10) / 10,
    atmosphere: atmosphere.slice(0, 3),
    instruments: instruments.slice(0, 4),
    vocal,
    tempo,
    texture,
    theme: f.valence < 0.4 ? ["melancholy", "longing"] : f.valence > 0.7 ? ["joy", "hope"] : ["journey", "focus"],
    production: f.acousticness > 0.6 ? "vintage" : f.energy > 0.7 ? "polished" : "raw",
    culturalRoot: f.acousticness > 0.6 ? "folk" : f.danceability > 0.7 ? "pop" : f.energy > 0.7 ? "rock-alternative" : "western-classical",
    confidence: 0.85,
  };
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  const apiKey = process.env.GEMINI_API_KEY;

  let body: { title: string; artist: string; album?: string; spotifyId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { title, artist, album, spotifyId } = body;
  if (!title || !artist) {
    return NextResponse.json({ error: "Şarkı adı ve sanatçı gerekli." }, { status: 400 });
  }

  // Wave 12: Unified audio features bypass — spotifyId varsa Gemini çağrısı yapma
  // Spotify → AcousticBrainz fallback chain
  if (spotifyId) {
    const accessToken = request.cookies.get("spotify_access_token")?.value;
    try {
      const unified = await getUnifiedAudioFeatures(spotifyId, {
        accessToken: accessToken ?? undefined,
        title,
        artist,
      });
      if (unified) {
        // Adapter: unified shape has valence/energy/tempo/danceability/acousticness
        // audioFeaturesToDNA also needs instrumentalness, speechiness, loudness
        // (not available from AB) — use safe defaults for those fields
        const f = {
          energy: unified.energy,
          valence: unified.valence,
          danceability: unified.danceability,
          acousticness: unified.acousticness,
          instrumentalness: 0,
          speechiness: 0,
          tempo: unified.tempo,
          loudness: -14,
        };
        const dna = audioFeaturesToDNA(f);
        // FAZ Wave 6-B: Discogs tür/stil etiketlerini paralel olarak çek
        const discogsQuery = album ? `${artist} ${album}` : artist;
        const discogsTags = await enrichWithDiscogsTags(discogsQuery);
        return NextResponse.json({
          dna,
          source: unified.source,
          discogsGenres: discogsTags.genres,
          discogsStyles: discogsTags.styles,
        });
      }
    } catch {
      // Audio Features başarısız → Gemini'ye düş
    }
  }

  if (!apiKey) {
    return NextResponse.json(
      { error: "DNA analizi için AI servisi yapılandırılmamış." },
      { status: 503 }
    );
  }

  const albumInfo = album ? ` (Albüm: ${album})` : "";

  const prompt = `Sen bir müzikolog ve müzik eleştirmenisin. Aşağıdaki şarkının müzikal DNA'sını analiz et.

ŞARKI: "${title}" — ${artist}${albumInfo}

SADECE JSON döndür (başka hiçbir şey ekleme):
{"energy":<0-10>,"mood":<0-10>,"complexity":<0-10>,"atmosphere":[<max 3 string>],"instruments":[<max 4 string>],"vocal":<"no-vocal"|"deep-male"|"mid-male"|"female-whisper"|"female-mid"|"choir"|"mixed-gender">,"tempo":<"very-slow"|"slow"|"mid"|"uptempo"|"fast">,"texture":<"sparse"|"minimal"|"layered"|"wall-of-sound"|"dense">,"theme":[<max 2 string>],"production":<"lo-fi"|"vintage"|"raw"|"polished"|"cinematic">,"culturalRoot":<"jazz-tradition"|"western-classical"|"folk"|"electronic"|"soul-rnb"|"rock-alternative"|"hip-hop"|"pop">,"confidence":<0-1>}

atmosphere seçenekleri: ethereal, cinematic, intimate, raw, epic, nostalgic, dark, dreamy, peaceful, mysterious
instruments seçenekleri: piano, cello, electric guitar, drums, synthesizer, trumpet, violin, acoustic guitar, bass
theme seçenekleri: longing, focus, nostalgia, hope, loss, love, peace, journey, joy, melancholy`;

  try {
    const rawText = await callGemini(apiKey, prompt, {
      model: "flash",
      temperature: 0.3,
      maxOutputTokens: 1024,
      thinkingBudget: 1024,
    });

    const dna = parseGeminiJSON<MusicDNA>(rawText);
    if (!dna) throw new Error("JSON parse başarısız");

    // Güvenli aralıklar
    dna.energy = Math.max(0, Math.min(10, dna.energy ?? 5));
    dna.mood = Math.max(0, Math.min(10, dna.mood ?? 5));
    dna.complexity = Math.max(0, Math.min(10, dna.complexity ?? 5));
    dna.confidence = Math.max(0, Math.min(1, dna.confidence ?? 0.7));
    dna.atmosphere = Array.isArray(dna.atmosphere) ? dna.atmosphere.slice(0, 3) : [];
    dna.instruments = Array.isArray(dna.instruments) ? dna.instruments.slice(0, 4) : [];
    dna.theme = Array.isArray(dna.theme) ? dna.theme.slice(0, 2) : [];

    // FAZ Wave 6-B: Discogs tür/stil zenginleştirmesi — Gemini ile paralel yürütülemez
    // (Gemini tamamlanana kadar artist/album bilgisi kesinleşmiyor); Gemini sonrası eklenir.
    const discogsQuery = album ? `${artist} ${album}` : artist;
    const discogsTags = await enrichWithDiscogsTags(discogsQuery);

    return NextResponse.json({
      dna,
      discogsGenres: discogsTags.genres,
      discogsStyles: discogsTags.styles,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/music/analyze-dna] Hata:", message);

    if (message === "QUOTA_EXHAUSTED") {
      return NextResponse.json(
        { error: "Günlük AI kotası doldu. Yarın sıfırlanacak (UTC gece yarısı)." },
        { status: 429 }
      );
    }

    // Fallback YOK — sahte DNA üretmektense hata döndür
    const userMsg = message.includes("RATE_LIMIT")
      ? "Yapay zeka şu an yoğun. Lütfen biraz bekleyip tekrar dene."
      : "DNA analizi şu an yapılamıyor. Birkaç saniye sonra tekrar dene.";

    return NextResponse.json({ error: userMsg }, { status: 503 });
  }
}
