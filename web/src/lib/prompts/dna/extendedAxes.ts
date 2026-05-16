/**
 * Opsiyonel Genişletilmiş DNA Eksenleri — FAZ 6.1
 *
 * Bu eksenler AI prompt'una eklenir; eserle alakalıysa doldurulur,
 * alakasızsa atlanır. Tüm değerler 0-10 arasıdır.
 */

/**
 * Prompt snippet — DNA analiz prompt'larının sonuna eklenir.
 * Türkçe UI, örnek referanslarla kalibre edilmiş.
 */
export const EXTENDED_DNA_AXES_PROMPT = `
EKSTRA OPSİYONEL EKSENLER (eserle alakalıysa doldur, yoksa atla):
- dialogueDensity (0-10): konuşma yoğunluğu. Mad Max: Fury Road = 0, Before Sunrise = 10.
- narrativeLinearity (0-10): hikaye düzeni. Memento = 0, Forrest Gump = 10.
- emotionalIntensity (0-10): duygusal yoğunluk. Wes Anderson filmleri = 3, Requiem for a Dream = 10.
- realismLevel (0-10): gerçekçilik. LOTR = 0, Boyhood = 10.
JSON çıktısına opsiyonel olarak ekle; emin değilsen ilgili alanı koyma.
`.trim();

/**
 * Opsiyonel genişletilmiş DNA alanları.
 * Her biri 0-10 arasında sayısal değer.
 */
export interface ExtendedDnaFields {
  /** Konuşma yoğunluğu (0=suskun, 10=çok diyalog) */
  dialogueDensity?: number;
  /** Hikaye kronolojisi (0=doğrusal değil, 10=tamamen doğrusal) */
  narrativeLinearity?: number;
  /** Duygusal yoğunluk (0=soğuk/mesafeli, 10=yıkıcı derecede yoğun) */
  emotionalIntensity?: number;
  /** Gerçekçilik düzeyi (0=tamamen fantastik, 10=saf gerçekçi) */
  realismLevel?: number;
}

/** Klamp: değeri [min, max] aralığına sıkıştır. */
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Ham AI çıktısından opsiyonel extended alanları güvenli şekilde okur,
 * 0-10 aralığına klamplar ve mevcut DNA objesine birleştirir.
 *
 * @param dna  - Mevcut DNA objesi (extended olmayan)
 * @param raw  - AI'dan gelen ham JSON (unknown tipinde)
 * @returns    - Genişletilmiş DNA (opsiyonel alanlar eklenmiş)
 */
export function extendDnaWithOptional<T extends object>(
  dna: T,
  raw: unknown
): T & ExtendedDnaFields {
  if (!raw || typeof raw !== "object") {
    return { ...dna } as T & ExtendedDnaFields;
  }

  const obj = raw as Record<string, unknown>;
  const extended: ExtendedDnaFields = {};

  const fields: Array<keyof ExtendedDnaFields> = [
    "dialogueDensity",
    "narrativeLinearity",
    "emotionalIntensity",
    "realismLevel",
  ];

  for (const field of fields) {
    const val = obj[field];
    if (val !== undefined && val !== null) {
      const num = Number(val);
      if (!Number.isNaN(num)) {
        extended[field] = clamp(num, 0, 10);
      }
    }
  }

  return { ...dna, ...extended };
}
