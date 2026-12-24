import { NextRequest, NextResponse } from "next/server";
import type { MusicDNA } from "@/store/useMusicStore";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";

interface MatchDNABody {
  dna: MusicDNA;
  excludeTrackIds?: string[];
  collectionName: string;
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

// ── Stok/background müzik filtrelemesi ──
const STOCK_KEYWORDS = [
  "playlist", "background", "coffeeshop", "coffee shop", "chill out",
  "ambient music", "study music", "relaxing music", "sleeping music",
  "meditation", "spa music", "nature sounds", "white noise",
  "brunch", "lounge music", "instrumental hits", "karaoke",
];

function isStockMusic(track: DeezerTrack): boolean {
  const hay = `${track.title} ${track.artist.name} ${track.album?.title || ""}`.toLowerCase();
  return STOCK_KEYWORDS.some((kw) => hay.includes(kw));
}

// ── DNA profiline göre sanatçı havuzu ──
// Temel boyutlar: [culturalRoot] × [energy düşük/orta/yüksek] × [mood düşük/orta/yüksek]
function getArtistPool(dna: MusicDNA): string[] {
  const lowE = dna.energy < 4;
  const highE = dna.energy > 6;
  const lowM = dna.mood < 4;
  const highM = dna.mood > 6;
  const hasVocal = dna.vocal !== "no-vocal";

  const root = dna.culturalRoot;

  // ── Jazz ──
  if (root === "jazz-tradition") {
    if (lowE && lowM) return ["Chet Baker", "Bill Evans", "Miles Davis", "Keith Jarrett", "Brad Mehldau"];
    if (lowE && highM) return ["Norah Jones", "Diana Krall", "Chet Baker", "John Coltrane", "Herbie Hancock"];
    if (highE) return ["John Coltrane", "Charles Mingus", "Thelonious Monk", "Art Blakey", "Wynton Marsalis"];
    return ["Miles Davis", "Bill Evans", "Chet Baker", "Norah Jones", "Brad Mehldau"];
  }

  // ── Western Classical / Neoclassical ──
  if (root === "western-classical") {
    if (lowE) return ["Nils Frahm", "Max Richter", "Ludovico Einaudi", "Ólafur Arnalds", "Johann Johannsson"];
    if (highE) return ["Max Richter", "Hans Zimmer", "Ennio Morricone", "Philip Glass", "Arvo Pärt"];
    return ["Nils Frahm", "Ludovico Einaudi", "Max Richter", "Ólafur Arnalds", "Yann Tiersen"];
  }

  // ── Electronic / Ambient ──
  if (root === "electronic") {
    if (lowE && lowM) return ["Bonobo", "Tycho", "Ulrich Schnauss", "Portico Quartet", "Ólafur Arnalds"];
    if (lowE) return ["Bonobo", "Tycho", "Four Tet", "Jon Hopkins", "Nils Frahm"];
    if (highE && lowM) return ["Moderat", "Trentemøller", "Portishead", "Massive Attack", "Aphex Twin"];
    if (highE) return ["Daft Punk", "Disclosure", "Röyksopp", "Four Tet", "Caribou"];
    return ["Bonobo", "Tycho", "Jon Hopkins", "Four Tet", "Floating Points"];
  }

  // ── Folk / Singer-Songwriter ──
  if (root === "folk") {
    if (lowE && lowM && hasVocal) return ["Nick Drake", "Elliott Smith", "Mazzy Star", "Sufjan Stevens", "Iron & Wine"];
    if (lowE && hasVocal) return ["Bon Iver", "Iron & Wine", "Fleet Foxes", "Jose Gonzalez", "Ben Howard"];
    if (lowE && !hasVocal) return ["Nils Frahm", "Max Richter", "Ólafur Arnalds", "Dustin O'Halloran", "Yann Tiersen"];
    if (highE && hasVocal) return ["Fleet Foxes", "The Decemberists", "Mumford & Sons", "Edward Sharpe", "Of Monsters and Men"];
    return ["Bon Iver", "Iron & Wine", "Fleet Foxes", "Jose Gonzalez", "Nick Drake"];
  }

  // ── Soul / R&B ──
  if (root === "soul-rnb") {
    if (lowE && lowM) return ["Frank Ocean", "James Blake", "Sampha", "Sade", "D'Angelo"];
    if (lowE) return ["Sade", "Frank Ocean", "Leon Bridges", "Erykah Badu", "Corinne Bailey Rae"];
    if (highE) return ["D'Angelo", "Kendrick Lamar", "Anderson .Paak", "Bruno Mars", "Alicia Keys"];
    return ["Frank Ocean", "Sade", "D'Angelo", "Leon Bridges", "Erykah Badu"];
  }

  // ── Rock / Alternative ──
  if (root === "rock-alternative") {
    if (lowE && lowM && hasVocal) return ["The National", "Daughter", "Bon Iver", "Nick Drake", "Elliott Smith"];
    if (lowE && lowM && !hasVocal) return ["Sigur Rós", "Mogwai", "Explosions in the Sky", "Godspeed You Black Emperor", "Post-Rock"];
    if (lowE && highM) return ["Bon Iver", "Fleet Foxes", "Sufjan Stevens", "Feist", "Laura Marling"];
    if (highE && lowM) return ["Radiohead", "Portishead", "Massive Attack", "Interpol", "Editors"];
    if (highE && highM) return ["Arctic Monkeys", "Tame Impala", "Vampire Weekend", "Foster the People", "MGMT"];
    if (hasVocal) return ["Radiohead", "The National", "Daughter", "Bon Iver", "Feist"];
    return ["Sigur Rós", "Mogwai", "Explosions in the Sky", "Radiohead", "Portishead"];
  }

  // ── Hip-Hop ──
  if (root === "hip-hop") {
    if (lowE && lowM) return ["J. Cole", "Kendrick Lamar", "Isaiah Rashad", "Earl Sweatshirt", "JPEGMAFIA"];
    if (lowE) return ["J. Cole", "Chance the Rapper", "Mac Miller", "Frank Ocean", "Tyler the Creator"];
    if (highE) return ["Kendrick Lamar", "Run the Jewels", "Travis Scott", "21 Savage", "Metro Boomin"];
    return ["Kendrick Lamar", "J. Cole", "Mac Miller", "Tyler the Creator", "Frank Ocean"];
  }

  // ── Pop ──
  if (root === "pop") {
    if (lowE && lowM) return ["Lana Del Rey", "Billie Eilish", "Lorde", "Phoebe Bridgers", "Adrianne Lenker"];
    if (lowE) return ["Adele", "James Blake", "Feist", "Norah Jones", "Daughter"];
    if (highE) return ["Taylor Swift", "Dua Lipa", "Harry Styles", "Doja Cat", "The Weeknd"];
    return ["Lana Del Rey", "Billie Eilish", "Adele", "The Weeknd", "Lorde"];
  }

  // ── Genel fallback ──
  if (lowE && lowM) return ["Nick Drake", "Elliott Smith", "Bon Iver", "The National", "Daughter"];
  if (lowE) return ["Bon Iver", "Iron & Wine", "Jose Gonzalez", "Fleet Foxes", "Nick Drake"];
  if (highE) return ["Radiohead", "Tame Impala", "Arctic Monkeys", "Portishead", "Daft Punk"];
  return ["Bon Iver", "Radiohead", "Nils Frahm", "Bonobo", "The National"];
}

// Deezer'dan artist → top tracks
async function getArtistTracks(artistName: string, limit = 5): Promise<DeezerTrack[]> {
  try {
    const artistRes = await fetch(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}&limit=1`,
      { signal: AbortSignal.timeout(8000) }
    );
    const artistData = await artistRes.json();
    const artist = artistData?.data?.[0];
    if (!artist) return [];

    const tracksRes = await fetch(
      `https://api.deezer.com/artist/${artist.id}/top?limit=${limit}`,
      { signal: AbortSignal.timeout(8000) }
    );
    const tracksData = await tracksRes.json();
    return (tracksData?.data || []).filter((t: DeezerTrack) => t.preview);
  } catch {
    return [];
  }
}

