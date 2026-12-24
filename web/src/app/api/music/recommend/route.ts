import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { getSpotifyAccessToken } from "@/lib/spotify-auth";
import { checkAndIncrementQuota } from "@/lib/quota/perUser";
import {
  getSpotifyRecommendations,
  searchSpotifyArtist,
} from "@/lib/external/spotify";
import { getSimilarArtists } from "@/lib/external/lastfm";
import { getRelatedMbArtists, searchMbArtist } from "@/lib/external/musicbrainz";
// FAZ Wave 6-B: ListenBrainz benzer sanatçı kaynağı
import { getListenBrainzSimilarArtists } from "@/lib/external/listenbrainz";
import { logRecommendationEventsBatch } from "@/lib/telemetry/recommendation";
import { assignVariant } from "@/lib/experiments";

// Vercel Hobby plan: default 10s timeout → 55s'ye çıkar (max 60s)
export const maxDuration = 55;

/** Mood → Spotify audio target mapping (FAZ 1.3). */
function moodToSpotifyTargets(mood?: string): {
  valence?: number;
  energy?: number;
  tempo?: number;
  danceability?: number;
  acousticness?: number;
} | undefined {
  if (!mood) return undefined;
  switch (mood) {
    case "sakin":
      return { valence: 0.5, energy: 0.3, tempo: 80, acousticness: 0.7 };
    case "enerjik":
      return { valence: 0.7, energy: 0.85, tempo: 130, danceability: 0.75 };
    case "huzunlu":
      return { valence: 0.25, energy: 0.4, tempo: 85, acousticness: 0.6 };
    case "odak":
      return { valence: 0.5, energy: 0.45, tempo: 100, acousticness: 0.5 };
    case "mutlu":
      return { valence: 0.85, energy: 0.7, tempo: 115, danceability: 0.7 };
    default:
      return undefined;
  }
}

type RecommendContext = "discover" | "spotify-panel";

interface RecommendRequestBody {
  tasteProfile: {
    favoriteGenres: string[];
    dislikedGenres: string[];
    favoriteArtists: Array<{ name: string }>;
    favoriteMoods: string[];
  };
  listenHistory?: Array<{
    trackId: string;
    trackTitle?: string;
    trackArtist?: string;
    reaction: string;
  }>;
  mood?: string;
  excludeTrackIds?: string[];
  currentVibe?: {
    summary: string;
    mood: string;
    topTracks: Array<{ title: string; artist: string }>;
  };
  // Faz 2 — yeni alanlar
  context?: RecommendContext;
  vibeWindow?: "day" | "week" | "month" | "all";
  nowPlaying?: { title: string; artist: string };
  recentTracks?: Array<{ title: string; artist: string; album?: string }>;
}

// Mood -> tonal anchor: Gemini'ye somut ses karakteri rehberi
const MOOD_ANCHORS: Record<string, string> = {
  sakin: "yumuşak vokaller, akustik enstrümanlar, 60-90 BPM, hafif lo-fi/ambient/folk dokular",
  enerjik: "yüksek tempo (120+ BPM), elektronik veya rock dinamiği, güçlü drop'lar, dans edilebilir ritim",
  huzunlu: "minör tonal, melankolik vokal, yavaş tempo, indie/sadcore/post-rock dokular",
  odak: "vokalsiz veya minimal vokal, tekrarlayan motifler, instrumental/lo-fi/ambient/post-classical",
  mutlu: "majör tonal, parlak prodüksiyon, pozitif lirik, indie pop/funk/disco/afrobeats",
};

const VIBE_WINDOW_LABEL: Record<string, string> = {
  day: "son 24 saatte",
  week: "son 7 günde",
  month: "son 4 haftada",
  all: "tüm zamanlarda",
};

interface GeminiRecommendation {
  artists: string[];
  genres: string[];
  reason: string;
}

interface DeezerArtistSearchResult {
  id: number;
  name: string;
}

