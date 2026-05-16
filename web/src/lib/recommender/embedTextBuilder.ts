/**
 * FAZ 5.1 — Embedding metni üretici.
 *
 * Gemini text-embedding-004 için item'lara açıklayıcı metin üretir.
 * Genel format: "${title}. Genre: X, Y. Director/Artist: Z. Tags: A, B, C. Mood: D. Plot/Description: ..."
 *
 * Çıktı 2000 karakteri geçmesin (embedding 8000 cap'i altında, ama gereksiz uzunluk performansı bozar).
 */

const MAX_TEXT = 2000;

function trimMax(s: string): string {
  return s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) : s;
}

function joinComma(list?: string[] | null, limit = 8): string {
  if (!Array.isArray(list) || list.length === 0) return "";
  return list.slice(0, limit).filter(Boolean).join(", ");
}

function dnaTagsBlock(d?: {
  atmosphere?: string[];
  themes?: string[];
  cinematography?: string[];
}): string {
  if (!d) return "";
  const parts: string[] = [];
  const atm = joinComma(d.atmosphere);
  if (atm) parts.push(`Atmosphere: ${atm}`);
  const th = joinComma(d.themes);
  if (th) parts.push(`Themes: ${th}`);
  const cn = joinComma(d.cinematography);
  if (cn) parts.push(`Cinematography: ${cn}`);
  return parts.join(". ");
}

function dnaNumericBlock(d?: {
  pacing?: number;
  mood?: number;
  complexity?: number;
  visuality?: number;
}): string {
  if (!d) return "";
  const parts: string[] = [];
  if (typeof d.pacing === "number") parts.push(`pacing ${d.pacing.toFixed(1)}/10`);
  if (typeof d.mood === "number") parts.push(`mood ${d.mood.toFixed(1)}/10`);
  if (typeof d.complexity === "number") parts.push(`complexity ${d.complexity.toFixed(1)}/10`);
  if (typeof d.visuality === "number") parts.push(`visuality ${d.visuality.toFixed(1)}/10`);
  return parts.length ? `DNA: ${parts.join(", ")}` : "";
}

export interface MovieEmbedInput {
  title: string;
  year?: number;
  overview?: string;
  genres?: string[];
  director?: string;
  cast?: string[];
  dna?: {
    pacing?: number; mood?: number; complexity?: number; visuality?: number;
    atmosphere?: string[]; themes?: string[]; cinematography?: string[];
  };
}

export function buildMovieEmbedText(m: MovieEmbedInput): string {
  const parts: string[] = [];
  parts.push(`Movie: ${m.title}${m.year ? ` (${m.year})` : ""}.`);
  const g = joinComma(m.genres);
  if (g) parts.push(`Genre: ${g}.`);
  if (m.director) parts.push(`Director: ${m.director}.`);
  const cast = joinComma(m.cast, 4);
  if (cast) parts.push(`Cast: ${cast}.`);
  const tags = dnaTagsBlock(m.dna);
  if (tags) parts.push(tags + ".");
  const num = dnaNumericBlock(m.dna);
  if (num) parts.push(num + ".");
  if (m.overview) parts.push(`Plot: ${m.overview.slice(0, 600)}`);
  return trimMax(parts.join(" "));
}

export interface SeriesEmbedInput extends MovieEmbedInput {
  seasons?: number;
}

export function buildSeriesEmbedText(s: SeriesEmbedInput): string {
  const parts: string[] = [];
  parts.push(`Series: ${s.title}${s.year ? ` (${s.year})` : ""}${s.seasons ? `, ${s.seasons} seasons` : ""}.`);
  const g = joinComma(s.genres);
  if (g) parts.push(`Genre: ${g}.`);
  if (s.director) parts.push(`Creator: ${s.director}.`);
  const cast = joinComma(s.cast, 4);
  if (cast) parts.push(`Cast: ${cast}.`);
  const tags = dnaTagsBlock(s.dna);
  if (tags) parts.push(tags + ".");
  const num = dnaNumericBlock(s.dna);
  if (num) parts.push(num + ".");
  if (s.overview) parts.push(`Plot: ${s.overview.slice(0, 600)}`);
  return trimMax(parts.join(" "));
}

