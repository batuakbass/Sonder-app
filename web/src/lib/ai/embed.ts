/**
 * FAZ 5.1 — Gemini embedding wrapper.
 * W20-fix: text-embedding-004 deprecated → gemini-embedding-001 (768-dim compat).
 * Ücretsiz tier, 768-dim. pgvector ile entegre.
 *
 * Hata yönetimi: tüm fonksiyonlar null/[] döner, throw etmez.
 * Rate-limit: 1 retry (jitter 1-2s).
 */

const EMBED_MODEL = "gemini-embedding-001";
const EMBED_URL = `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:embedContent`;
const FETCH_TIMEOUT_MS = 8000;
const OUTPUT_DIMENSIONALITY = 768; // Mevcut centroid ve embedding'lerle uyumlu

interface EmbedContentResponse {
  embedding?: { values?: number[] };
  error?: { message?: string };
}

function jitterMs(base: number): number {
  return base + Math.round(Math.random() * 1000);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Tek text için 768-dim embedding üret. Başarısızlıkta null.
 * Boş veya çok uzun input → null (max 8000 karakter güvenli sınır).
 */
export async function embedText(text: string): Promise<number[] | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn("[embed] GEMINI_API_KEY missing");
    return null;
  }

  const trimmed = text.trim();
  if (!trimmed) return null;
  const safeText = trimmed.length > 8000 ? trimmed.slice(0, 8000) : trimmed;

  const body = JSON.stringify({
    model: `models/${EMBED_MODEL}`,
    content: { parts: [{ text: safeText }] },
    taskType: "SEMANTIC_SIMILARITY",
    outputDimensionality: OUTPUT_DIMENSIONALITY,
  });

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${EMBED_URL}?key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (res.ok) {
        const data = (await res.json()) as EmbedContentResponse;
        const values = data.embedding?.values;
        if (Array.isArray(values) && values.length > 0) return values;
        return null;
      }

      // 429 veya 503 → 1 retry
      if (attempt === 1 && (res.status === 429 || res.status === 503)) {
        await sleep(jitterMs(1000));
        continue;
      }

      // Diğer hatalarda null
      const errData = (await res.json().catch(() => ({}))) as EmbedContentResponse;
      console.warn(
        `[embed] ${res.status} ${errData.error?.message?.slice(0, 100) ?? ""}`,
      );
      return null;
    } catch (err) {
      if (attempt === 1) {
        await sleep(jitterMs(1000));
        continue;
      }
      console.warn("[embed] network error:", err);
      return null;
    }
  }
  return null;
}

/**
 * Toplu embed (paralel, max 5 concurrent).
 * Sonuç dizisi input ile aynı sıraya gelir; başarısız olanlar null.
 */
export async function embedTexts(texts: string[]): Promise<(number[] | null)[]> {
  const results: (number[] | null)[] = new Array(texts.length).fill(null);
  const CONCURRENCY = 5;
  let cursor = 0;

  async function worker(): Promise<void> {
    while (cursor < texts.length) {
      const i = cursor++;
      results[i] = await embedText(texts[i]);
    }
  }

  const workers: Promise<void>[] = [];
  for (let i = 0; i < Math.min(CONCURRENCY, texts.length); i++) {
    workers.push(worker());
  }
  await Promise.all(workers);
  return results;
}