function dedup(tracks: DeezerTrack[], maxPerArtist = 2): DeezerTrack[] {
  const seenIds = new Set<number>();
  const artistCount: Record<number, number> = {};
  return tracks.filter((t) => {
    if (seenIds.has(t.id)) return false;
    seenIds.add(t.id);
    const count = artistCount[t.artist.id] || 0;
    if (count >= maxPerArtist) return false;
    artistCount[t.artist.id] = count + 1;
    return true;
  });
}

function toTrackOutput(t: DeezerTrack) {
  return {
    id: `dz-${t.id}`,
    deezerId: t.id,
    title: t.title,
    artist: t.artist?.name || "Bilinmiyor",
    artistId: t.artist?.id,
    album: t.album?.title,
    albumArtUrl: t.album?.cover_medium,
    previewUrl: t.preview,
    externalUrl: t.link,
    duration: t.duration,
    source: "deezer" as const,
  };
}

export async function POST(request: NextRequest) {
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: "Sunucu yapılandırma hatası." }, { status: 500 });
  }

  let body: MatchDNABody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Geçersiz istek." }, { status: 400 });
  }

  const { dna, excludeTrackIds = [], collectionName } = body;
  const excludeSet = new Set(excludeTrackIds);

  // ── Adım 1: Gemini'den sanatçı önerileri ──
  let suggestedArtists: string[] = [];
  let matchReason = "";

  try {
    const vocalCtx = dna.vocal === "no-vocal"
      ? "VOKAL YOK — sadece enstrümantal parçalar öner."
      : `VOKAL TİPİ: ${dna.vocal} — mutlaka vokal olan şarkılar öner.`;

    const prompt = `Müzik küratörüsün. DNA profiline göre 10 GERÇEK sanatçı öner. Stok müzik, background music, playlist müziği ÖNERMEYECEKSİN.

KOLEKSİYON: "${collectionName}"
DNA: enerji=${dna.energy}/10, ruh_hali=${dna.mood}/10, tempo=${dna.tempo}
ATMOSFER: [${dna.atmosphere.join(",")}]
ENSTRÜMAN: [${dna.instruments.join(",")}]
${vocalCtx}
ÜRETİM: ${dna.production}

Sadece JSON döndür:
{"artists":["Ad1","Ad2","Ad3","Ad4","Ad5","Ad6","Ad7","Ad8","Ad9","Ad10"],"reason":"Türkçe 1 cümle"}`;

    const rawText = await callGemini(apiKey, prompt, {
      model: "flash",
      temperature: 0.6,
      maxOutputTokens: 2048,
      thinkingBudget: 1024,
    });

    const parsed = parseGeminiJSON<{ artists: string[]; reason: string }>(rawText);
    if (parsed?.artists?.length) {
      suggestedArtists = parsed.artists;
      matchReason = parsed.reason || "";
      console.log(`[match-dna] Gemini ✓: ${suggestedArtists.join(", ")}`);
    } else {
      console.warn(`[match-dna] Gemini geçersiz yanıt döndü. Fallback kullanılıyor. Ham yanıt:`, rawText);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    console.error("[match-dna] Gemini hatası, fallback kullanılıyor:", message);
  }

  // Gemini başarısız oldu veya sonuç boş geldi
  if (suggestedArtists.length === 0) {
    console.log("[match-dna] Fallback (getArtistPool) devreye girdi.");
    suggestedArtists = getArtistPool(dna);
    matchReason = "Koleksiyonun DNA profiline (enerji, ruh hali, köken) göre en uygun sanatçılar seçildi.";
  }

  // Hala boşsa hata ver (nadir durum)
  if (suggestedArtists.length === 0) {
    return NextResponse.json(
      { error: "Bu DNA profiline uygun sanatçı bulunamadı. Koleksiyona daha fazla şarkı ekleyip tekrar dene." },
      { status: 404 }
    );
  }

  // ── Adım 2: Sanatçıları Deezer'da ara ──
  const allTracks: DeezerTrack[] = [];

  await Promise.allSettled(
    suggestedArtists.slice(0, 10).map(async (name) => {
      const tracks = await getArtistTracks(name, 5);
      tracks.forEach((t) => allTracks.push(t));
    })
  );

  // Filtrele: stok müzik + exclude + dedup (maks 2 per artist)
  const filtered = dedup(
    allTracks
      .filter((t) => !excludeSet.has(`dz-${t.id}`))
      .filter((t) => !isStockMusic(t)),
    2
  ).slice(0, 20);

  if (filtered.length >= 3) {
    return NextResponse.json({
      tracks: filtered.map(toTrackOutput),
      reason: matchReason,
      suggestedArtists,
    });
  }

  // Artist araması yeterli sonuç getirmediyse — stok filtresiz tekrar dene
  const filteredNoStock = dedup(
    allTracks.filter((t) => !excludeSet.has(`dz-${t.id}`)),
    2
  ).slice(0, 20);

  if (filteredNoStock.length >= 3) {
    return NextResponse.json({
      tracks: filteredNoStock.map(toTrackOutput),
      reason: matchReason,
      suggestedArtists,
    });
  }

  return NextResponse.json(
    { error: "Bu DNA profili için şarkı bulunamadı. Koleksiyona daha fazla şarkı ekleyip tekrar dene." },
    { status: 404 }
  );
}
