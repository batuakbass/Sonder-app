/**
 * Evrensel tag sistemi — film, dizi, müzik ve kitap domain'lerinde
 * ortak anlam taşıyan 66 kanonik etiketi tanımlar.
 *
 * Her etiket:
 *   canonical  → sistemde kullanılan Türkçe standart ad
 *   aliases    → domain modellerinden gelen ham etiketler (küçük harf)
 *   domains    → hangi domain'lerde ne ağırlıkla geçtiği (0-1)
 */

export interface UniversalTagEntry {
  canonical: string;
  aliases: string[];
  domains: {
    music?: number;
    film?: number;
    series?: number;
    book?: number;
  };
}

export const UNIVERSAL_TAGS: UniversalTagEntry[] = [
  // ── Duygusal ton ──────────────────────────────────────────────────────────
  {
    canonical: "Melankoli",
    aliases: ["melancholy", "sad", "wistful", "hüzünlü", "melankoli", "melancholie", "tristesse"],
    domains: { music: 0.8, film: 0.9, book: 0.6, series: 0.7 },
  },
  {
    canonical: "Nostaljik",
    aliases: ["nostalgia", "nostalgic", "nostaljik", "retro", "geçmişe özlem"],
    domains: { music: 0.7, film: 0.8, book: 0.7, series: 0.6 },
  },
  {
    canonical: "Romantik",
    aliases: ["romance", "romantic", "romantik", "aşk hikayesi", "love story"],
    domains: { music: 0.9, film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Yalnızlık",
    aliases: ["loneliness", "solitude", "isolation", "yalnızlık", "yapayalnız", "lonely"],
    domains: { music: 0.7, film: 0.8, book: 0.8, series: 0.6 },
  },
  {
    canonical: "Umut",
    aliases: ["hope", "hopeful", "umut", "iyimserlik", "optimism", "redemption arc"],
    domains: { music: 0.7, film: 0.7, book: 0.7, series: 0.6 },
  },
  {
    canonical: "Öfke",
    aliases: ["anger", "rage", "fury", "öfke", "isyan", "rebellion", "defiance"],
    domains: { music: 0.8, film: 0.7, book: 0.5, series: 0.6 },
  },
  {
    canonical: "Korku",
    aliases: ["fear", "horror", "dread", "korku", "anxiety"],
    domains: { music: 0.4, film: 0.9, book: 0.7, series: 0.8 },
  },

  // ── Anlatı temaları ───────────────────────────────────────────────────────
  {
    canonical: "Karanlık Mizah",
    aliases: ["dark humor", "black comedy", "dark comedy", "karanlık mizah", "absürt", "absurd"],
    domains: { music: 0.4, film: 0.8, book: 0.7, series: 0.8 },
  },
  {
    canonical: "Politik",
    aliases: ["political", "politics", "politik", "siyasi", "propaganda", "power"],
    domains: { music: 0.5, film: 0.8, book: 0.9, series: 0.7 },
  },
  {
    canonical: "Coming-of-Age",
    aliases: ["coming of age", "coming-of-age", "adolescence", "büyüme", "gençlik", "youth"],
    domains: { music: 0.5, film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Distopik",
    aliases: ["dystopia", "dystopian", "distopik", "karanlık gelecek", "totalitarian"],
    domains: { film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Ütopik",
    aliases: ["utopia", "utopian", "ütopik", "ideal toplum", "ideal society"],
    domains: { film: 0.6, book: 0.8, series: 0.5 },
  },
  {
    canonical: "Sürreal",
    aliases: ["surreal", "surrealism", "sürreal", "dream-like", "dreamlike", "rüyamsı"],
    domains: { music: 0.5, film: 0.8, book: 0.7, series: 0.5 },
  },
  {
    canonical: "Felsefi",
    aliases: ["philosophical", "philosophy", "felsefi", "felsefe", "existential", "düşündürücü"],
    domains: { music: 0.3, film: 0.8, book: 0.9, series: 0.6 },
  },
  {
    canonical: "Egzistansiyel",
    aliases: ["existential", "existentialism", "egzistansiyel", "anlam arayışı", "meaning of life"],
    domains: { music: 0.4, film: 0.8, book: 0.9, series: 0.6 },
  },
  {
    canonical: "Ruhsal",
    aliases: ["spiritual", "spirituality", "ruhsal", "manevi", "transcendent", "mystical"],
    domains: { music: 0.6, film: 0.7, book: 0.8, series: 0.5 },
  },
  {
    canonical: "Yıkıcı",
    aliases: ["destructive", "nihilistic", "nihilizm", "yıkım", "chaos", "kaos"],
    domains: { music: 0.6, film: 0.7, book: 0.6, series: 0.6 },
  },

  // ── İlişki ve toplum ─────────────────────────────────────────────────────
  {
    canonical: "Aile",
    aliases: ["family", "aile", "familial", "parent", "parenthood", "ebeveyn"],
    domains: { music: 0.5, film: 0.8, book: 0.8, series: 0.9 },
  },
  {
    canonical: "Dostluk",
    aliases: ["friendship", "dostluk", "camaraderie", "bromance", "arkadaşlık"],
    domains: { music: 0.5, film: 0.8, book: 0.7, series: 0.8 },
  },
  {
    canonical: "Aşk",
    aliases: ["love", "aşk", "amour", "liebe", "romance", "passion", "tutku"],
    domains: { music: 0.95, film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Kayıp",
    aliases: ["loss", "grief", "kayıp", "yas", "bereavement", "mourning", "acı"],
    domains: { music: 0.7, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "İhanet",
    aliases: ["betrayal", "ihanet", "treachery", "deception", "güvensizlik"],
    domains: { music: 0.5, film: 0.9, book: 0.8, series: 0.9 },
  },
  {
    canonical: "Sınıf Çatışması",
    aliases: ["class conflict", "class struggle", "sınıf çatışması", "inequality", "eşitsizlik", "class war"],
    domains: { music: 0.4, film: 0.8, book: 0.9, series: 0.7 },
  },
  {
    canonical: "Toplumsal Eleştiri",
    aliases: ["social critique", "social criticism", "toplumsal eleştiri", "satire", "hiciv"],
    domains: { music: 0.5, film: 0.8, book: 0.9, series: 0.7 },
  },
  {
    canonical: "Yabancılaşma",
    aliases: ["alienation", "yabancılaşma", "estrangement", "isolation", "outsider"],
    domains: { music: 0.6, film: 0.7, book: 0.8, series: 0.6 },
  },

  // ── Psikoloji ve travma ──────────────────────────────────────────────────
  {
    canonical: "Bağımlılık",
    aliases: ["addiction", "bağımlılık", "substance", "dependency", "alkol", "uyuşturucu"],
    domains: { music: 0.5, film: 0.8, book: 0.7, series: 0.8 },
  },
  {
    canonical: "Akıl Hastalığı",
    aliases: ["mental illness", "mental health", "akıl hastalığı", "psikoz", "psychosis", "sanity"],
    domains: { music: 0.4, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Travma",
    aliases: ["trauma", "ptsd", "travma", "abuse", "istismar", "wound"],
    domains: { music: 0.5, film: 0.8, book: 0.8, series: 0.8 },
  },
  {
    canonical: "Anılar",
    aliases: ["memory", "memories", "anılar", "reminiscence", "geçmiş", "flashback"],
    domains: { music: 0.6, film: 0.8, book: 0.8, series: 0.6 },
  },
  {
    canonical: "Hayaller",
    aliases: ["dreams", "hayaller", "aspiration", "vision", "rüya", "oneiric"],
    domains: { music: 0.6, film: 0.7, book: 0.7, series: 0.5 },
  },
  {
    canonical: "Kimlik",
    aliases: ["identity", "kimlik", "self-discovery", "kendilik", "self", "who am i"],
    domains: { music: 0.6, film: 0.8, book: 0.9, series: 0.7 },
  },
  {
    canonical: "Cinsiyet",
    aliases: ["gender", "cinsiyet", "feminism", "feminizm", "sexuality", "queer"],
    domains: { music: 0.5, film: 0.7, book: 0.8, series: 0.7 },
  },

  // ── Varoluş ve zaman ─────────────────────────────────────────────────────
  {
    canonical: "Zaman",
    aliases: ["time", "zaman", "temporality", "past", "future", "geçmiş", "gelecek"],
    domains: { music: 0.4, film: 0.8, book: 0.8, series: 0.6 },
  },
  {
    canonical: "Ölüm",
    aliases: ["death", "ölüm", "mortality", "dying", "afterlife", "öteki dünya"],
    domains: { music: 0.6, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Doğum",
    aliases: ["birth", "doğum", "new life", "rebirth", "yeniden doğuş", "genesis"],
    domains: { music: 0.3, film: 0.5, book: 0.5, series: 0.4 },
  },
  {
    canonical: "Çocukluk",
    aliases: ["childhood", "çocukluk", "innocence", "masumiyet", "enfance"],
    domains: { music: 0.4, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Yaşlılık",
    aliases: ["old age", "aging", "yaşlılık", "elder", "senescence", "yaşlanma"],
    domains: { music: 0.3, film: 0.7, book: 0.7, series: 0.5 },
  },

  // ── Din ve inanç ─────────────────────────────────────────────────────────
  {
    canonical: "Din",
    aliases: ["religion", "din", "religious", "faith", "inanç", "sacred", "kutsal"],
    domains: { music: 0.5, film: 0.7, book: 0.8, series: 0.6 },
  },
  {
    canonical: "İnanç",
    aliases: ["belief", "inanç", "devotion", "faith", "conviction"],
    domains: { music: 0.5, film: 0.6, book: 0.7, series: 0.5 },
  },

  // ── Bilim ve teknoloji ───────────────────────────────────────────────────
  {
    canonical: "Bilim Kurgu",
    aliases: ["science fiction", "sci-fi", "bilim kurgu", "sf", "scifi", "futuristic"],
    domains: { music: 0.3, film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Yapay Zeka",
    aliases: ["artificial intelligence", "ai", "yapay zeka", "robot", "automation", "machine learning"],
    domains: { music: 0.2, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Bilim",
    aliases: ["science", "bilim", "research", "discovery", "araştırma", "technology"],
    domains: { music: 0.2, film: 0.6, book: 0.8, series: 0.5 },
  },
  {
    canonical: "Uzay",
    aliases: ["space", "uzay", "cosmos", "galaxy", "astronaut", "interstellar", "evren"],
    domains: { music: 0.3, film: 0.9, book: 0.8, series: 0.7 },
  },

  // ── Tür ve atmosfer ──────────────────────────────────────────────────────
  {
    canonical: "Fantastik",
    aliases: ["fantasy", "fantastik", "magic", "sihir", "magical", "fairy tale", "masal"],
    domains: { music: 0.3, film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Mitolojik",
    aliases: ["mythological", "mythology", "mitoloji", "mitolojik", "legend", "epic", "destan"],
    domains: { music: 0.3, film: 0.8, book: 0.9, series: 0.7 },
  },
  {
    canonical: "Tarihsel",
    aliases: ["historical", "history", "tarihsel", "tarihi", "period drama", "costume drama"],
    domains: { music: 0.3, film: 0.9, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Western",
    aliases: ["western", "western dram", "kovboy", "cowboy", "frontier", "wild west"],
    domains: { music: 0.3, film: 0.9, book: 0.6, series: 0.7 },
  },
  {
    canonical: "Noir",
    aliases: ["noir", "film noir", "neo-noir", "dark", "shadow", "hard-boiled"],
    domains: { music: 0.4, film: 0.9, book: 0.7, series: 0.7 },
  },
  {
    canonical: "Gerilim",
    aliases: ["thriller", "gerilim", "suspense", "tension"],
    domains: { music: 0.3, film: 0.9, book: 0.8, series: 0.9 },
  },

  // ── Eylem ve çatışma ─────────────────────────────────────────────────────
  {
    canonical: "Suç",
    aliases: ["crime", "suç", "criminal", "heist", "soygun", "detective", "dedektif"],
    domains: { music: 0.4, film: 0.9, book: 0.8, series: 0.9 },
  },
  {
    canonical: "Kovalama",
    aliases: ["chase", "kovalama", "pursuit", "action", "aksiyon", "escape", "kaçış"],
    domains: { music: 0.3, film: 0.9, book: 0.5, series: 0.8 },
  },
  {
    canonical: "İntikam",
    aliases: ["revenge", "intikam", "vengeance", "retaliation", "payback"],
    domains: { music: 0.4, film: 0.9, book: 0.7, series: 0.8 },
  },
  {
    canonical: "Kurtuluş",
    aliases: ["redemption", "salvation", "kurtuluş", "kefaret", "second chance"],
    domains: { music: 0.5, film: 0.9, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Ahlaki İkilem",
    aliases: ["moral dilemma", "ethics", "ahlaki ikilem", "etik", "right vs wrong"],
    domains: { music: 0.2, film: 0.8, book: 0.9, series: 0.8 },
  },
  {
    canonical: "Savaş",
    aliases: ["war", "savaş", "battle", "conflict", "warfare", "military"],
    domains: { music: 0.4, film: 0.9, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Barış",
    aliases: ["peace", "barış", "reconciliation", "harmony", "uyum", "serenity"],
    domains: { music: 0.5, film: 0.6, book: 0.6, series: 0.4 },
  },
  {
    canonical: "Adalet",
    aliases: ["justice", "adalet", "injustice", "haksızlık", "fairness", "tribunal"],
    domains: { music: 0.3, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Hukuk",
    aliases: ["law", "hukuk", "court", "mahkeme", "legal", "lawyer", "avukat"],
    domains: { film: 0.7, book: 0.7, series: 0.8 },
  },
  {
    canonical: "Devrim",
    aliases: ["revolution", "devrim", "uprising", "revolt", "isyan", "overthrow"],
    domains: { music: 0.5, film: 0.8, book: 0.9, series: 0.7 },
  },
  {
    canonical: "Sürgün",
    aliases: ["exile", "sürgün", "displacement", "refugee", "göç", "migration", "diaspora"],
    domains: { music: 0.4, film: 0.7, book: 0.8, series: 0.6 },
  },

  // ── Coğrafya ve atmosfer ─────────────────────────────────────────────────
  {
    canonical: "Yolculuk",
    aliases: ["journey", "voyage", "yolculuk", "road trip", "odyssey", "quest"],
    domains: { music: 0.5, film: 0.8, book: 0.8, series: 0.7 },
  },
  {
    canonical: "Doğa",
    aliases: ["nature", "doğa", "wilderness", "landscape", "environment", "ecology"],
    domains: { music: 0.5, film: 0.7, book: 0.7, series: 0.5 },
  },
  {
    canonical: "Şehir",
    aliases: ["city", "urban", "şehir", "metropolis", "street", "sokak", "metropolitan"],
    domains: { music: 0.6, film: 0.8, book: 0.7, series: 0.7 },
  },
  {
    canonical: "Deniz",
    aliases: ["sea", "ocean", "deniz", "okyanus", "maritime", "naval", "sailor"],
    domains: { music: 0.4, film: 0.7, book: 0.6, series: 0.5 },
  },
  {
    canonical: "Dağ",
    aliases: ["mountain", "dağ", "alpine", "highland", "summit", "wilderness"],
    domains: { music: 0.3, film: 0.6, book: 0.5, series: 0.4 },
  },
  {
    canonical: "Çöl",
    aliases: ["desert", "çöl", "arid", "wasteland", "dryness", "sahara"],
    domains: { music: 0.3, film: 0.7, book: 0.6, series: 0.5 },
  },

  // ── Klaustrofobik ortam ──────────────────────────────────────────────────
  {
    canonical: "Klaustrofobik",
    aliases: ["claustrophobic", "claustrophobia", "klaustrofobik", "kapalı", "confined", "trapped"],
    domains: { film: 0.7, series: 0.6, book: 0.4 },
  },

  // ── Sanat ve kültür ──────────────────────────────────────────────────────
  {
    canonical: "Sanat",
    aliases: ["art", "sanat", "artistic", "painter", "ressam", "creativity", "yaratıcılık"],
    domains: { music: 0.4, film: 0.7, book: 0.7, series: 0.5 },
  },
  {
    canonical: "Müzik",
    aliases: ["music", "müzik", "musician", "müzisyen", "band", "concert", "konser"],
    domains: { music: 0.9, film: 0.7, book: 0.5, series: 0.6 },
  },
  {
    canonical: "Sağlık",
    aliases: ["health", "sağlık", "medical", "tıp", "hospital", "hastane", "illness", "hastalık"],
    domains: { film: 0.7, book: 0.6, series: 0.8 },
  },
  // -- 2026-05 -- Anahtar kelime mimarisi icin eklenen taglar
  {
    canonical: "Psikolojik Gerilim",
    aliases: ["psychological thriller", "psychological tension", "psikolojik gerilim", "mind games", "psychological horror"],
    domains: { film: 0.95, series: 0.9, book: 0.8 },
  },
  {
    canonical: "Uzay Operası",
    aliases: ["space opera", "uzay operası", "epic space", "galactic empire", "intergalactic"],
    domains: { film: 0.9, series: 0.85, book: 0.85 },
  },
  {
    canonical: "Hayatta Kalma",
    aliases: ["survival", "hayatta kalma", "post-apocalyptic survival", "wilderness survival", "struggle to survive"],
    domains: { film: 0.9, series: 0.85, book: 0.7 },
  },
  {
    canonical: "Kader",
    aliases: ["fate", "destiny", "kader", "predestination", "alın yazısı", "fated"],
    domains: { film: 0.85, series: 0.75, book: 0.85 },
  },
  {
    canonical: "Karmaşıklık",
    aliases: ["complexity", "karmaşıklık", "dense narrative", "layered storytelling", "intricate plot", "complex narrative"],
    domains: { film: 0.9, series: 0.85, book: 0.85 },
  },
  {
    canonical: "Görsellik Yoğunluğu",
    aliases: ["visual mastery", "görsellik yoğunluğu", "cinematography-driven", "visually stunning", "visual feast"],
    domains: { film: 0.95, series: 0.8 },
  },
  {
    canonical: "Anlatısal Derinlik",
    aliases: ["narrative depth", "anlatısal derinlik", "deep storytelling", "thematic depth", "profound narrative"],
    domains: { film: 0.9, series: 0.85, book: 0.9 },
  },
  {
    canonical: "Sessizlik",
    aliases: ["silence", "sessizlik", "slow cinema", "meditative", "contemplative", "minimal dialogue"],
    domains: { film: 0.9, series: 0.7, book: 0.5 },
  },
  {
    canonical: "Karakter Çalışması",
    aliases: ["character study", "karakter çalışması", "character-driven", "character portrait", "psychological portrait"],
    domains: { film: 0.9, series: 0.9, book: 0.9 },
  },
  {
    canonical: "Sistem Eleştirisi",
    aliases: ["system critique", "sistem eleştirisi", "institutional", "anti-establishment", "system criticism"],
    domains: { film: 0.85, series: 0.8, book: 0.9 },
  },
  {
    canonical: "Slow Burn",
    aliases: ["slow burn", "slow-burn", "gradual tension", "yavaş yanış", "yavaş tempo gerilim"],
    domains: { film: 0.85, series: 0.9, book: 0.7 },
  },
  {
    canonical: "Komplo",
    aliases: ["conspiracy", "komplo", "paranoia", "cover-up", "kumpas", "conspiracy thriller"],
    domains: { film: 0.85, series: 0.85, book: 0.7 },
  },
  {
    canonical: "Ahlaki Belirsizlik",
    aliases: ["moral ambiguity", "ahlaki belirsizlik", "gray morality", "morally gray", "antihero", "antihero protagonist"],
    domains: { film: 0.9, series: 0.9, book: 0.85 },
  },
  {
    canonical: "Yeraltı Dünyası",
    aliases: ["criminal underworld", "yeraltı dünyası", "mafia", "mafya", "organized crime", "gangster"],
    domains: { film: 0.9, series: 0.85, book: 0.7 },
  },
];

// ── Etiket eşleme fonksiyonları ───────────────────────────────────────────────

/** Ham etiketi kanonik evrensel etikete çevirir (bulunamazsa null döner) */
export function mapToUniversalTag(
  rawTag: string
): { canonical: string; weight: number } | null {
  const normalized = rawTag.toLowerCase().trim();
  if (!normalized) return null;

  for (const entry of UNIVERSAL_TAGS) {
    // Kanonik adın kendisiyle eşleşme
    if (entry.canonical.toLowerCase() === normalized) {
      // Tüm domain ağırlıklarının ortalamasını ağırlık olarak kullan
      const weights = Object.values(entry.domains);
      const avgWeight = weights.length > 0
        ? weights.reduce((a, b) => a + b, 0) / weights.length
        : 0.5;
      return { canonical: entry.canonical, weight: avgWeight };
    }

    // Alias ile eşleşme
    for (const alias of entry.aliases) {
      if (alias === normalized || normalized.includes(alias) || alias.includes(normalized)) {
        const weights = Object.values(entry.domains);
        const avgWeight = weights.length > 0
          ? weights.reduce((a, b) => a + b, 0) / weights.length
          : 0.5;
        return { canonical: entry.canonical, weight: avgWeight };
      }
    }
  }

  return null;
}

/**
 * Ham tag listesini evrensel kanonik etiketlere dönüştürür.
 * Tekrar eden kanonik adları tekilleştirir.
 * Eşleşemeyen ham etiketler düşürülür.
 */
export function mapTagsToUniversal(rawTags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of rawTags) {
    const mapped = mapToUniversalTag(raw);
    if (mapped && !seen.has(mapped.canonical)) {
      seen.add(mapped.canonical);
      result.push(mapped.canonical);
    }
  }

  return result;
}
