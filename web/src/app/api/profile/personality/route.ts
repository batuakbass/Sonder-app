/**
 * POST /api/profile/personality
 *
 * AI-generated personality analysis for the user's taste profile.
 * Cached 30 days. User can force-refresh via { refresh: true }.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { buildUserTasteProfile } from "@/lib/recommender/userTasteProfile";
import { callGemini } from "@/lib/gemini";
import { cacheGet, cacheSet } from "@/lib/cache/external";
import { checkAndIncrementQuota } from "@/lib/quota/perUser";

export const maxDuration = 30;

const CACHE_TTL = 30 * 86400; // 30 days in seconds

type PersonalityScope = "movies" | "series";

interface PersonalityCache {
  statement: string;
  generatedAt: string;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // 1. Auth
  const user = await requireAuth(request);
  if (!user) return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  const userId = user.id;

  // 2. Parse body
  let scope: PersonalityScope = "movies";
  let refresh = false;

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (body) {
      if (body.scope === "movies" || body.scope === "series") {
        scope = body.scope as PersonalityScope;
      }
      if (body.refresh === true) refresh = true;
    }
  } catch {
    // body parse error — use defaults
  }

  // 3. Cache lookup
  const cacheOpts = {
    source: "personality",
    key: `${userId}:${scope}`,
    ttlSeconds: CACHE_TTL,
  };

  if (!refresh) {
    const cached = await cacheGet<PersonalityCache>(cacheOpts);
    if (cached) {
      return NextResponse.json({
        statement: cached.statement,
        generatedAt: cached.generatedAt,
        cached: true,
      });
    }
  }

  // 4. Cache miss or refresh — generate fresh

  // 4a. Quota check
  const quota = await checkAndIncrementQuota(userId);
  if (!quota.allowed) {
    return NextResponse.json({ error: quota.reason ?? "Günlük limit doldu." }, { status: 429 });
  }

  // 4b. Build taste profile
  const tasteScope = scope === "movies" ? "movie" : "series";
  const profile = await buildUserTasteProfile(userId, tasteScope);

  // 4c. Not enough data — return fallback without caching
  if (profile.totalRated < 5) {
    return NextResponse.json({
      statement:
        "Kişilik analizi için en az 5 puanlı içerik gerekli. Daha fazla film/dizi puanladıkça profilin derinleşir.",
      generatedAt: new Date().toISOString(),
      cached: false,
    });
  }

  // 4d. Build Gemini prompt
  const dna = profile.dna as Record<string, number> | null;
  const dnaPacing = dna?.pacing ?? "?";
  const dnaMood = dna?.mood ?? "?";
  const dnaComplexity = dna?.complexity ?? "?";
  const dnaVisuality = dna?.visuality ?? "?";

  // Top 10 canonical themes by frequency
  const topThemes = Array.from(profile.userCanonicalTagFrequency.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10);

  // DNA değer yorumları — promptta açıklayıcı bağlam olarak kullanılır
  const dnaInterpretation = [
    typeof dna?.pacing === "number"
      ? `Tempo ${dnaPacing}/10 (${dna.pacing >= 7 ? "hızlı/akışkan" : dna.pacing <= 4 ? "yavaş/meditatif" : "dengeli ritim"})`
      : null,
    typeof dna?.mood === "number"
      ? `Ruh ${dnaMood}/10 (${dna.mood >= 7 ? "aydınlık/pozitif" : dna.mood <= 4 ? "karanlık/melankolik" : "nötr ton"})`
      : null,
    typeof dna?.complexity === "number"
      ? `Karmaşıklık ${dnaComplexity}/10 (${dna.complexity >= 7 ? "katmanlı/zorlayıcı" : dna.complexity <= 4 ? "doğrudan/sade" : "ortalama derinlik"})`
      : null,
    typeof dna?.visuality === "number"
      ? `Görsellik ${dnaVisuality}/10 (${dna.visuality >= 7 ? "sinematik/stilize" : dna.visuality <= 4 ? "minimalist/sade" : "ortalama görsellik"})`
      : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const prompt = `Sen psikolojik analizci ve sinema küratörüsün. Aşağıdaki kullanıcı profilinden onun nasıl bir izleyici olduğunu 6-7 akıcı Türkçe cümleyle çıkar.

DNA: ${dnaInterpretation || "henüz yetersiz"}

SEVDİĞİ KANONİK TEMALAR (frekans sıralı, top 10):
${topThemes.map(([t, f]) => "- " + t + " (×" + Math.round(f) + ")").join("\n")}

FAVORİ YÖNETMENLER: ${profile.topDirectors
    .slice(0, 4)
    .map((d) => d.name)
    .join(", ")}
FAVORİ OYUNCULAR: ${profile.topActors
    .slice(0, 4)
    .map((a) => a.name)
    .join(", ")}
EN BEĞENDİĞİ İÇERİKLER: ${profile.topRated
    .slice(0, 6)
    .map((r) => r.title)
    .join(", ")}

Çıktı KURALLAR:
- 6-7 cümle, akıcı bir Türkçe paragraf
- İlk 3-4 cümle: kullanıcının izleme kişiliği — tema, yönetmen, içerik bazlı somut gözlemler
- Son 2-3 cümle: DNA değerlerini DOĞRUDAN YORUMLA. Örnek:
   "Karmaşıklık 7.2 ve görsellik 6.5 değerleri, senin doğrudan anlatımdan çok katman ve atmosfer arayan bir izleyici olduğunu söylüyor."
   "Yüksek karmaşıklık + düşük tempo kombinasyonu, art-house ve slow cinema'ya açıksın demek."
- Klişe yasak ("melankoli seven biri" gibi düz cümleler kullanma)
- Spesifik gözlem yap: "Hem Tarkovsky'nin yavaş anlatısını hem Nolan'ın katmanlı yapılarını seviyorsun" gibi
- Sonu pozitif/öngörülü bitir: "Bu profille kesinlikle X tarzı yeni keşifler senin için doğru olacak"
- Markdown YAZMA. Sadece düz paragraf.`;

  // 4e. Call Gemini
  const apiKey = process.env.GEMINI_API_KEY ?? "";

  let statement: string;
  try {
    const raw = await callGemini(apiKey, prompt, {
      model: "flash",
      temperature: 0.7,
      maxOutputTokens: 1200,
      jsonMode: false,
      maxRetries: 2,
      thinkingBudget: 0,
    });
    // Strip markdown if present
    statement = raw
      .trim()
      .replace(/^```[\s\S]*?```$/gm, "")
      .replace(/\*\*/g, "")
      .replace(/\*/g, "")
      .replace(/^#+\s+/gm, "")
      .trim();
  } catch (err) {
    console.error("[personality] Gemini error:", err instanceof Error ? err.message : err);
    return NextResponse.json(
      { error: "AI yanıt vermiyor, sonra tekrar deneyin." },
      { status: 503 }
    );
  }

  // 4f. Cache and return
  const generatedAt = new Date().toISOString();
  await cacheSet<PersonalityCache>(cacheOpts, { statement, generatedAt });

  return NextResponse.json({ statement, generatedAt, cached: false });
}
