/**
 * Evrensel DNA katmanı — film, dizi, müzik ve kitap DNA'larını
 * 6 boyutlu ortak bir vektöre dönüştürür. Cross-domain öneri motoru
 * bu ortak uzayda çalışır.
 *
 * Boyutlar (tümü 0-10 ölçeği):
 *   mood            → duygusal ton (0 = karanlık/ağır, 10 = parlak/neşeli)
 *   complexity      → yapısal/anlatısal karmaşıklık
 *   intensity       → duygusal yoğunluk ve enerji
 *   pacing          → ritim hızı
 *   realism         → gerçekçilik düzeyi (0 = sürreal/fantastik, 10 = naturalist)
 *   narrativeDensity→ anlatı yoğunluğu (0 = atmosferik/görsele dayalı, 10 = metin/hikaye-yoğun)
 */

import { cosineSimilarity } from "./cosine";
import type { MovieDNA } from "@/store/useMovieStore";
import type { SeriesDNA } from "@/store/useSeriesStore";
import type { BookDNA } from "@/store/useBookStore";

// ── Yardımcı ──────────────────────────────────────────────────────────────────

/** Değeri [min, max] aralığına kısıtlar */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// ── Evrensel DNA arayüzü ──────────────────────────────────────────────────────

export interface UniversalDna {
  /** Duygusal ton: 0 = en karanlık, 10 = en aydınlık */
  mood: number;
  /** Yapısal karmaşıklık: 0 = basit, 10 = son derece karmaşık */
  complexity: number;
  /** Duygusal yoğunluk ve enerji: 0 = sakin, 10 = çok yoğun */
  intensity: number;
  /** Ritim hızı: 0 = çok yavaş, 10 = çok hızlı */
  pacing: number;
  /** Gerçekçilik: 0 = sürreal/fantastik, 10 = tam naturalist */
  realism: number;
  /** Anlatı yoğunluğu: 0 = görsel/atmosferik, 10 = metin/hikaye-yoğun */
  narrativeDensity: number;
  /** Etiketler — atmosfer, tema, tür vb. domain'e özgü kelimeler */
  tags: string[];
}

// ── Film DNA → Evrensel ───────────────────────────────────────────────────────

/**
 * MovieDNA'yı (pacing, mood, complexity, visuality, atmosphere[], themes[], cinematography[])
 * evrensel 6-boyutlu DNA'ya dönüştürür.
 *
 * - intensity: emotionalIntensity varsa kullan, yoksa complexity/mood'dan hesapla
 * - realism: realismLevel varsa kullan, yoksa nötr 5
 * - narrativeDensity: narrativeLinearity varsa (10-narrativeLinearity), yoksa (10-visuality)
 * - dialogueDensity: pass-through (evrensel katmanda şimdilik kullanılmıyor, gelecek için)
 */
export function movieDnaToUniversal(dna: MovieDNA): UniversalDna {
  return {
    mood: clamp(dna.mood, 0, 10),
    complexity: clamp(dna.complexity, 0, 10),
    intensity: clamp(
      dna.emotionalIntensity ?? (dna.complexity * 0.6 + (10 - dna.mood) * 0.4),
      0,
      10
    ),
    pacing: clamp(dna.pacing, 0, 10),
    realism: clamp(dna.realismLevel ?? 5, 0, 10),
    narrativeDensity: clamp(
      10 - (dna.narrativeLinearity ?? (10 - dna.visuality)),
      0,
      10
    ),
    tags: [...dna.atmosphere, ...dna.themes, ...dna.cinematography],
  };
}

// ── Dizi DNA → Evrensel ───────────────────────────────────────────────────────

/**
 * SeriesDNA yapısı film ile aynı; Wave 7 extended axis mapping de birebir aynıdır.
 *
 * - intensity: emotionalIntensity varsa kullan, yoksa complexity/mood'dan hesapla
 * - realism: realismLevel varsa kullan, yoksa nötr 5
 * - narrativeDensity: narrativeLinearity varsa (10-narrativeLinearity), yoksa (10-visuality)
 */