interface DeezerTrack {
  id: number;
  title: string;
  preview: string;
  link: string;
  duration: number;
  artist: { id: number; name: string };
  album: { title: string; cover_medium: string };
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });

  // FAZ 2.12: Per-user kota check
  const quota = await checkAndIncrementQuota(user.id);
  if (!quota.allowed) return NextResponse.json({ error: quota.reason }, { status: 429 });

  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return NextResponse.json(
      { error: "Sunucu yapılandırma hatası: Gemini API anahtarı eksik." },
      { status: 500 }
    );
  }

  let body: RecommendRequestBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Geçersiz istek formatı." },
      { status: 400 }
    );
  }

  const {
    tasteProfile,
    mood,
    excludeTrackIds = [],
    currentVibe,
    listenHistory = [],
    context = "discover",
    vibeWindow,
    nowPlaying,
    recentTracks = [],
  } = body;

  // Spotify-panel context'inde vibe veya recentTracks yeterli; discover'da tasteProfile gerekli
  const hasTasteSignal =
    tasteProfile.favoriteGenres.length > 0 || tasteProfile.favoriteArtists.length > 0;
  const hasVibeSignal = !!currentVibe || recentTracks.length > 0 || !!nowPlaying;
  if (!hasTasteSignal && !hasVibeSignal) {
    return NextResponse.json(
      { error: "Öneri üretmek için en az 1 müzik türü seçmen veya Spotify bağlantısı kurman gerekiyor." },
      { status: 422 }
    );
  }

  // ─── Adım 1: Gemini'ye profil gönder, sanatçı + tür öner ───
  let geminiResult: GeminiRecommendation;

  try {
    // Listen history özet: liked artist'leri ve disliked artist'leri ayır
    const likedArtists = new Set<string>();
    const dislikedArtists = new Set<string>();
    for (const ev of listenHistory.slice(0, 30)) {
      if (!ev.trackArtist) continue;
      if (ev.reaction === "loved" || ev.reaction === "saved") likedArtists.add(ev.trackArtist);
      else if (ev.reaction === "disliked" || ev.reaction === "skipped") dislikedArtists.add(ev.trackArtist);
    }
    const historyBlock =
      likedArtists.size + dislikedArtists.size > 0
        ? `\nDİNLEME GEÇMİŞİ:
- Yakın zamanda beğendikleri: ${Array.from(likedArtists).slice(0, 10).join(", ") || "—"}
- Atladıkları/beğenmedikleri: ${Array.from(dislikedArtists).slice(0, 10).join(", ") || "—"}`
        : "";

    // Mood anchor — somut ses karakteri
    const moodBlock = mood
      ? `\nKESİN KISIT — RUH HALİ: "${mood}"
${MOOD_ANCHORS[mood] ? `Beklenen ses karakteri: ${MOOD_ANCHORS[mood]}` : ""}
Önerdiğin sanatçıların TAMAMI bu ruh haline uymalı; sevdiği türlerle çakışırsa ruh halini önceliklendir.`
      : "";

    // Vibe blok (panel context'inde baskın; discover'da yardımcı)
    const vibeBlock = currentVibe
      ? `\n${context === "spotify-panel" ? "SPOTIFY VİBE ANALİZİ (BASKIN SİNYAL)" : "VİBE BAĞLAMI (YARDIMCI)"}:
Vibe Özeti: ${currentVibe.summary}
Vibe Ruh Hali: ${currentVibe.mood}${vibeWindow ? ` (${VIBE_WINDOW_LABEL[vibeWindow] || ""})` : ""}
Öne Çıkan Parçalar:\n${currentVibe.topTracks.map((t) => `  - ${t.artist} — ${t.title}`).join("\n")}`
      : "";

    // Spotify canlı veriler (sadece spotify-panel)
    const liveBlock =
      context === "spotify-panel" && (nowPlaying || recentTracks.length > 0)
        ? `\nSPOTIFY CANLI VERİ:
${nowPlaying ? `Şu an çalıyor: ${nowPlaying.artist} — ${nowPlaying.title}` : ""}
${recentTracks.length > 0 ? `Son dinledikleri:\n${recentTracks.slice(0, 8).map((t) => `  - ${t.artist} — ${t.title}`).join("\n")}` : ""}`
        : "";

    // Context'e göre ana talimat
    const headerByContext =
      context === "spotify-panel"
        ? `Müzik küratörüsün. Kullanıcının Spotify dinleme verisindeki canlı örüntülere göre 14 GERÇEK ve FARKLI sanatçı öner. Vibe ve son dinlediklerine stilistik olarak yakın ama her biri ayırt edici olmalı.`
        : `Müzik küratörüsün. Kullanıcının zevk profiline${mood ? " ve seçtiği ruh haline" : ""} göre 14 GERÇEK ve FARKLI sanatçı öner.`;

    const prompt = `${headerByContext}
${moodBlock}${vibeBlock}${liveBlock}${historyBlock}

PROFİL:
SEVDİĞİ TÜRLER: ${tasteProfile.favoriteGenres.join(", ") || "Belirtilmemiş"}
SEVMEDİĞİ TÜRLER: ${tasteProfile.dislikedGenres.join(", ") || "Yok"}
FAVORİ SANATÇILAR: ${tasteProfile.favoriteArtists.map((a) => a.name).join(", ") || "Belirtilmemiş"}

ZORUNLU ÇEŞİTLİLİK KURALLARI:
- 14 sanatçının HEPSİ farklı; aynı sanatçıyı listede iki kere yazma.
- ≥6'sı farklı alt-tür (örn: dream pop + post-punk + neo-soul + indie folk + math rock + ambient electronica karışımı).
- ≥3 farklı dönem dağılımı: en az 1 sanatçı (1960-1980), en az 1 (1980-2000), en az 1 (2000+).
- ≥3'ü mainstream radyo isimleri DIŞINDA olsun (long-tail için niş veya alternatif sahne).
- Favori sanatçı listesini AYNEN tekrarlama; onlara benzer ama farklı sanatçılar öner.
- Beğenmediği/atladığı sanatçıların stilinden uzak dur.
${mood ? "- Mood kısıtını HER sanatçı için kontrol et — listenin tamamı bu mood'a yakın olmalı." : ""}

İYİ ÖRNEK (kullanıcı: indie/alternative seven, mood: hüzünlü):
{"artists":["Phoebe Bridgers","Big Thief","Adrianne Lenker","Alex G","Mount Eerie","Nick Drake","Elliott Smith","Sufjan Stevens","Bon Iver","Aldous Harding","Weyes Blood","Cass McCombs","Cigarettes After Sex","Beach House"],"reason":"..."}
→ NEDEN İYİ: 14 farklı sanatçı, indie folk + slowcore + dream pop + chamber pop karışımı, 1970'lerden 2020'lere yayılmış, hepsi melankolik ortak duyguda, çoğu mainstream dışı.

KÖTÜ ÖRNEK:
{"artists":["Taylor Swift","Taylor Swift","Olivia Rodrigo","Sabrina Carpenter","Billie Eilish","Dua Lipa","Ariana Grande","Selena Gomez","Doja Cat","Harry Styles","Justin Bieber","The Weeknd","Bruno Mars","Ed Sheeran"],"reason":"..."}
→ NEDEN KÖTÜ: Tekrar var (Taylor Swift x2), hepsi mainstream pop, hepsi 2010+ dönem, alt-tür çeşitliliği yok.

Sadece JSON döndür (14 sanatçı zorunlu):
{"artists":["S1","S2","S3","S4","S5","S6","S7","S8","S9","S10","S11","S12","S13","S14"],"reason":"Önerilerin Türkçe ve yaratıcı 1-2 cümlelik bir özeti — neden bu sanatçıları seçtiğin."}`;

    const rawText = await callGemini(apiKey, prompt, { model: "flash-lite", temperature: 0.7, maxOutputTokens: 1400, maxRetries: 3 });
    const parsed = parseGeminiJSON<GeminiRecommendation>(rawText);

    if (!parsed || !Array.isArray(parsed.artists) || parsed.artists.length === 0) {
      throw new Error("Gemini geçerli yanıt döndürmedi.");
    }
    geminiResult = parsed;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[/api/music/recommend] Gemini hatası:", message);

    // Fallback YOK — kötü eşleşme göstermektense zarif hata döndür
    const userMsg = message.includes("RATE_LIMIT")
      ? `Yapay zeka şu an çok yoğun, ${message.split(":")[1] || 30} saniye sonra tekrar dene.`
      : message.includes("QUOTA")
      ? "Günlük yapay zeka kotası doldu. Yarın tekrar dene."
      : message.includes("503") || message.includes("NETWORK")
      ? "Yapay zeka sunucusu şu an meşgul. 10-15 saniye sonra tekrar dene."
      : "Yapay zeka yanıt veremedi. Birkaç saniye sonra tekrar dene.";

    return NextResponse.json({ error: userMsg }, { status: 503 });
  }

  // ─── FAZ 1.3 + 1.5 + 2.9: Sanatçı havuzunu Spotify recs + Last.fm + MusicBrainz ile genişlet ───
  const seedArtists = geminiResult.artists.slice(0, 14);
  const seedForExternal = seedArtists.slice(0, 5); // ilk 5 sanatçı seed olarak
  // MusicBrainz 1 req/sn rate-limit'i nedeniyle daha dar bir seed alt-kümesi:
  // 3 seed × 3 related = max 9 isim, ~6 ardışık MB çağrısı (1× search + 1× rels her seed için).
  const seedForMusicBrainz = seedArtists.slice(0, 3);

  // Last.fm: her seed için similar artists (ücretsiz, ek key gerekirse env'de)
  const lastfmSimilarPromise: Promise<string[]> = Promise.allSettled(
    seedForExternal.map((name) => getSimilarArtists(name, 5))
  ).then((results) =>
    results.flatMap((r) =>
      r.status === "fulfilled" ? r.value.map((a) => a.name) : []
    )
  );

  // MusicBrainz: her seed için collaborator/üye/etkilendiği sanatçılar (long-tail).
  // Throttle (1 req/sn) zaten acquireSlot içinde; biz ek olarak toplam çağrıyı 5sn'lik
  // bir Promise.race timeout'u ile sınırlıyoruz ki MB yavaşlığı endpoint latency'sini şişirmesin.
  const mbRelatedPromise: Promise<string[]> = Promise.race<string[]>([
    Promise.allSettled(
      seedForMusicBrainz.map((name) => getRelatedMbArtists(name, 3))
    ).then((results) =>
      results.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    ),
    new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 5000)),
  ]);

  // FAZ Wave 6-B — ListenBrainz: her seed için MBID lookup yapıp benzer sanatçıları çek.
  // MB'nin 1 req/sn limiti nedeniyle mbRelatedPromise ile aynı seed kümesini paylaşıyoruz;
  // ancak MBID lookup'ları searchMbArtist ile bağımsız paralel çalışır (acquireSlot korumalı).
  // Toplam ek latency < 1sn: LB'nin kendi timeout'u 8sn ama biz 5sn race ile sınırlıyoruz.
  const listenbrainzSimilarPromise: Promise<string[]> = Promise.race<string[]>([
    Promise.allSettled(
      seedForMusicBrainz.map(async (name) => {
        // Önce MBID bul, sonra LB'den benzer sanatçı çek
        const mbArtist = await searchMbArtist(name);
        if (!mbArtist?.id) return [];
        const lbArtists = await getListenBrainzSimilarArtists(mbArtist.id, 10);
        return lbArtists.map((a) => a.name);
      })
    ).then((results) =>
      results.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
    ),
    new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 5000)),
  ]);

  // Spotify recs: sadece spotify-panel context'inde + token mevcutsa
  const spotifyArtistsPromise: Promise<string[]> =
    context === "spotify-panel"
      ? (async () => {
          try {
            const accessToken = await getSpotifyAccessToken(request);
            if (!accessToken) return [];
            // Seed sanatçıları Spotify ID'sine çevir (paralel)
            const idResults = await Promise.allSettled(
              seedForExternal.map((name) => searchSpotifyArtist(accessToken, name))
            );
            const seedArtistIds = idResults
              .map((r) => (r.status === "fulfilled" && r.value ? r.value.id : null))
              .filter((id): id is string => !!id)
              .slice(0, 5); // Spotify max 5 seed

            if (seedArtistIds.length === 0) return [];

            const tracks = await getSpotifyRecommendations(
              accessToken,
              { artistIds: seedArtistIds },
              moodToSpotifyTargets(mood),
              30
            );
            // Track'lerden unique sanatçı adlarını çıkar
            const seen = new Set<string>();
            const names: string[] = [];
            for (const t of tracks) {
              for (const a of t.artists) {
                const key = a.name.toLowerCase();
                if (!seen.has(key)) {
                  seen.add(key);
                  names.push(a.name);
                }
              }
            }
            return names;
          } catch {
            return [];
          }
        })()
      : Promise.resolve([]);

  const [lastfmNames, spotifyNames, mbNames, lbNames] = await Promise.all([
    lastfmSimilarPromise,
    spotifyArtistsPromise,
    mbRelatedPromise,
    listenbrainzSimilarPromise,
  ]);

  // Birleştir + case-insensitive dedup; öncelik sırası:
  // Gemini (yüksek alaka) > Spotify (collaborative filter) > Last.fm (similar) > MusicBrainz (long-tail).
  const seenArtistName = new Set<string>();
  const extendedArtistList: string[] = [];
  const pushUnique = (name: string) => {
    const key = name.trim().toLowerCase();
    if (!key || seenArtistName.has(key)) return;
    seenArtistName.add(key);
    extendedArtistList.push(name);
  };
  seedArtists.forEach(pushUnique);
  spotifyNames.forEach(pushUnique);
  lastfmNames.forEach(pushUnique);
  // FAZ Wave 6-B: ListenBrainz benzer sanatçıları — Last.fm'den sonra, MB'den önce eklenir
  lbNames.forEach(pushUnique);
  mbNames.forEach(pushUnique);

  // Time-budget kontrolü: Deezer çağrısı başına ~0.8-1s. MB ek isimleri için 30'a çıkarıyoruz.
  const artistsToFetch = extendedArtistList.slice(0, 30);

  // ─── Adım 2: Genişletilmiş sanatçı havuzunu Deezer'da ara ───
  const allTracks: DeezerTrack[] = [];

  await Promise.allSettled(
    artistsToFetch.map(async (artistName) => {
      try {
        // Önce sanatçıyı bul
        const artistRes = await fetch(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=1`,
          { signal: AbortSignal.timeout(8000) }
        );
        const artistData = await artistRes.json();
        const artist: DeezerArtistSearchResult = artistData?.data?.[0];

        if (artist) {
          // Sanatçının top track'lerini çek (3 yeterli; per-artist quota=1)
          const tracksRes = await fetch(
            `https://api.deezer.com/artist/${artist.id}/top?limit=3`,
            { signal: AbortSignal.timeout(8000) }
          );
          const tracksData = await tracksRes.json();
          const tracks: DeezerTrack[] = tracksData?.data || [];

          // Preview URL'i olan parçaları ekle
          const withPreview = tracks.filter((t) => t.preview);
          if (withPreview.length > 0) {
            withPreview.forEach((track) => allTracks.push(track));
            return; // başarılı, fallback gerekmez
          }
        }

        // Sanatçı bulunamadı veya preview yok → direkt track arama ile fallback
        const searchRes = await fetch(
          `https://api.deezer.com/search?q=${encodeURIComponent(artistName)}&limit=3`,
          { signal: AbortSignal.timeout(8000) }
        );
        const searchData = await searchRes.json();
        (searchData?.data || [])
          .filter((t: DeezerTrack) => t.preview)
          .forEach((t: DeezerTrack) => allTracks.push(t));
      } catch {
        // Tek bir sanatçı hatası tüm isteği durdurmaz
      }
    })
  );

  // ─── Adım 3: Duplike + artist + album filtresi (FAZ 1.1 diversity quotas) ───
  const excludeSet = new Set(excludeTrackIds);
  const seenIds = new Set<number>();
  const seenArtistIds = new Map<number, number>(); // artistId -> kaç track alındı
  const seenAlbumTitles = new Set<string>();
  const MAX_PER_ARTIST = 1;

  const filteredTracks = allTracks
    .filter((track) => {
      if (seenIds.has(track.id)) return false;
      if (excludeSet.has(`dz-${track.id}`)) return false;

      const artistId = track.artist?.id;
      if (typeof artistId === "number") {
        const count = seenArtistIds.get(artistId) || 0;
        if (count >= MAX_PER_ARTIST) return false;
        seenArtistIds.set(artistId, count + 1);
      }

      const albumKey = (track.album?.title || "").toLowerCase().trim();
      if (albumKey) {
        if (seenAlbumTitles.has(albumKey)) return false;
        seenAlbumTitles.add(albumKey);
      }

      seenIds.add(track.id);
      return true;
    })
    .slice(0, 20); // Maksimum 20 öneri

  if (filteredTracks.length === 0) {
    return NextResponse.json(
      { error: "Bu profil için şu an öneri oluşturulamadı. Profilinizi genişletin." },
      { status: 404 }
    );
  }

  // FAZ 5.6 / 6.5 — telemetri: gösterilen her parça için "shown" event'i logla (fire-and-forget)
  const variant = assignVariant(user.id);
  void logRecommendationEventsBatch(
    filteredTracks.map((track, rank) => ({
      userId: user.id,
      scope: "music" as const,
      extId: `dz-${track.id}`,
      action: "shown" as const,
      source: "ai" as const,
      variant,
      metadata: { rank },
    }))
  );

  // ─── Adım 4: MusicTrack formatına dönüştür ve döndür ───
  const today = new Date().toISOString().split("T")[0];
  const cacheKey = `${context}-${vibeWindow || ""}-${mood || "genel"}-${today}`;

  const recommendation = {
    id: `rec-${Date.now()}`,
    tracks: filteredTracks.map((track) => ({
      id: `dz-${track.id}`,
      deezerId: track.id,
      title: track.title,
      artist: track.artist?.name || "Bilinmiyor",
      artistId: track.artist?.id,
      album: track.album?.title,
      albumArtUrl: track.album?.cover_medium,
      previewUrl: track.preview,
      externalUrl: track.link,
      duration: track.duration,
      source: "deezer" as const,
    })),
    reason: geminiResult.reason,
    mood: mood as string | undefined,
    cacheKey,
    generatedAt: new Date().toISOString(),
    isExpired: false,
  };

  return NextResponse.json({ recommendation });
}
