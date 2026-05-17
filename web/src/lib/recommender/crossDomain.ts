/**
 * Cross-domain öneri motoru — kullanıcının bir domain'deki (örn: film)
 * DNA profilini başka bir domain'de (örn: kitap) arama yaparak çapraz
 * öneri üretir.
 *
 * Veri kaynağı: Supabase `dna_profiles` tablosu (PK: media_type + external_id)
 * Yetki: getSupabaseAdmin() → service role (RLS bypass)
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { MovieDNA } from "@/store/useMovieStore";
import type { SeriesDNA } from "@/store/useSeriesStore";
import type { BookDNA } from "@/store/useBookStore";
import {
  UniversalDna,
  cosineSimilarityUniversal,
  movieDnaToUniversal,
  seriesDnaToUniversal,
  bookDnaToUniversal,
} from "./universalDna";

// ── Tip tanımları ─────────────────────────────────────────────────────────────

/** Desteklenen medya tipleri (dna_profiles.media_type ile eşleşmeli) */
export type MediaScope = "movie" | "series" | "music" | "book";

/** Müzik audio features yapısı (dna_profiles.dna alanında saklanıyor) */
interface MusicDnaRaw {
  valence: number;
  energy: number;
  tempo: number;
  danceability?: number;
  acousticness?: number;
}

/** Cross-domain öneri sonuç öğesi */
export interface CrossDomainNeighbor {
  scope: string;
  extId: string;
  similarity: number;
}

// ── Yardımcı: raw dna → UniversalDna ────────────────────────────────────────

/**
 * dna_profiles tablosundan gelen ham JSON'u media_type'a göre
 * UniversalDna'ya dönüştürür. Desteklenmeyen tip veya geçersiz veri → null.
 */
function rawDnaToUniversal(
  mediaType: string,
  rawDna: unknown
): UniversalDna | null {
  if (!rawDna || typeof rawDna !== "object") return null;
  const dna = rawDna as Record<string, unknown>;

  try {
    switch (mediaType) {
      case "movie": {
        // MovieDNA alanlarını güvenli şekilde çıkar
        const movieDna: MovieDNA = {
          pacing: Number(dna.pacing ?? 5),
          mood: Number(dna.mood ?? 5),
          complexity: Number(dna.complexity ?? 5),
          visuality: Number(dna.visuality ?? 5),
          atmosphere: Array.isArray(dna.atmosphere)
            ? (dna.atmosphere as string[])
            : [],
          themes: Array.isArray(dna.themes) ? (dna.themes as string[]) : [],
          cinematography: Array.isArray(dna.cinematography)
            ? (dna.cinematography as string[])
            : [],
        };
        return movieDnaToUniversal(movieDna);
      }

      case "series": {
        const seriesDna: SeriesDNA = {
          pacing: Number(dna.pacing ?? 5),
          mood: Number(dna.mood ?? 5),
          complexity: Number(dna.complexity ?? 5),
          visuality: Number(dna.visuality ?? 5),
          atmosphere: Array.isArray(dna.atmosphere)
            ? (dna.atmosphere as string[])
            : [],
          themes: Array.isArray(dna.themes) ? (dna.themes as string[]) : [],
          cinematography: Array.isArray(dna.cinematography)
            ? (dna.cinematography as string[])
            : [],
        };
        return seriesDnaToUniversal(seriesDna);
      }

      case "book": {
        const bookDna: BookDNA = {
          pacing: Number(dna.pacing ?? 5),
          mood: Number(dna.mood ?? 5),
          complexity: Number(dna.complexity ?? 5),
          prose: Number(dna.prose ?? 5),
          themes: Array.isArray(dna.themes) ? (dna.themes as string[]) : [],
          genres: Array.isArray(dna.genres) ? (dna.genres as string[]) : [],
          atmosphere: Array.isArray(dna.atmosphere)
            ? (dna.atmosphere as string[])
            : [],
        };
        return bookDnaToUniversal(bookDna);
      }

      case "music": {
        // Müzik DNA'sı audio features formatında saklanıyor
        const musicDna = rawDna as MusicDnaRaw;
        if (typeof musicDna.valence !== "number" || typeof musicDna.energy !== "number") {
          return null;
        }
        // Müzik için universalDna'yı inline hesapla
        const acousticness = musicDna.acousticness ?? 0.3;
        const tempo = musicDna.tempo ?? 120;
        return {
          mood: Math.min(10, Math.max(0, musicDna.valence * 10)),
          complexity: 5,
          intensity: Math.min(10, Math.max(0, musicDna.energy * 10)),
          pacing: Math.min(10, Math.max(0, (tempo - 60) / 12)),
          realism: Math.min(10, Math.max(0, acousticness * 10)),
          narrativeDensity: Math.min(10, Math.max(0, 10 - acousticness * 7)),
          tags: [],
        };
      }

      default:
        return null;
    }
  } catch {
    // Tip dönüşüm hatası → güvenli null
    return null;
  }
}

