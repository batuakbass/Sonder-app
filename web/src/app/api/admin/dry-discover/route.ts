/**
 * Discover'ın AYNI kodunu (rankDiscoverCandidates) çağıran kapalı devre test.
 * GET /api/admin/dry-discover?tmdbId=27205&tmdbId=238&tmdbId=489
 *
 * Aynı pipeline → ama belirli candidate'lar zorlanır → scoreBreakdown'ı raw döner.
 * Bug runtime'da ise burada görürüz.
 */
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { rankDiscoverCandidates, type DiscoverCandidate } from "@/lib/recommender/discoverPipeline";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const user = await requireAuth(req);
  if (!user?.id) return NextResponse.json({ error: "auth" }, { status: 401 });

  const url = new URL(req.url);
  const tmdbIds = url.searchParams.getAll("tmdbId");
  if (tmdbIds.length === 0) {
    return NextResponse.json({ error: "tmdbId required (1+)" }, { status: 400 });
  }

  // Fake candidate list — minimal shape (rankDiscoverCandidates'in beklediği)
  const candidates: DiscoverCandidate[] = tmdbIds.map((id, idx) => ({
    item: { tmdbId: Number(id), title: `Test#${id}` } as unknown as Record<string, unknown>,
    extId: String(id),
    source: "external" as const,
    externalRank: idx,
    qualityBoost: 0.5,
  }));

  const before = Date.now();
  const ranked = await rankDiscoverCandidates(candidates, {
    userId: user.id,
    scope: "movie",
    userHistoryExtIds: [],
    variant: "hybrid_full",
    finalSize: tmdbIds.length,
    explorationCount: 0,
  });
  const duration = Date.now() - before;

  return NextResponse.json({
    userId: user.id,
    duration_ms: duration,
    candidates_count: tmdbIds.length,
    results: ranked.map((c) => ({
      extId: c.extId,
      source: c.source,
      scoreBreakdown: c.scoreBreakdown ?? null,
    })),
    diagnosis: {
      anyEmbeddingNonZero: ranked.some((c) => (c.scoreBreakdown?.embedding ?? 0) > 0),
      anyPersonNonZero: ranked.some((c) => (c.scoreBreakdown?.person ?? 0) > 0),
      anyDecadeNonZero: ranked.some((c) => (c.scoreBreakdown?.decadeMatch ?? 0) > 0),
    },
  });
}
