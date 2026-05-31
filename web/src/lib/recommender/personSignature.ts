/**
 * FAZ 3 — Person-Level Signatures.
 *
 * Yönetmen/sanatçı/yazar/oyuncu için DNA imzası hesaplar.
 * Imzalar deterministik: kullanıcının izlediği/dinlediği eserlerin DNA'larının
 * rating-ağırlıklı ortalaması + dominant tag'ler.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { temporalWeight } from "./temporalWeights";
import { dnaRatingWeight } from "@/lib/dna/ratingWeight";

export type PersonType = "director" | "artist" | "author" | "actor";

export interface PersonSignatureDna {
  pacing?: number;
  mood?: number;
  complexity?: number;
  visuality?: number;
  intensity?: number;        // FAZ 4 universal boyut (legacy — artık yazılmıyor)
  // 2026-05-31 (Task D): 8 eksen tam hizalama — user radar_axes ile aynı uzay.
  dialogueDensity?: number;
  narrativeLinearity?: number;
  emotionalIntensity?: number;
  realismLevel?: number;
  /** En çok karşılaşılan tag'ler (frekansa göre) */
  dominantAtmosphere: string[];
  dominantThemes: string[];
  dominantCinematography: string[];
}

export interface PersonWork {
  id: string;            // tmdb_id veya benzeri
  title: string;
  weight: number;        // user rating veya engagement (1-10)
}

export interface PersonInfluence {
  extId: string;         // diğer person'ın ext_id'si
  type: "influenced_by" | "collaborated" | "member_of";
  score: number;         // 0-1 güç skoru
}

export interface PersonSignatureRecord {
  personType: PersonType;
  extId: string;
  name: string;
  signature: PersonSignatureDna;
  works: PersonWork[];
  influences?: PersonInfluence[];
  sourceCount: number;
}

interface ItemDnaForAggregation {
  id: string;
  title: string;
  rating: number;          // 1-10 (≥6 sayılır)
  /** T5: Puanlama/ekleme tarihi — temporal decay için */
  ratedAt?: string | null;
  dna: {
    pacing?: number;
    mood?: number;
    complexity?: number;
    visuality?: number;
    dialogueDensity?: number;
    narrativeLinearity?: number;
    emotionalIntensity?: number;
    realismLevel?: number;
    atmosphere?: string[];
    themes?: string[];
    cinematography?: string[];
  };
}

/**
 * Bir person için, kullanıcının ilgili eserleri ve DNA'larından imza hesapla.
 * Rating ağırlığı için ortak dnaRatingWeight() eğrisi kullanılır (10→5 … 6→1.5).
 */
export function computePersonSignature(
  personType: PersonType,
  extId: string,
  name: string,
  works: ItemDnaForAggregation[]
): PersonSignatureRecord {
  // Sadece rating ≥ 6 olan eserler katılır (kullanıcının "sevdiği")
  const validWorks = works.filter((w) => w.rating >= 6 && w.dna);

  if (validWorks.length === 0) {
    return {
      personType,
      extId,
      name,
      signature: {
        dominantAtmosphere: [],
        dominantThemes: [],
        dominantCinematography: [],
      },
      works: [],
      sourceCount: 0,
    };
  }

  const numericAvg = (key: keyof ItemDnaForAggregation["dna"]): number | undefined => {
    let sum = 0;
    let totalW = 0;
    for (const w of validWorks) {
      const val = w.dna[key];
      if (typeof val !== "number") continue;
      // T5: rating weight × temporal weight
      const weight = dnaRatingWeight(w.rating) * temporalWeight(w.ratedAt);
      sum += val * weight;
      totalW += weight;
    }
    return totalW > 0 ? +(sum / totalW).toFixed(2) : undefined;
  };

  const tagFrequency = (key: "atmosphere" | "themes" | "cinematography"): string[] => {
    const counts = new Map<string, number>();
    for (const w of validWorks) {
      const arr = w.dna[key];
      if (!Array.isArray(arr)) continue;
      // T5: rating weight × temporal weight
      const weight = dnaRatingWeight(w.rating) * temporalWeight(w.ratedAt);
      for (const tag of arr) {
        if (typeof tag !== "string" || !tag.trim()) continue;
        counts.set(tag, (counts.get(tag) || 0) + weight);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([t]) => t);
  };

  return {
    personType,
    extId,
    name,
    signature: {
      pacing: numericAvg("pacing"),
      mood: numericAvg("mood"),
      complexity: numericAvg("complexity"),
      visuality: numericAvg("visuality"),
      dialogueDensity: numericAvg("dialogueDensity"),
      narrativeLinearity: numericAvg("narrativeLinearity"),
      emotionalIntensity: numericAvg("emotionalIntensity"),
      realismLevel: numericAvg("realismLevel"),
      dominantAtmosphere: tagFrequency("atmosphere"),
      dominantThemes: tagFrequency("themes"),
      dominantCinematography: tagFrequency("cinematography"),
    },
    works: validWorks.map((w) => ({
      id: w.id,
      title: w.title,
      weight: w.rating,
    })),
    sourceCount: validWorks.length,
  };
}

/** Person signature'ı Supabase'e kaydet. */
export async function savePersonSignature(record: PersonSignatureRecord): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) return false;
  try {
    const { error } = await sb.from("person_signatures").upsert({
      person_type: record.personType,
      ext_id: record.extId,
      name: record.name,
      signature: record.signature,
      works: record.works,
      influences: record.influences ?? [],
      source_count: record.sourceCount,
      updated_at: new Date().toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

/** Bir person'ın imzasını oku. */
export async function getPersonSignature(
  personType: PersonType,
  extId: string
): Promise<PersonSignatureRecord | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;
  try {
    const { data, error } = await sb
      .from("person_signatures")
      .select("*")
      .eq("person_type", personType)
      .eq("ext_id", extId)
      .maybeSingle();
    if (error || !data) return null;
    return {
      personType: data.person_type as PersonType,
      extId: data.ext_id,
      name: data.name,
      signature: data.signature as PersonSignatureDna,
      works: (data.works as PersonWork[]) ?? [],
      influences: (data.influences as PersonInfluence[]) ?? [],
      sourceCount: data.source_count ?? 0,
    };
  } catch {
    return null;
  }
}

/**
 * Affinity scope — kullanıcının bir person'la olan ilişkisi hangi domainden geliyor.
 *   - "movies"  : yalnız film izlemelerinden hesaplanmış
 *   - "series"  : yalnız dizi izlemelerinden hesaplanmış
 *   - "music"   : Spotify top-artist sıralamasından
 *
 * 2026-05-21 migrasyonu ile user_person_affinity tablosuna `scope` kolonu eklendi.
 * Mevcut tüm satırlar (eski veri) default 'movies' ile damgalanır.
 */
export type AffinityScope = "movies" | "series" | "music";

/**
 * Bir kullanıcının bir person ile affinity'sini güncelle.
 * Affinity = kullanıcının bu person'ın eserleriyle ne kadar etkileştiği (rating × count).
 */
export async function updateUserPersonAffinity(
  userId: string,
  personType: PersonType,
  extId: string,
  affinityScore: number,
  interactionCount: number,
  scope: AffinityScope = "movies",
): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) return false;
  try {
    const { error } = await sb.from("user_person_affinity").upsert({
      user_id: userId,
      person_type: personType,
      ext_id: extId,
      scope,
      affinity_score: affinityScore,
      interaction_count: interactionCount,
      updated_at: new Date().toISOString(),
    });
    return !error;
  } catch {
    return false;
  }
}