// ── W13.1: findCrossDomainNeighbors in-memory cache ──────────────────────────

// Cache: key = `${userId}:${scope}` → result + timestamp
// TTL: 5 dakika. Yeterince kısa — full-scan + cosine işlemi pahalı.
// Invalidation: şimdilik sadece TTL. Wave 9'da profile recompute sonrası temizlenecek.
const _neighborCache = new Map<string, { data: CrossDomainNeighbor[]; at: number }>();
const _NEIGHBOR_TTL = 5 * 60_000; // 5 dk

// W13.1: Cosine benzerlik eşiği — 0.1 altındaki adaylar erken elenir.
const _COSINE_THRESHOLD = 0.1;

// ── Ana fonksiyonlar ──────────────────────────────────────────────────────────

/**
 * Verilen evrensel DNA profiline en benzer içerikleri hedef scope'da arar.
 *
 * Süreç:
 * 1. dna_profiles tablosundan WHERE media_type = targetScope tüm kayıtları çek
 * 2. Her kaydı UniversalDna'ya çevir
 * 3. Cosine benzerliği hesapla
 * 4. En yüksek benzerliğe sahip top N sonucu döndür
 *
 * Hata durumunda boş dizi döner (exception fırlatmaz).
 */
export async function findCrossDomainNeighbors(
  sourceDna: UniversalDna,
  targetScope: MediaScope,
  limit = 10,
  /** Opsiyonel: cache key için userId (cache'leme sadece userId verildiğinde aktif). */
  _cacheUserId?: string,
): Promise<CrossDomainNeighbor[]> {
  // W13.1: Cache lookup — userId + scope bazında 5 dk TTL
  // Not: sourceDna değişirse stale sonuç dönebilir; bu kabul edilebilir tradeoff.
  const cacheKey = _cacheUserId ? `${_cacheUserId}:${targetScope}` : null;
  if (cacheKey) {
    const hit = _neighborCache.get(cacheKey);
    if (hit && Date.now() - hit.at < _NEIGHBOR_TTL) {
      return hit.data.slice(0, limit);
    }
  }

  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      console.error("[crossDomain] Supabase admin bağlantısı kurulamadı.");
      return [];
    }

    // dna_profiles tablosundan hedef domain'in tüm DNA profillerini çek
    // Büyük tablolar için performans: sadece gerekli kolonları seç
    const { data, error } = await supabase
      .from("dna_profiles")
      .select("external_id, dna")
      .eq("media_type", targetScope)
      .limit(5000); // Makul bir üst sınır — daha büyük koleksiyonlar için index gerekir

    if (error) {
      console.error("[crossDomain] dna_profiles sorgusu hatası:", error.message);
      return [];
    }

    if (!data || data.length === 0) return [];

    // Her profilin benzerliğini hesapla
    const scored: CrossDomainNeighbor[] = [];

    for (const row of data) {
      const extId = row.external_id as string;
      if (!extId) continue;

      const universal = rawDnaToUniversal(targetScope, row.dna);
      if (!universal) continue;

      const similarity = cosineSimilarityUniversal(sourceDna, universal);

      // W13.1: Early-exit — cosine 0.1 altındakiler skip (düşük benzerlik, top-N'e giremez)
      if (similarity < _COSINE_THRESHOLD) continue;

      scored.push({ scope: targetScope, extId, similarity });
    }

    // Benzerliğe göre azalan sırada sırala, top N al
    scored.sort((a, b) => b.similarity - a.similarity);
    const result = scored.slice(0, limit);

    // W13.1: Cache'e kaydet (userId verilmişse)
    if (cacheKey) {
      _neighborCache.set(cacheKey, { data: result, at: Date.now() });
    }

    return result;
  } catch (err) {
    console.error("[crossDomain] findCrossDomainNeighbors beklenmeyen hata:", err);
    return [];
  }
}

