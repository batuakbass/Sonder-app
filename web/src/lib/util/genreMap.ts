/**
 * TMDB tür ID → Türkçe ad. Arşiv tür filtresi ve detay sayfası için paylaşılır.
 * Film ve dizi TMDB'de ayrı tür şemaları kullanır.
 */

export const MOVIE_GENRES: Record<number, string> = {
  28: "Aksiyon", 12: "Macera", 16: "Animasyon", 35: "Komedi", 80: "Suç",
  99: "Belgesel", 18: "Drama", 10751: "Aile", 14: "Fantezi", 36: "Tarih",
  27: "Korku", 10402: "Müzik", 9648: "Gizem", 10749: "Romantik",
  878: "Bilim Kurgu", 10770: "TV Film", 53: "Gerilim", 10752: "Savaş", 37: "Western",
};

export const TV_GENRES: Record<number, string> = {
  10759: "Aksiyon & Macera", 16: "Animasyon", 35: "Komedi", 80: "Suç",
  99: "Belgesel", 18: "Drama", 10751: "Aile", 10762: "Çocuk", 9648: "Gizem",
  10763: "Haber", 10764: "Realite", 10765: "Bilim Kurgu & Fantazi",
  10766: "Pembe Dizi", 10767: "Söyleşi", 10768: "Savaş & Politika", 37: "Western",
};

export function genreName(scope: "movies" | "series", id: number): string {
  const map = scope === "movies" ? MOVIE_GENRES : TV_GENRES;
  return map[id] ?? `Tür ${id}`;
}

/** Bir öğe kümesinde gerçekten var olan türleri (id) frekansa göre döndürür. */
export function distinctGenres(
  items: Array<{ genres?: number[] }>,
): Array<{ id: number; count: number }> {
  const freq = new Map<number, number>();
  for (const it of items) {
    for (const g of it.genres ?? []) {
      freq.set(g, (freq.get(g) ?? 0) + 1);
    }
  }
  return [...freq.entries()]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count);
}
