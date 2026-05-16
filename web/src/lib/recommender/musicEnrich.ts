// Müzik DNA'sını Discogs tür/stil etiketleriyle zenginleştirir.
// FAZ Wave 6-B: Discogs genre/style enrichment yardımcı fonksiyonları.
// Bu modül başka agent'ların owned dosyalarını (hybridScorer, universalDna vb.) değiştirmez.

import { searchDiscogs } from "@/lib/external/discogs";

/**
 * Discogs etiket zenginleştirme sonucu:
 * - genres: Discogs ana tür etiketleri (örn: ["Rock", "Pop"])
 * - styles: Discogs alt-tür etiketleri (örn: ["Indie Rock", "Dream Pop"])
 */
export interface DiscogsTagResult {
  genres: string[];
  styles: string[];
}

/**
 * Bir sanatçı veya albüm adı için Discogs'tan tür ve stil etiketlerini çeker.
 *
 * Çalışma şekli:
 * 1. `searchDiscogs(query, "release", 1)` ile en iyi eşleşen yayını bulur.
 * 2. İlk sonuçtaki genre[] ve style[] dizilerini birleştirir ve deduplikasyon yapar.
 * 3. Hata veya boş yanıt durumunda güvenli varsayılan ({ genres: [], styles: [] }) döner.
 *
 * @param artistOrTitle Sanatçı adı ya da "Sanatçı - Albüm" biçiminde sorgu dizesi
 * @returns Discogs tür ve stil etiket listesi
 */
export async function enrichWithDiscogsTags(
  artistOrTitle: string,
): Promise<DiscogsTagResult> {
  if (!artistOrTitle.trim()) return { genres: [], styles: [] };

  try {
    // Discogs için yalnızca 1 sonuç yeterli (kota: anonim = 60/dak)
    const results = await searchDiscogs(artistOrTitle.trim(), "release", 1);

    if (results.length === 0) return { genres: [], styles: [] };

    const first = results[0];

    // Tekrarsız, büyük-küçük harf normalize edilmiş etiket listeleri
    const uniqueGenres = deduplicateTags(first.genre ?? []);
    const uniqueStyles = deduplicateTags(first.style ?? []);

    return { genres: uniqueGenres, styles: uniqueStyles };
  } catch {
    // Discogs erişilemiyorsa sessizce boş dön — öneri akışını engelleme
    return { genres: [], styles: [] };
  }
}

/**
 * Birden fazla sanatçı için paralel Discogs zenginleştirme yapar.
 * Discogs anonim rate-limit: 60/dak → en fazla 10 istek gönderilir.
 *
 * @param artistNames Zenginleştirilecek sanatçı adları
 * @param maxItems Discogs'a gönderilecek maksimum istek sayısı (varsayılan: 10)
 * @returns Her sanatçı adını anahtarına sahip etiket haritası
 */
export async function enrichMultipleWithDiscogsTags(
  artistNames: string[],
  maxItems = 10,
): Promise<Map<string, DiscogsTagResult>> {
  const tagMap = new Map<string, DiscogsTagResult>();
  if (artistNames.length === 0) return tagMap;

  // Discogs kota sınırı nedeniyle max 10 istek
  const limited = artistNames.slice(0, maxItems);

  const results = await Promise.allSettled(
    limited.map((name) => enrichWithDiscogsTags(name)),
  );

  for (let i = 0; i < limited.length; i++) {
    const result = results[i];
    tagMap.set(
      limited[i],
      result.status === "fulfilled"
        ? result.value
        : { genres: [], styles: [] },
    );
  }

  return tagMap;
}

// --- iç yardımcılar ---

/** Boş string'leri çıkarır ve büyük-küçük harf bazlı deduplikasyon yapar. */
function deduplicateTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const tag of tags) {
    const key = tag.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(tag.trim());
  }
  return result;
}