export interface MusicEmbedInput {
  title: string;
  artist: string;
  album?: string;
  genres?: string[];
  mood?: string;
  audioFeatures?: {
    valence?: number; energy?: number; tempo?: number;
    danceability?: number; acousticness?: number;
  };
  year?: number;
}

export function buildMusicEmbedText(t: MusicEmbedInput): string {
  const parts: string[] = [];
  parts.push(`Track: "${t.title}" by ${t.artist}${t.album ? ` (album: ${t.album})` : ""}${t.year ? ` (${t.year})` : ""}.`);
  const g = joinComma(t.genres);
  if (g) parts.push(`Genre: ${g}.`);
  if (t.mood) parts.push(`Mood: ${t.mood}.`);
  if (t.audioFeatures) {
    const af = t.audioFeatures;
    const desc: string[] = [];
    if (typeof af.valence === "number") desc.push(`valence ${af.valence.toFixed(2)}`);
    if (typeof af.energy === "number") desc.push(`energy ${af.energy.toFixed(2)}`);
    if (typeof af.tempo === "number") desc.push(`tempo ${Math.round(af.tempo)} bpm`);
    if (typeof af.danceability === "number") desc.push(`danceability ${af.danceability.toFixed(2)}`);
    if (typeof af.acousticness === "number") desc.push(`acousticness ${af.acousticness.toFixed(2)}`);
    if (desc.length) parts.push(`Audio: ${desc.join(", ")}.`);
  }
  return trimMax(parts.join(" "));
}

export interface BookEmbedInput {
  title: string;
  author?: string;
  year?: number;
  genres?: string[];
  subjects?: string[];
  description?: string;
  dna?: { mood?: number; complexity?: number; themes?: string[] };
}

export function buildBookEmbedText(b: BookEmbedInput): string {
  const parts: string[] = [];
  parts.push(`Book: "${b.title}"${b.author ? ` by ${b.author}` : ""}${b.year ? ` (${b.year})` : ""}.`);
  const g = joinComma(b.genres);
  if (g) parts.push(`Genre: ${g}.`);
  const s = joinComma(b.subjects);
  if (s) parts.push(`Subjects: ${s}.`);
  const themes = joinComma(b.dna?.themes);
  if (themes) parts.push(`Themes: ${themes}.`);
  if (typeof b.dna?.mood === "number") parts.push(`mood ${b.dna.mood.toFixed(1)}/10.`);
  if (typeof b.dna?.complexity === "number") parts.push(`complexity ${b.dna.complexity.toFixed(1)}/10.`);
  if (b.description) parts.push(`Description: ${b.description.slice(0, 600)}`);
  return trimMax(parts.join(" "));
}

export interface PersonEmbedInput {
  name: string;
  type: "director" | "artist" | "author" | "actor";
  signature?: {
    pacing?: number; mood?: number; complexity?: number; visuality?: number;
    dominantAtmosphere?: string[]; dominantThemes?: string[]; dominantCinematography?: string[];
  };
  works?: Array<{ title: string }>;
}

export function buildPersonEmbedText(p: PersonEmbedInput): string {
  const parts: string[] = [];
  parts.push(`${p.type[0].toUpperCase() + p.type.slice(1)}: ${p.name}.`);
  if (p.signature) {
    const s = p.signature;
    const num: string[] = [];
    if (typeof s.pacing === "number") num.push(`pacing ${s.pacing.toFixed(1)}`);
    if (typeof s.mood === "number") num.push(`mood ${s.mood.toFixed(1)}`);
    if (typeof s.complexity === "number") num.push(`complexity ${s.complexity.toFixed(1)}`);
    if (typeof s.visuality === "number") num.push(`visuality ${s.visuality.toFixed(1)}`);
    if (num.length) parts.push(`Signature: ${num.join(", ")}.`);
    const themes = joinComma(s.dominantThemes);
    if (themes) parts.push(`Recurring themes: ${themes}.`);
    const atm = joinComma(s.dominantAtmosphere);
    if (atm) parts.push(`Atmosphere: ${atm}.`);
    const cn = joinComma(s.dominantCinematography);
    if (cn) parts.push(`Style: ${cn}.`);
  }
  if (Array.isArray(p.works) && p.works.length > 0) {
    const titles = p.works.slice(0, 8).map((w) => w.title).filter(Boolean).join(", ");
    if (titles) parts.push(`Works: ${titles}.`);
  }
  return trimMax(parts.join(" "));
}
