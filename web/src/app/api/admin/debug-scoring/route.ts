/**
 * DEBUG: scoreBreakdown bug'ını teşhis için runtime helper test.
 * GET /api/admin/debug-scoring?tmdbId=27205
 *
 * discoverPipeline.ts'in kullandığı tüm helper'ları aynı şekilde çağırıp
 * ham çıktıları döner — bug hangi step'te?
 */
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getUserCentroid } from "@/lib/cache/embeddings";
import { getEmbeddingsBatch } from "@/lib/embeddings/store";
import { getUserTopPersons } from "@/lib/recommender/personSignature";
import { getMovieCredits } from "@/lib/external/tmdb";
import { cosineSimilarity } from "@/lib/recommender/cosine";

export async function GET(req: NextRequest): Promise<NextResponse> {
  const user = await requireAuth(req);
  if (!user?.id) return NextResponse.json({ error: "auth required" }, { status: 401 });

  const url = new URL(req.url);
  const tmdbId = url.searchParams.get("tmdbId") ?? "27205";
  const scope = (url.searchParams.get("scope") as "movie" | "series") ?? "movie";

  const out: Record<string, unknown> = {
    userId: user.id,
    scope,
    tmdbId,
    steps: {},
  };
  const steps = out.steps as Record<string, unknown>;

  // STEP 1: getUserCentroid
  try {
    const t0 = Date.now();
    const centroid = await getUserCentroid(user.id, scope);
    steps.centroid = {
      duration_ms: Date.now() - t0,
      found: !!centroid,
      dim: centroid?.embedding?.length ?? 0,
      sourceCount: centroid?.sourceCount ?? 0,
      first3: centroid?.embedding?.slice(0, 3),
    };

    // STEP 2: getEmbeddingsBatch for this single candidate
    const t1 = Date.now();
    const embMap = await getEmbeddingsBatch(scope, [tmdbId]);
    const candEmb = embMap.get(tmdbId);
    steps.candidateEmbedding = {
      duration_ms: Date.now() - t1,
      mapSize: embMap.size,
      found: !!candEmb,
      dim: candEmb?.length ?? 0,
      first3: candEmb?.slice(0, 3),
    };

    // STEP 2b: cosine
    if (centroid && candEmb && centroid.embedding.length === candEmb.length) {
      const cos = cosineSimilarity(centroid.embedding, candEmb);
      const normalized = Math.max(0, Math.min(1, (cos + 1) / 2));
      const expectedEmbedding = 0.22 * normalized;
      steps.cosineEmbedding = {
        cosine: cos,
        normalized: normalized,
        expectedScoreContribution: expectedEmbedding,
        weight: 0.22,
      };
    } else {
      steps.cosineEmbedding = {
        error: !centroid ? "centroid null" : !candEmb ? "candEmb null" : "dim mismatch",
        centroidDim: centroid?.embedding?.length,
        candEmbDim: candEmb?.length,
      };
    }

    // STEP 3: getUserTopPersons
    const t2 = Date.now();
    const persons = await getUserTopPersons(user.id, "director", 5);
    steps.topPersons = {
      duration_ms: Date.now() - t2,
      count: persons.length,
      sample: persons.slice(0, 3).map((p) => ({ ext_id: p.extId, score: p.affinityScore, count: p.interactionCount })),
    };

    // STEP 4: getMovieCredits for candidate → director
    const t3 = Date.now();
    const credits = await getMovieCredits(Number(tmdbId));
    steps.candidateCredits = {
      duration_ms: Date.now() - t3,
      director: credits.director,
      cast: credits.cast?.slice(0, 3),
    };

    // STEP 4b: person signature match
    const directorId = credits.director?.id;
    if (directorId) {
      const affinity = persons.find((p) => p.extId === String(directorId));
      steps.personMatch = {
        candidateDirectorId: String(directorId),
        affinityFound: !!affinity,
        affinityScore: affinity?.affinityScore ?? null,
        topPersonsIds: persons.map((p) => p.extId),
      };
    } else {
      steps.personMatch = { error: "no director from TMDB credits" };
    }

    // STEP 5: profile_cache (decadeMatch)
    const sb = getSupabaseAdmin();
    if (sb) {
      const t5 = Date.now();
      const { data: profileCache } = await sb
        .from("user_profile_cache")
        .select("letterboxd_stats")
        .eq("user_id", user.id)
        .eq("scope", scope === "series" ? "series" : "movies")
        .maybeSingle();
      const stats = profileCache?.letterboxd_stats as Record<string, unknown> | null | undefined;
      steps.decadeDist = {
        duration_ms: Date.now() - t5,
        cacheFound: !!profileCache,
        statsFound: !!stats,
        decadeDistribution: stats?.["decadeDistribution"] ?? null,
      };
    }

    // STEP 6: items table for candidate
    if (sb) {
      const { data: candRow } = await sb
        .from("movies")
        .select("user_id, title, rating, genres, release_date, imdb_rating, tmdb_vote_average")
        .eq("tmdb_id", Number(tmdbId))
        .limit(5);
      steps.candidateInDb = {
        rowsFound: candRow?.length ?? 0,
        sampleTitles: candRow?.map((r) => `${r.title} (rating=${r.rating} user=${String(r.user_id).slice(0, 8)})`),
      };
    }
  } catch (err) {
    steps.error = (err as Error).message;
  }

  out.summary = {
    centroidOk: !!(steps.centroid as { found?: boolean })?.found,
    embeddingOk: !!(steps.candidateEmbedding as { found?: boolean })?.found,
    cosineExpected: (steps.cosineEmbedding as { expectedScoreContribution?: number })?.expectedScoreContribution ?? 0,
    personMatchOk: !!(steps.personMatch as { affinityFound?: boolean })?.affinityFound,
    decadeDistOk: !!(steps.decadeDist as { decadeDistribution?: unknown })?.decadeDistribution,
  };

  return NextResponse.json(out, { status: 200 });
}
