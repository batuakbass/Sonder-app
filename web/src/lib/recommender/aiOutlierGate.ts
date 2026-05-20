/**
 * aiOutlierGate.ts — 2026-05
 *
 * Kullanıcı bir veya daha fazla kanonik tema seçtiğinde devreye giren
 * yumuşak AI doğrulama katmanı. Her aday için Gemini Flash-lite'a tek
 * satırlık bir "bu film bu temalara gerçekten uyar mı?" sorusu sorar.
 *
 * Kullanım yeri: discoverPipeline.ts pre-scoring adımı (selectedThemes.length > 0 && candidates.length > 30 koşuluyla).
 * Sonuç skor formülünden adayı atmaz — sadece themeMatch sinyalini *= 0.3 ile cezalandırır.
 * Bu sayede AI yanlış çağırırsa diğer sinyaller (person, cf, embedding) hâlâ aday üzerinde söz sahibi olur.
 *
 * Cache: 24h, key = `outlier:${scope}:${extId}:${themesHash}`. Per-candidate cache → çoğu aday hit alır.
 *
 * Maliyet hesabı: 30-50 aday × ~50 token input/aday × Flash-lite ≈ $0.0004 per discover call. 24h cache → çoğu çağrıda bu maliyet 0.
 */

import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { aiConfig } from "@/lib/ai/router";
import { cacheGet, cacheSet } from "@/lib/cache/external";

export interface OutlierGateCandidate {
  extId: string;
  title: string;
  year?: number | string;
  overview?: string;
  genres?: string[];
  director?: string;
}

export interface OutlierGateInput {
  candidates: OutlierGateCandidate[];
  selectedThemes: string[];
  userDnaSummary: string;
  scope: "movie" | "series";
}

export interface OutlierGateResult {
  pass: boolean;
  reason: string;
}

/** Per-candidate cached result. */
interface CachedOutlierResult {
  pass: boolean;
  reason: string;
}

/** Hash selectedThemes → stable cache key chunk. */
function themesHash(themes: string[]): string {
  return [...themes].sort().join("|").toLowerCase().replace(/\s+/g, "_");
}

function buildPrompt(
  scope: "movie" | "series",
  selectedThemes: string[],
  userDnaSummary: string,
  toCheck: OutlierGateCandidate[],
): string {
  const label = scope === "movie" ? "film" : "dizi";
  const labelPl = scope === "movie" ? "FİLMLER" : "DİZİLER";

  const items = toCheck
    .map((c, i) => {
      const yearStr = c.year ? `(${c.year})` : "";
      const genres = c.genres?.slice(0, 3).join(", ") ?? "";
      const director = c.director ? ` | Yönetmen: ${c.director}` : "";
      const overview = c.overview ? ` | Özet: ${c.overview.slice(0, 180)}` : "";
      return `${i + 1}. extId=${c.extId} | "${c.title}" ${yearStr} | Tür: ${genres}${director}${overview}`;
    })
    .join("\n");

  return `Sen kıdemli bir sinema küratörüsün. Aşağıdaki ${toCheck.length} ${label} listesi var. Kullanıcı şu temaları seçti: [${selectedThemes.join(", ")}].

KULLANICININ DNA ÖZETİ:
${userDnaSummary}

Senin görevin: Her ${label} için, kullanıcının seçtiği temalara GERÇEKTEN uyup uymadığını değerlendir. Tema listesi spesifik — yüzeysel eşleşme yetmez. Örnek: Kullanıcı "Melankoli, Psikolojik Gerilim" seçtiyse, sadece thriller olan ama melankolik atmosferi olmayan bir film "no" olmalı. Eğer film TEMALARLA UYUMLU ise "yes", uyumsuz ise "no" de. Sadece çok belirgin uyumsuzlukları "no" ile işaretle — kararsız kaldığında "yes" de.

ANALİZ EDİLECEK ${labelPl}:
${items}

ÇIKTI FORMATI — sadece tek satır JSON, başka açıklama yok:
{"results":[{"extId":"<extId>","pass":true|false,"reason":"<8-15 kelime Türkçe gerekçe>"},...]}

KURALLAR:
- TAM ${toCheck.length} eleman olmalı, extId'ler input sırasını koru.
- "pass" true = temalara uyar, false = uyumsuz.
- Markdown, code block YAZMA.`;
}

/**
 * AI outlier gate — her aday için Gemini Flash ile tema uygunluğu kontrolü.
 * Cache'ten hit alanlar Gemini'ye gönderilmez. Sadece miss'ler için tek bir batch çağrı.
 * Best-effort: hata veya boş yanıt → tüm adaylar "pass" sayılır (gate sessizce devre dışı).
 */
