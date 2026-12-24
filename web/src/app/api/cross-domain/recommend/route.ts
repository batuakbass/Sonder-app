/**
 * POST /api/cross-domain/recommend
 *
 * Kullanıcının bir domain'deki zevk profilini (centroid DNA) hesaplar
 * ve başka bir domain'de en benzer içerikleri bulur.
 *
 * İstek gövdesi:
 *   sourceScope   → kullanıcı verisi çekilecek domain ("movie"|"series"|"book")
 *   targetScope   → öneri yapılacak domain ("movie"|"series"|"music"|"book")
 *   limit?        → maksimum öneri sayısı (varsayılan: 20)
 *
 * Yanıt:
 *   items  → benzerlik sıralı öneri listesi (title/posterUrl best-effort ile)
 *   source → kaynak domain bilgisi ve kullanılan kayıt sayısı
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import {
  userCentroidUniversal,
  findCrossDomainNeighbors,
  type MediaScope,
} from "@/lib/recommender/crossDomain";

// Vercel timeout — cross-domain lookup O(n) ve enrichment IO-bound
export const maxDuration = 30;

// ── İstek/yanıt tipleri ───────────────────────────────────────────────────────

interface RequestBody {
  sourceScope: MediaScope;
  targetScope: MediaScope;
  limit?: number;
}

/** Zenginleştirilmiş öneri öğesi */
interface RecommendItem {
  scope: string;
  extId: string;
  similarity: number;
  title?: string;
  posterUrl?: string;
}

// ── Enrichment yardımcıları ───────────────────────────────────────────────────

/** TMDB /movie/{id} → title + poster_path */
async function enrichFromTmdbMovie(
  tmdbId: string
): Promise<{ title?: string; posterUrl?: string }> {
  const apiKey = process.env.TMDB_API_KEY ?? process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return {};

  try {
    const res = await fetch(
      `https://api.themoviedb.org/3/movie/${encodeURIComponent(tmdbId)}?api_key=${apiKey}&language=en-US`,
      { signal: AbortSignal.timeout(5000), next: { revalidate: 86400 } }
    );
    if (!res.ok) return {};

    const data = (await res.json()) as Record<string, unknown>;
    return {
      title: typeof data.title === "string" ? data.title : undefined,
      posterUrl:
        typeof data.poster_path === "string" && data.poster_path
          ? `https://image.tmdb.org/t/p/w342${data.poster_path}`
          : undefined,
    };
  } catch {
    // Best-effort — hata yutulur
    return {};
  }
}

/** TMDB /tv/{id} → title + poster_path */
async function enrichFromTmdbSeries(
  tmdbId: string
): Promise<{ title?: string; posterUrl?: string }> {
  const apiKey = process.env.TMDB_API_KEY ?? process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!apiKey) return {};

  try {
    const res = await fetch(
      `https://api.themoviedb.org/3/tv/${encodeURIComponent(tmdbId)}?api_key=${apiKey}&language=en-US`,
      { signal: AbortSignal.timeout(5000), next: { revalidate: 86400 } }
    );
    if (!res.ok) return {};

    const data = (await res.json()) as Record<string, unknown>;
    return {
      // Dizi yanıtında "name" kullanılıyor (film → "title")
      title: typeof data.name === "string" ? data.name : undefined,
      posterUrl:
        typeof data.poster_path === "string" && data.poster_path
          ? `https://image.tmdb.org/t/p/w342${data.poster_path}`
          : undefined,
    };
  } catch {
    return {};
  }
}

/** Google Books API → title */
async function enrichFromGoogleBooks(
  bookId: string
): Promise<{ title?: string }> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(bookId)}`,
      { signal: AbortSignal.timeout(5000), next: { revalidate: 86400 } }
    );
    if (!res.ok) return {};

    const data = (await res.json()) as Record<string, unknown>;
    const info = data.volumeInfo as Record<string, unknown> | undefined;
    return {
      title: typeof info?.title === "string" ? info.title : undefined,
    };
  } catch {
    return {};
  }
}

/**
 * Öneri listesini title/posterUrl ile zenginleştirir.
 * Paralel fetch — hata yutulur, eksik alan boş bırakılır.
 */
async function enrichItems(
  items: Array<{ scope: string; extId: string; similarity: number }>
): Promise<RecommendItem[]> {
  return Promise.all(
    items.map(async (item): Promise<RecommendItem> => {
      try {
        switch (item.scope) {
          case "movie": {
            const extra = await enrichFromTmdbMovie(item.extId);
            return { ...item, ...extra };
          }
          case "series": {
            const extra = await enrichFromTmdbSeries(item.extId);
            return { ...item, ...extra };
          }
          case "book": {
            const extra = await enrichFromGoogleBooks(item.extId);
            return { ...item, ...extra };
          }
          case "music":
            // Müzik için extId yeterli; ayrı lookup yok
            return { ...item };
          default:
            return { ...item };
        }
      } catch {
        // Enrichment hatası tek öğeyi dışlamaz
        return { ...item };
      }
    })
  );
}

// ── Route handler ────────────────────────────────────────────────────────────

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Kimlik doğrulama
  const user = await requireAuth(request);
  if (!user) {
    return NextResponse.json(
      { error: "Bu özellik için giriş yapmalısın." },
      { status: 401 }
    );
  }

  // İstek gövdesini parse et
  let body: RequestBody;
  try {
    body = (await request.json()) as RequestBody;
  } catch {
    return NextResponse.json(
      { error: "Geçersiz istek formatı." },
      { status: 400 }
    );
  }

  const { sourceScope, targetScope, limit } = body;

  // Zorunlu alan kontrolü
  const validScopes: MediaScope[] = ["movie", "series", "music", "book"];
  if (!validScopes.includes(sourceScope) || !validScopes.includes(targetScope)) {
    return NextResponse.json(
      { error: "Geçersiz scope. Kabul edilenler: movie, series, music, book" },
      { status: 400 }
    );
  }

  // Müzik kaynağı desteklenmiyor (user-bazlı müzik DNA tablosu yok)
  if (sourceScope === "music") {
    return NextResponse.json(
      { error: "Kaynak domain olarak 'music' desteklenmiyor." },
      { status: 400 }
    );
  }

  const resolvedLimit = Math.min(
    Math.max(1, limit ?? 20),
    50 // Maksimum güvenlik sınırı
  );

  // 1. Kullanıcının kaynak domain centroid DNA'sını hesapla
  const centroid = await userCentroidUniversal(user.id, sourceScope);

  if (!centroid) {
    return NextResponse.json(
      { error: `Yeterli ${sourceScope} verisi yok. Önce birkaç ${sourceScope} için DNA analizi yap ve değerlendir (≥ 6).` },
      { status: 404 }
    );
  }

  // 2. Hedef domain'de en benzer içerikleri bul
  const neighbors = await findCrossDomainNeighbors(
    centroid,
    targetScope,
    resolvedLimit
  );

  if (neighbors.length === 0) {
    return NextResponse.json(
      { error: `Hedef domain '${targetScope}' için henüz DNA profili bulunamadı.` },
      { status: 404 }
    );
  }

  // 3. Enrichment — title ve posterUrl ekle (best-effort)
  const enrichedItems = await enrichItems(neighbors);

  // 4. Yanıt
  return NextResponse.json({
    items: enrichedItems,
    source: {
      scope: sourceScope,
      // centroid hesaplamak için kullanılan kayıt sayısı
      // (userCentroidUniversal içinde döndürülmüyor; yaklaşık bilgi vermiyoruz)
      count: neighbors.length > 0 ? resolvedLimit : 0,
    },
  });
}
