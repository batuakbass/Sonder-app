/**
 * DNA Doğrulayıcı — FAZ 6.4
 *
 * AI'ın ürettiği DNA değerlerini sanity-check kurallarıyla doğrular.
 * Outlier tespiti yaparak multi-pass retry için sinyal üretir.
 */

export interface DnaValidationContext {
  title: string;
  genres?: string[];
  year?: number;
  voteAverage?: number;
}

export interface DnaValidationResult {
  valid: boolean;
  warnings: string[];
  /** İlk uyarı varsa outlier = true */
  outlier: boolean;
}

/** DNA'nın sayısal eksenleri */
interface NumericAxes {
  pacing: number;
  mood: number;
  complexity: number;
  visuality: number;
}

/** Film + Dizi ortak extended alanlar (opsiyonel) */
interface ExtendedAxes {
  atmosphere?: string[];
  themes?: string[];
  cinematography?: string[];
  dialogueDensity?: number;
  narrativeLinearity?: number;
  emotionalIntensity?: number;
  realismLevel?: number;
}

type MovieDna = NumericAxes & ExtendedAxes;
type SeriesDna = NumericAxes & ExtendedAxes;

/** Tek kural tanımı */
interface DnaRule {
  name: string;
  check: (dna: MovieDna, ctx: DnaValidationContext) => string | null;
}

// ─── Yardımcı fonksiyonlar ────────────────────────────────────────────────────

function hasGenre(ctx: DnaValidationContext, ...patterns: RegExp[]): boolean {
  if (!ctx.genres || ctx.genres.length === 0) return false;
  return patterns.some((pat) => ctx.genres!.some((g) => pat.test(g)));
}

function allAxesAbove(dna: NumericAxes, threshold: number): boolean {
  return (
    dna.pacing >= threshold &&
    dna.mood >= threshold &&
    dna.complexity >= threshold &&
    dna.visuality >= threshold
  );
}

// ─── Wave 7: Extended Axis Kuralları ─────────────────────────────────────────

const EXTENDED_DNA_RULES: DnaRule[] = [
  {
    name: "dialogue_low_complexity_mismatch",
    check(dna, _ctx) {
      if (
        dna.dialogueDensity !== undefined &&
        dna.dialogueDensity > 8 &&
        dna.complexity < 4
      ) {
        return `Yüksek diyalog yoğunluğu (${dna.dialogueDensity}) ile düşük complexity (${dna.complexity}) tutarsız — diyalog-ağırlıklı filmler genellikle daha karmaşık`;
      }
      return null;
    },
  },
  {
    name: "nonlinear_low_complexity",
    check(dna, _ctx) {
      if (
        dna.narrativeLinearity !== undefined &&
        dna.narrativeLinearity < 3 &&
        dna.complexity < 5
      ) {
        return `Doğrusal olmayan anlatı (narrativeLinearity=${dna.narrativeLinearity}) ile düşük complexity (${dna.complexity}) tutarsız — doğrusal olmayan filmler genellikle daha karmaşık`;
      }
      return null;
    },
  },
  {
    name: "realism_genre_mismatch",
    check(dna, ctx) {
      if (
        dna.realismLevel !== undefined &&
        dna.realismLevel > 7 &&
        hasGenre(ctx, /fantasy/i, /fantastik/i, /sci-fi/i, /bilim kurgu/i)
      ) {
        return `Yüksek gerçekçilik seviyesi (${dna.realismLevel}) fantastik/sci-fi türüyle tutarsız`;
      }
      return null;
    },
  },
];

// ─── Film Kuralları ────────────────────────────────────────────────────────────

