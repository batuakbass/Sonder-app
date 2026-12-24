import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { callGemini, parseGeminiJSON } from "@/lib/gemini";
import { checkAndIncrementQuota } from "@/lib/quota/perUser";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { computeFavoritesCentroid } from "@/lib/profile/favorites";
import { computeDnaCompatibility } from "@/lib/profile/dnaCompatibility";

export const maxDuration = 60;

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";

// ── Types ─────────────────────────────────────────────────────────────────────

interface GeminiRecommendation {
  title: string;
  year: string;
  reason: string;
}

interface GeminiResponse {
  recommendations: GeminiRecommendation[];
}

interface ResolvedItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
  vote_average: number;
  vote_count: number;
  /** Faz 2: DNA-tabanlı uyum (DNA cache'te varsa). */
  compatibility?: number;
}

interface TmdbSearchResult {
  id: number;
  title?: string;
  name?: string;
  poster_path: string | null;
  release_date?: string;
  first_air_date?: string;
  overview: string;
  vote_average: number;
  vote_count: number;
}

// ── Direct Gemini Pro call (bypasses model-type enum restriction) ─────────────
async function callGeminiPro(
  apiKey: string,
  prompt: string
): Promise<string> {
  const modelId = "gemini-2.5-pro";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${apiKey}`;

  const body = JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.7,
      maxOutputTokens: 8192,
      responseMimeType: "application/json",
    },
  });

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    signal: AbortSignal.timeout(50000),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    const msg = (errData as { error?: { message?: string } })?.error?.message ?? "";
    throw new Error(`GEMINI_PRO_${res.status}: ${msg.slice(0, 120)}`);
  }

  const data = await res.json() as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  if (!text.trim()) throw new Error("GEMINI_PRO_EMPTY_RESPONSE");
  return text;
}

// ── TMDB search (single title) ────────────────────────────────────────────────
async function searchTmdb(
  title: string,
  year: string,
  scope: "movies" | "series",
  apiKey: string
): Promise<TmdbSearchResult | null> {
  const endpoint = scope === "movies" ? "/search/movie" : "/search/tv";
  const params = new URLSearchParams({
    api_key: apiKey,
    query: title,
    language: "tr-TR",
    include_adult: "false",
  });
  if (year && year.match(/^\d{4}$/)) {
    params.set(scope === "movies" ? "year" : "first_air_date_year", year);
  }

  const url = `${TMDB_BASE}${endpoint}?${params.toString()}`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const data = await res.json() as { results?: TmdbSearchResult[] };
    const results = data.results ?? [];
    return results[0] ?? null;
  } catch {
    return null;
  }
}

// ── Concurrent TMDB resolve in chunks of 5 ────────────────────────────────────
async function resolveRecommendations(
  recs: GeminiRecommendation[],
  scope: "movies" | "series",
  tmdbKey: string,
  excludedTmdbIds: Set<number>
): Promise<ResolvedItem[]> {
  const results: ResolvedItem[] = [];
  const chunkSize = 5;

  for (let i = 0; i < recs.length; i += chunkSize) {
    const chunk = recs.slice(i, i + chunkSize);
    const chunkResults = await Promise.all(
      chunk.map(async (rec) => {
        const hit = await searchTmdb(rec.title, rec.year, scope, tmdbKey);
        if (!hit) return null;
        if (!hit.poster_path) return null;
        if (hit.vote_average < 5.5) return null;
        if (hit.vote_count < 20) return null;
        if (excludedTmdbIds.has(hit.id)) return null;

        const releaseDate = hit.release_date ?? hit.first_air_date ?? "";
        const year = releaseDate.slice(0, 4) || rec.year;

        return {
          tmdbId: hit.id,
          title: hit.title ?? hit.name ?? rec.title,
          posterUrl: `${TMDB_IMG}${hit.poster_path}`,
          year,
          overview: hit.overview ?? "",
          reason: rec.reason,
          vote_average: hit.vote_average,
          vote_count: hit.vote_count,
        } satisfies ResolvedItem;
      })
    );

    for (const item of chunkResults) {
      if (item) results.push(item);
    }
  }

  return results.slice(0, 15);
}

// ── POST /api/ai-direct/recommend ─────────────────────────────────────────────
export async function POST(request: NextRequest): Promise<NextResponse> {
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json({ error: "Bu özellik için giriş yapmalısın." }, { status: 401 });
  }

  // Parse body
  let body: { scope?: string; prompt?: string; deepMode?: boolean };
  try {
    body = await request.json() as typeof body;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek gövdesi." }, { status: 400 });
  }

  const scope: "movies" | "series" =
    body.scope === "series" ? "series" : "movies";
  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  const deepMode = body.deepMode === true;

  // Prompt validation
  if (prompt.length < 50) {
    return NextResponse.json(
      { error: "Prompt çok kısa (min 50 karakter)." },
      { status: 400 }
    );
  }
  if (prompt.length > 8000) {
    return NextResponse.json(
      { error: "Prompt çok uzun (max 8000 karakter)." },
      { status: 400 }
    );
  }

  // API keys
  const geminiKey = process.env.GEMINI_API_KEY ?? "";
  const tmdbKey =
    process.env.TMDB_API_KEY ??
    process.env.NEXT_PUBLIC_TMDB_API_KEY ??
    "";

  if (!geminiKey) {
    return NextResponse.json({ error: "AI servisi yapılandırılmamış." }, { status: 503 });
  }

  // Quota check
  const unitCount = deepMode ? 5 : 1;
  for (let i = 0; i < unitCount; i++) {
    const q = await checkAndIncrementQuota(user.id);
    if (!q.allowed) {
      return NextResponse.json({ error: q.reason }, { status: 429 });
    }
  }

  // Fetch user library to exclude already-added items
  const excludedTmdbIds = new Set<number>();
  const sb = getSupabaseAdmin();
  if (sb) {
    try {
      const tableName = scope === "movies" ? "movies" : "series";
      const { data: libraryItems } = await sb
        .from(tableName)
        .select("tmdb_id")
        .eq("user_id", user.id);
      if (libraryItems) {
        for (const row of libraryItems) {
          const id = typeof row.tmdb_id === "number" ? row.tmdb_id : parseInt(String(row.tmdb_id), 10);
          if (!isNaN(id)) excludedTmdbIds.add(id);
        }
      }
    } catch (err) {
      console.warn("[ai-direct/recommend] library fetch error:", err instanceof Error ? err.message : err);
    }
  }

  // Gemini call
  let rawText: string;
  const modelUsed = deepMode ? "gemini-2.5-pro" : "gemini-2.5-flash";

  try {
    if (deepMode) {
      rawText = await callGeminiPro(geminiKey, prompt);
    } else {
      rawText = await callGemini(geminiKey, prompt, {
        model: "flash",
        temperature: 0.7,
        maxOutputTokens: 8192,
        jsonMode: true,
        maxRetries: 2,
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[ai-direct/recommend] Gemini error:", msg);

    // More informative error messages based on error type
    let userMsg = "AI yanıt vermiyor. Lütfen birkaç dakika sonra tekrar deneyin.";
    if (msg.includes("RATE_LIMIT") || msg.includes("429")) {
      userMsg = "AI servisi şu an yoğun. Lütfen 30 saniye sonra tekrar deneyin.";
    } else if (msg.includes("QUOTA")) {
      userMsg = "AI kullanım kotası doldu. Lütfen daha sonra tekrar deneyin.";
    } else if (msg.includes("CIRCUIT_OPEN")) {
      userMsg = "AI servisi geçici olarak devre dışı. 1 dakika sonra tekrar deneyin.";
    } else if (msg.includes("MAX_TOKENS")) {
      userMsg = "AI cevabı tokenleri tüketti. Daha kısa bir prompt deneyin veya 'Derin Mod'a alıp tekrar deneyin.";
    } else if (msg.includes("EMPTY_RESPONSE")) {
      userMsg = "AI boş cevap döndü. Promptunuzu biraz daha açıklayıcı yazıp tekrar deneyin.";
    } else if (msg.includes("NETWORK") || msg.includes("TIMEOUT") || msg.includes("timeout")) {
      userMsg = "AI yanıt süresi aşıldı. Lütfen tekrar deneyin.";
    }

    return NextResponse.json(
      { error: userMsg },
      { status: 503 }
    );
  }

  // Parse JSON
  const parsed = parseGeminiJSON<GeminiResponse>(rawText);
  if (!parsed || !Array.isArray(parsed.recommendations)) {
    console.error("[ai-direct/recommend] JSON parse failed. Raw:", rawText.slice(0, 300));
    return NextResponse.json(
      { error: "AI yanıtı işlenemedi. Tekrar deneyin." },
      { status: 503 }
    );
  }

  const recs = parsed.recommendations.filter(
    (r) => typeof r.title === "string" && r.title.trim().length > 0
  );

  // TMDB resolve
  const items = await resolveRecommendations(recs, scope, tmdbKey, excludedTmdbIds);

  // Faz 2 — DNA-tabanlı uyum (DNA cache'te olanlar için; on-demand analiz YOK).
  if (sb && items.length > 0) {
    try {
      const [favResult, radarRow, dnaRows] = await Promise.all([
        computeFavoritesCentroid(user.id, scope).catch(() => null),
        sb.from("user_profile_cache").select("radar_axes").eq("user_id", user.id).eq("scope", scope).maybeSingle(),
        sb
          .from("dna_profiles")
          .select("external_id, dna")
          .eq("media_type", scope === "movies" ? "movie" : "series")
          .in("external_id", items.map((it) => String(it.tmdbId))),
      ]);

      const radar = (radarRow.data?.radar_axes as Record<string, number> | null) ?? null;
      const favCentroid = (favResult?.centroid as Record<string, number> | undefined) ?? null;
      if (radar || favCentroid) {
        const dnaByExt = new Map<string, Record<string, number>>();
        for (const row of (dnaRows.data ?? []) as Array<{ external_id: string; dna: Record<string, number> | null }>) {
          if (row.dna && typeof row.dna === "object") dnaByExt.set(row.external_id, row.dna);
        }
        for (const it of items) {
          const dna = dnaByExt.get(String(it.tmdbId));
          if (!dna) continue;
          const compat = computeDnaCompatibility(dna, radar, favCentroid);
          if (compat) it.compatibility = compat.score;
        }
      }
    } catch (err) {
      console.warn("[ai-direct/recommend] compatibility hesap hatası:", err instanceof Error ? err.message : err);
    }
  }

  return NextResponse.json({
    items,
    modelUsed,
    unitsUsed: unitCount,
  });
}