// ── W13.1: getUserTopPersons LRU cache ──────────────────────────────────────

export type PersonAffinity = {
  extId: string;
  affinityScore: number;
  interactionCount: number;
  scope?: AffinityScope;
};

// In-memory LRU: 100 entry, 10 dakika TTL
// Key: `${userId}:${personType}:${scope ?? "all"}:${limit}`
// Cache insertion-ordered Map — oldest entries first (eviction).
const personCache = new Map<string, { data: PersonAffinity[]; at: number }>();
const PERSON_CACHE_MAX = 100;
const PERSON_CACHE_EVICT = 25;
const PERSON_TTL = 10 * 60_000; // 10 dk

/**
 * Person affinity cache'ini temizler.
 *
 * Invalidation:
 *   - rateMovie/rateSeries sonrasında çağrılmalı (Wave 9 entegrasyonuna kadar manuel).
 *   - Kısmi invalidation: personType/limit belirtilmeden userId ile tüm entry'ler silinir.
 */
export function invalidatePersonCache(userId: string): void {
  for (const key of personCache.keys()) {
    if (key.startsWith(`${userId}:`)) {
      personCache.delete(key);
    }
  }
}

/** DB'ye doğrudan giden iç implementasyon (test/bypass için export). */
export async function _getUserTopPersonsImpl(
  userId: string,
  personType: PersonType,
  limit: number,
  scope?: AffinityScope,
): Promise<PersonAffinity[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return [];
  try {
    let query = sb
      .from("user_person_affinity")
      .select("ext_id, affinity_score, interaction_count, scope")
      .eq("user_id", userId)
      .eq("person_type", personType);
    if (scope) {
      query = query.eq("scope", scope);
    }
    const { data, error } = await query
      .order("affinity_score", { ascending: false })
      .order("interaction_count", { ascending: false }) // tie-breaker: çok izlenen director önce
      .limit(limit);
    if (error || !data) return [];
    return data.map((d) => ({
      extId: d.ext_id,
      affinityScore: d.affinity_score,
      interactionCount: d.interaction_count,
      scope: (d.scope as AffinityScope | undefined) ?? "movies",
    }));
  } catch {
    return [];
  }
}

/** Kullanıcının top N person'ını affinity'ye göre döner (örn: top 20 yönetmen).
 *
 * W13.1: In-memory LRU cache (100 entry, 10 dk TTL) — cache hit'te DB sorgusu atlanır.
 * 2026-05-21: scope parametresi eklendi — movies vs series ayrımı.
 *   scope=undefined  → tüm scope'lar (geriye dönük uyumluluk: discover pipeline gibi yerlerde)
 *   scope="movies"   → sadece film-türevli affinity
 *   scope="series"   → sadece dizi-türevli affinity
 * Invalidation: invalidatePersonCache(userId) — rate sonrası çağrılır.
 */
export async function getUserTopPersons(
  userId: string,
  personType: PersonType,
  limit: number = 20,
  scope?: AffinityScope,
): Promise<PersonAffinity[]> {
  const key = `${userId}:${personType}:${scope ?? "all"}:${limit}`;

  // Cache hit kontrolü
  const hit = personCache.get(key);
  if (hit && Date.now() - hit.at < PERSON_TTL) {
    // Recency güncelle
    personCache.delete(key);
    personCache.set(key, hit);
    return hit.data;
  }

  // Cache miss → DB sorgusu
  const data = await _getUserTopPersonsImpl(userId, personType, limit, scope);

  // Kapasite kontrolü
  if (personCache.size >= PERSON_CACHE_MAX && !personCache.has(key)) {
    let evicted = 0;
    for (const oldKey of personCache.keys()) {
      personCache.delete(oldKey);
      evicted++;
      if (evicted >= PERSON_CACHE_EVICT) break;
    }
  }
  personCache.set(key, { data, at: Date.now() });
  return data;
}