export const MOVIE_DNA_RULES: DnaRule[] = [
  {
    name: "marvel_high_complexity",
    check(dna, ctx) {
      const isMarvel =
        ctx.title.toLowerCase().includes("marvel") ||
        hasGenre(ctx, /superhero/i, /comic/i);
      if (isMarvel && dna.complexity > 8) {
        return `Marvel/süper kahraman eserine yüksek complexity (${dna.complexity}) atandı — outlier`;
      }
      return null;
    },
  },
  {
    name: "action_low_visuality",
    check(dna, ctx) {
      if (hasGenre(ctx, /aksiyon/i, /action/i) && dna.visuality < 4) {
        return `Aksiyon filmine düşük visuality (${dna.visuality}) atandı`;
      }
      return null;
    },
  },
  {
    name: "romcom_high_complexity",
    check(dna, ctx) {
      const isRomcom =
        hasGenre(ctx, /romance/i, /romantik/i) &&
        hasGenre(ctx, /comedy/i, /komedi/i);
      if (isRomcom && dna.complexity > 7) {
        return `Romantik komedi'ye yüksek complexity (${dna.complexity}) atandı`;
      }
      return null;
    },
  },
  {
    name: "all_axes_max",
    check(dna) {
      if (allAxesAbove(dna, 9)) {
        return "Tüm sayısal eksenler maksimum (≥9) — olası kalibrasyonsuz DNA";
      }
      return null;
    },
  },
  {
    name: "empty_tag_sets",
    check(dna) {
      const atmosphereEmpty =
        !dna.atmosphere || dna.atmosphere.length === 0;
      const themesEmpty = !dna.themes || dna.themes.length === 0;
      if (atmosphereEmpty && themesEmpty) {
        return "atmosphere ve themes her ikisi de boş — DNA eksik";
      }
      return null;
    },
  },
  {
    name: "high_rated_low_complexity",
    check(dna, ctx) {
      if (
        ctx.voteAverage !== undefined &&
        ctx.voteAverage > 8 &&
        dna.complexity < 4
      ) {
        return `Yüksek puanlı esere (${ctx.voteAverage}) çok düşük complexity (${dna.complexity}) atandı`;
      }
      return null;
    },
  },
  ...EXTENDED_DNA_RULES,
];

// ─── Dizi Kuralları (Film kurallarını miras alır, dizi-özel ekler) ─────────────

export const SERIES_DNA_RULES: DnaRule[] = [
  ...MOVIE_DNA_RULES,
  {
    name: "sitcom_high_complexity",
    check(dna, ctx) {
      const isSitcom = hasGenre(ctx, /sitcom/i, /family/i, /kids/i);
      if (isSitcom && dna.complexity > 7) {
        return `Sitcom/çocuk dizisine yüksek complexity (${dna.complexity}) atandı`;
      }
      return null;
    },
  },
  {
    name: "documentary_low_pacing",
    check(dna, ctx) {
      const isDoc = hasGenre(ctx, /documentary/i, /belgesel/i);
      if (isDoc && dna.pacing > 8) {
        return `Belgesel'e yüksek pacing (${dna.pacing}) atandı`;
      }
      return null;
    },
  },
];

// ─── Doğrulama fonksiyonları ───────────────────────────────────────────────────

/**
 * Film DNA'sını sanity-check kurallarıyla doğrular.
 */
export function validateMovieDna(
  dna: MovieDna,
  ctx: DnaValidationContext
): DnaValidationResult {
  const warnings: string[] = [];

  for (const rule of MOVIE_DNA_RULES) {
    const msg = rule.check(dna, ctx);
    if (msg !== null) {
      warnings.push(msg);
    }
  }

  return {
    valid: warnings.length === 0,
    warnings,
    outlier: warnings.length >= 1,
  };
}

/**
 * Dizi DNA'sını sanity-check kurallarıyla doğrular.
 */
export function validateSeriesDna(
  dna: SeriesDna,
  ctx: DnaValidationContext
): DnaValidationResult {
  const warnings: string[] = [];

  for (const rule of SERIES_DNA_RULES) {
    const msg = rule.check(dna, ctx);
    if (msg !== null) {
      warnings.push(msg);
    }
  }

  return {
    valid: warnings.length === 0,
    warnings,
    outlier: warnings.length >= 1,
  };
}