export async function aiOutlierGate(
  input: OutlierGateInput,
): Promise<Map<string, OutlierGateResult>> {
  const result = new Map<string, OutlierGateResult>();

  if (input.selectedThemes.length === 0 || input.candidates.length === 0) {
    return result;
  }

  const geminiKey = process.env.GEMINI_API_KEY;
  if (!geminiKey) {
    // AI yok — gate devre dışı, tüm adaylar pass
    return result;
  }

  const hash = themesHash(input.selectedThemes);

  // 1. Cache hit'leri topla — miss'leri Gemini batch için hazırla
  const missList: OutlierGateCandidate[] = [];

  await Promise.all(
    input.candidates.map(async (cand) => {
      try {
        const cached = await cacheGet<CachedOutlierResult>({
          source: "ai-outlier-gate",
          key: `${input.scope}:${cand.extId}:${hash}`,
          ttlSeconds: 86400, // 24h
        });

        if (cached === null) {
          // Cache miss — Gemini batch'e ekle
          missList.push(cand);
        } else {
          result.set(cand.extId, { pass: cached.pass, reason: cached.reason });
        }
      } catch {
        // Cache hatası — Gemini batch'e ekle (best-effort)
        missList.push(cand);
      }
    }),
  );

  // 2. Tüm cache hit'liyse Gemini çağrısı atla
  if (missList.length === 0) {
    console.log(`[aiOutlierGate] all ${input.candidates.length} candidates served from cache`);
    return result;
  }

  // 3. Gemini batch çağrısı (miss'ler için)
  const cfg = aiConfig("outlier-validate");
  const prompt = buildPrompt(input.scope, input.selectedThemes, input.userDnaSummary, missList);

  try {
    const rawText = await callGemini(geminiKey, prompt, {
      model: cfg.model,
      temperature: cfg.temperature,
      maxOutputTokens: cfg.maxOutputTokens,
      maxRetries: cfg.maxRetries,
      jsonMode: cfg.jsonMode,
    });

    const parsed = parseGeminiJSON<{
      results: Array<{ extId: string; pass: boolean; reason: string }>;
    }>(rawText);

    if (!parsed || !Array.isArray(parsed.results)) {
      console.warn("[aiOutlierGate] parse failed — all miss candidates default to pass");
      return result;
    }

    const requestedSet = new Set(missList.map((c) => c.extId));

    for (const row of parsed.results) {
      if (typeof row.extId !== "string" || !requestedSet.has(row.extId)) continue;
      const pass = row.pass === true;
      const reason = typeof row.reason === "string" ? row.reason.slice(0, 200) : "";
      const outcome: OutlierGateResult = { pass, reason };
      result.set(row.extId, outcome);

      // Cache'e yaz (sadece pass=false negative değerler için de — re-evaluation maliyeti yüksek)
      try {
        await cacheSet<CachedOutlierResult>(
          {
            source: "ai-outlier-gate",
            key: `${input.scope}:${row.extId}:${hash}`,
            ttlSeconds: 86400,
          },
          outcome,
        );
      } catch {
        // cache yazma hatası önemsiz
      }
    }

    const rejected = Array.from(result.values()).filter((r) => !r.pass).length;
    console.log(
      `[aiOutlierGate] checked=${input.candidates.length} (cache hit=${input.candidates.length - missList.length}, gemini=${missList.length}) rejected=${rejected}`,
    );
  } catch (err) {
    console.warn(
      "[aiOutlierGate] Gemini call failed — miss candidates default to pass:",
      err instanceof Error ? err.message : err,
    );
  }

  return result;
}

/**
 * Yardımcı — UserTasteProfile DNA'sından küçük bir özet metin üret.
 * Gemini prompt'unda kullanılır.
 */
export function buildDnaSummary(dna: {
  pacing?: number;
  mood?: number;
  complexity?: number;
  visuality?: number;
  themes?: string[];
  atmosphere?: string[];
} | null): string {
  if (!dna) return "(DNA verisi yok)";
  const parts: string[] = [];
  if (typeof dna.pacing === "number") parts.push(`Tempo ${dna.pacing}/10`);
  if (typeof dna.mood === "number") parts.push(`Ruh hali ${dna.mood}/10`);
  if (typeof dna.complexity === "number") parts.push(`Karmaşa ${dna.complexity}/10`);
  if (typeof dna.visuality === "number") parts.push(`Görsellik ${dna.visuality}/10`);
  if (Array.isArray(dna.themes) && dna.themes.length > 0) parts.push(`Temalar: ${dna.themes.join(", ")}`);
  if (Array.isArray(dna.atmosphere) && dna.atmosphere.length > 0) parts.push(`Atmosfer: ${dna.atmosphere.join(", ")}`);
  return parts.join(" | ") || "(boş DNA)";
}