export function seriesDnaToUniversal(dna: SeriesDNA): UniversalDna {
  return {
    mood: clamp(dna.mood, 0, 10),
    complexity: clamp(dna.complexity, 0, 10),
    intensity: clamp(
      dna.emotionalIntensity ?? (dna.complexity * 0.6 + (10 - dna.mood) * 0.4),
      0,
      10
    ),
    pacing: clamp(dna.pacing, 0, 10),
    realism: clamp(dna.realismLevel ?? 5, 0, 10),
    narrativeDensity: clamp(
      10 - (dna.narrativeLinearity ?? (10 - dna.visuality)),
      0,
      10
    ),
    tags: [...dna.atmosphere, ...dna.themes, ...dna.cinematography],
  };
}

// ── Müzik Audio Features → Evrensel ─────────────────────────────────────────

/**
 * Spotify audio features'ı evrensel DNA'ya dönüştürür.
 *
 * - valence  (0-1) → mood  (0-10)
 * - energy   (0-1) → intensity (0-10)
 * - tempo (BPM)   → pacing: 60 BPM = 0, 180 BPM = 10
 * - acousticness  → realism (akustik = daha naturalist/gerçek)
 * - complexity    → 5 sabit (audio features'dan doğrudan türetilemiyor)
 * - narrativeDensity → müzik büyük ölçüde atmosferik; akustiklik artınca hafif artış
 */
export interface MusicAudioFeatures {
  valence: number;
  energy: number;
  tempo: number;
  danceability?: number;
  acousticness?: number;
}

export function musicAudioFeaturesToUniversal(f: MusicAudioFeatures): UniversalDna {
  const acousticness = f.acousticness ?? 0.3;
  return {
    mood: clamp(f.valence * 10, 0, 10),
    complexity: 5, // Audio features ile ölçülemiyor; nötr
    intensity: clamp(f.energy * 10, 0, 10),
    pacing: clamp((f.tempo - 60) / 12, 0, 10), // 60 BPM → 0, 180 BPM → 10
    realism: clamp(acousticness * 10, 0, 10),
    narrativeDensity: clamp(10 - acousticness * 7, 0, 10),
    tags: [], // Müzik için tag'ler ayrı akışla geliyor
  };
}

// ── Kitap DNA → Evrensel ─────────────────────────────────────────────────────

/**
 * BookDNA'yı (pacing, mood, complexity, prose, themes[], genres[], atmosphere[])
 * evrensel DNA'ya dönüştürür.
 *
 * - prose kalitesi/yoğunluğu → narrativeDensity'i yükseltir
 * - realism: sabit 5 (kitap DNA'sında gerçekçilik boyutu yok)
 * - intensity: film/dizi ile aynı formül
 */
export function bookDnaToUniversal(dna: BookDNA): UniversalDna {
  return {
    mood: clamp(dna.mood, 0, 10),
    complexity: clamp(dna.complexity, 0, 10),
    intensity: clamp(dna.complexity * 0.6 + (10 - dna.mood) * 0.4, 0, 10),
    pacing: clamp(dna.pacing, 0, 10),
    realism: 5, // Kitap DNA'sında gerçekçilik boyutu yok; nötr
    narrativeDensity: clamp(dna.prose, 0, 10), // Prose yoğunluğu = anlatı yoğunluğu
    tags: [...dna.themes, ...dna.genres, ...dna.atmosphere],
  };
}

// ── Vektör dönüşümü ve benzerlik ─────────────────────────────────────────────

/**
 * UniversalDna'yı sıralı sayısal vektöre dönüştürür.
 * Sıra: [mood, complexity, intensity, pacing, realism, narrativeDensity]
 */
export function universalDnaToVector(u: UniversalDna): number[] {
  return [u.mood, u.complexity, u.intensity, u.pacing, u.realism, u.narrativeDensity];
}

/**
 * İki UniversalDna arasındaki cosine benzerliğini hesaplar.
 * lib/recommender/cosine.ts'deki cosineSimilarity fonksiyonunu kullanır.
 * Sonuç aralığı: -1 ile 1 arası (1 = tam benzer).
 */
export function cosineSimilarityUniversal(a: UniversalDna, b: UniversalDna): number {
  return cosineSimilarity(universalDnaToVector(a), universalDnaToVector(b));
}