/**
 * Kullanıcının belirli bir domain'deki beğenilerinden (rating ≥ 6)
 * evrensel DNA centroid'ini hesaplar.
 *
 * Süreç:
 * 1. Supabase'den user_id'ye ait, rating ≥ 6, dna'sı dolu kayıtları çek
 * 2. Her DNA'yı UniversalDna'ya çevir
 * 3. 6 boyutun aritmetik ortalamasını al
 * 4. Tag'ler: tüm tag'lerin frekans sıralamasında ilk 5
 *
 * Yeterli veri yoksa null döner.
 */
export async function userCentroidUniversal(
  userId: string,
  scope: MediaScope
): Promise<UniversalDna | null> {
  try {
    const supabase = getSupabaseAdmin();
    if (!supabase) {
      console.error("[crossDomain] Supabase admin bağlantısı kurulamadı.");
      return null;
    }

    // scope → Supabase tablo adı ve external_id kolonu eşlemesi
    const tableConfig = getScopeTableConfig(scope);
    if (!tableConfig) return null;

    const { tableName, selectCols } = tableConfig;

    // Kullanıcının rating ≥ 6 ve DNA'sı olan kayıtlarını çek
    const { data, error } = await supabase
      .from(tableName)
      .select(selectCols)
      .eq("user_id", userId)
      .gte("rating", 6)
      .not("dna", "is", null)
      .limit(500);

    if (error) {
      console.error(`[crossDomain] ${tableName} sorgusu hatası:`, error.message);
      return null;
    }

    if (!data || data.length === 0) return null;

    // Her kaydı UniversalDna'ya çevir
    const universals: UniversalDna[] = [];
    for (const row of data) {
      const rawDna = (row as unknown as Record<string, unknown>).dna;
      const universal = rawDnaToUniversal(scope, rawDna);
      if (universal) universals.push(universal);
    }

    if (universals.length === 0) return null;

    // 6 boyutun aritmetik ortalaması
    const n = universals.length;
    const centroid: Omit<UniversalDna, "tags"> = {
      mood: universals.reduce((s, u) => s + u.mood, 0) / n,
      complexity: universals.reduce((s, u) => s + u.complexity, 0) / n,
      intensity: universals.reduce((s, u) => s + u.intensity, 0) / n,
      pacing: universals.reduce((s, u) => s + u.pacing, 0) / n,
      realism: universals.reduce((s, u) => s + u.realism, 0) / n,
      narrativeDensity: universals.reduce((s, u) => s + u.narrativeDensity, 0) / n,
    };

    // Tag frekansı: en sık geçen 5 etiketi al
    const tagFreq: Record<string, number> = {};
    for (const u of universals) {
      for (const tag of u.tags) {
        tagFreq[tag] = (tagFreq[tag] ?? 0) + 1;
      }
    }
    const topTags = Object.entries(tagFreq)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tag]) => tag);

    return { ...centroid, tags: topTags };
  } catch (err) {
    console.error("[crossDomain] userCentroidUniversal beklenmeyen hata:", err);
    return null;
  }
}

// ── Tablo konfigürasyonu ─────────────────────────────────────────────────────

interface ScopeTableConfig {
  tableName: string;
  selectCols: string;
}

/** Scope → Supabase tablo adı ve SELECT kolonları */
function getScopeTableConfig(scope: MediaScope): ScopeTableConfig | null {
  switch (scope) {
    case "movie":
      return { tableName: "movies", selectCols: "dna, rating" };
    case "series":
      return { tableName: "series", selectCols: "dna, rating" };
    case "book":
      return { tableName: "books", selectCols: "dna, rating" };
    case "music":
      // Müzik için ayrı bir user-specific tablo yok; dna_profiles üzerinden çalışılır
      // Bu durumda centroid hesaplanamaz (user bazlı müzik verisi yok)
      return null;
    default:
      return null;
  }
}
