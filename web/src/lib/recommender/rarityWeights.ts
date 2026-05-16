/**
 * Rarity-Weighted Tag Aggregation — FAZ 6.2
 *
 * TF-IDF benzeri ağırlıklandırma: yaygın tag'leri (Dram) baskıla,
 * nadir tag'leri (Klaustrofobik) öne çıkar.
 *
 * tagScore(tag, userFreq) = userFreq * Math.log(1 / globalFreq)
 *
 * 50-80 tag arasında statik global frekans tablosu.
 * Bilinmeyen tag için default globalFreq = 0.5
 */

/** Statik global frekans tablosu (0–1 arası; popülasyonda ne kadar yaygın). */
export const TAG_GLOBAL_FREQ: Record<string, number> = {
  // ─── Çok Yaygın (0.6–1.0) ──────────────────────────────────────────────────
  Dram: 0.85,
  Drama: 0.85,
  Aksiyon: 0.7,
  Action: 0.7,
  Komedi: 0.7,
  Comedy: 0.7,
  Gerilim: 0.65,
  Thriller: 0.65,
  Macera: 0.6,
  Adventure: 0.6,

  // ─── Orta (0.3–0.6) ─────────────────────────────────────────────────────────
  Romantik: 0.5,
  Romance: 0.5,
  "Bilim Kurgu": 0.45,
  "Sci-Fi": 0.45,
  Fantezi: 0.4,
  Fantasy: 0.4,
  Suç: 0.45,
  Crime: 0.45,
  Korku: 0.4,
  Horror: 0.4,
  Animasyon: 0.35,
  Animation: 0.35,
  Belgesel: 0.35,
  Documentary: 0.35,
  Gizem: 0.4,
  Mystery: 0.4,
  Tarihî: 0.3,
  Historical: 0.3,
  Biyografi: 0.3,
  Biography: 0.3,
  Müzikal: 0.3,
  Musical: 0.3,
  Melankoli: 0.25,
  Melancholy: 0.25,
  Nostaljik: 0.15,
  Nostalgic: 0.15,
  Politik: 0.2,
  Political: 0.2,
  "Karanlık Mizah": 0.12,
  "Dark Comedy": 0.12,

  // ─── Nadir (0.05–0.2) ───────────────────────────────────────────────────────
  Distopik: 0.1,
  Dystopian: 0.1,
  Sürreal: 0.08,
  Surreal: 0.08,
  Egzistansiyel: 0.08,
  Existential: 0.08,
  Minimalist: 0.1,
  "Epik Destan": 0.12,
  Epic: 0.12,
  "Atmosferik Gerilim": 0.1,
  "Atmosferik": 0.12,
  Atmospheric: 0.12,
  Klaustrofobik: 0.05,
  Claustrophobic: 0.05,
  Absürt: 0.07,
  Absurd: 0.07,
  Metafiksiyonel: 0.04,
  Metafictional: 0.04,
  "Derin Psikolojik": 0.09,
  "Psikolojik Gerilim": 0.11,
  "Psychological Thriller": 0.11,
  "Kara Film": 0.06,
  "Film Noir": 0.06,
  "Neo-Noir": 0.07,
  Gizemli: 0.15,
  "Mitolojik": 0.08,
  Mythological: 0.08,
  "Mistik": 0.1,
  Mystical: 0.1,
  "Savaş Karşıtı": 0.07,
  "Anti-War": 0.07,
  Feminist: 0.08,
  Queer: 0.07,
  "Deneysel": 0.06,
  Experimental: 0.06,
};

const DEFAULT_GLOBAL_FREQ = 0.5;

/**
 * Bir tag için rarity-weighted skor hesaplar.
 *
 * @param tag      - Tag adı
 * @param userFreq - Kullanıcının bu tag'e kaç kez temas ettiği (count, normalize edilmemiş)
 * @returns        - Ağırlıklı skor (daha yüksek = daha nadir + daha sık kullanıcıda)
 */
export function tagScore(tag: string, userFreq: number): number {
  const globalFreq = TAG_GLOBAL_FREQ[tag] ?? DEFAULT_GLOBAL_FREQ;
  // Math.log = doğal logaritma (ln)
  // globalFreq çok küçük olsa bile güvenli: minimum 0.001 guard
  const safeFreq = Math.max(globalFreq, 0.001);
  return userFreq * Math.log(1 / safeFreq);
}

/**
 * Kullanıcının item koleksiyonundaki tüm tag'leri rarity-weighted olarak sıralayıp
 * top N döndürür.
 *
 * @param userTagsByItem - Her item için tag dizileri (her item'ın theme/atmosphere/vb alanları)
 * @param n              - Döndürülecek max tag sayısı (varsayılan: 5)
 * @returns              - Skor sıralamasına göre en önemli N tag
 */
export function rarityWeightedTopN(
  userTagsByItem: string[][],
  n = 5
): string[] {
  // 1. Her tag'in kullanıcıda kaç kez geçtiğini say
  const freqMap = new Map<string, number>();
  for (const tags of userTagsByItem) {
    for (const tag of tags) {
      if (!tag || !tag.trim()) continue;
      const normalizedTag = tag.trim();
      freqMap.set(normalizedTag, (freqMap.get(normalizedTag) ?? 0) + 1);
    }
  }

  // 2. Her tag için rarity-weighted skor hesapla
  const scored: Array<{ tag: string; score: number }> = [];
  for (const [tag, freq] of freqMap.entries()) {
    scored.push({ tag, score: tagScore(tag, freq) });
  }

  // 3. Skor sıralamasına göre (yüksekten düşüğe) top N al
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, n).map((s) => s.tag);
}
