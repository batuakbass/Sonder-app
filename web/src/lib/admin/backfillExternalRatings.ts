/**
 * Wave 16 — Shared backfill external ratings core.
 *
 * Extracted from web/src/app/api/admin/backfill-external-ratings/route.ts.
 * The admin route handler still owns HTTP auth/admin-email check; this
 * module owns the TMDB + OMDb fetch + DB update logic.
 *
 * Used by:
 *   - /api/admin/backfill-external-ratings (admin HTTP endpoint)
 *   - libraryEnrichment Inngest function (step "backfill-external")
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getOmdbBySearch } from "@/lib/external/omdb";
import { getMdbMediaInfo } from "@/lib/external/mdblist";

const TMDB_BASE = "https://api.themoviedb.org/3";

interface TmdbDetail {
  vote_average?: number;
  genres?: { name: string }[];
  release_date?: string;
  first_air_date?: string;
}

async function fetchTmdbDetail(
  tmdbId: number,
  scope: "movies" | "series",
  apiKey: string
): Promise<TmdbDetail | null> {
  const endpoint = scope === "movies" ? `movie/${tmdbId}` : `tv/${tmdbId}`;
  try {
    const res = await fetch(`${TMDB_BASE}/${endpoint}?api_key=${apiKey}&language=en-US`, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 86400 },
    });
    if (!res.ok) return null;
    return (await res.json()) as TmdbDetail;
  } catch {
    return null;
  }
}

export interface BackfillBatchOptions {
  batchSize?: number;
  /** If set, only process rows with tmdb_id > cursor (pagination). */
  cursor?: string | null;
}

export interface BackfillBatchResult {
  done: number;
  total: number;
  status: "running" | "success" | "failed";
  nextCursor: string | null;
  errors: string[];
  recommendedBatchSize: number;
}

/**
 * Run one batch of external-ratings backfill for a scope.
 * Idempotent — safe to call multiple times (only updates rows that have values).
 */
export async function runBackfillBatch(
  scope: "movies" | "series",
  opts: BackfillBatchOptions = {}
): Promise<BackfillBatchResult> {
  const { batchSize = 25, cursor = null } = opts;

  const sb = getSupabaseAdmin();
  if (!sb) {
    return { done: 0, total: 0, status: "failed", nextCursor: null, errors: ["supabase-admin-unavailable"], recommendedBatchSize: batchSize };
  }

  const tmdbKey = process.env.TMDB_API_KEY || process.env.NEXT_PUBLIC_TMDB_API_KEY;
  if (!tmdbKey) {
    return { done: 0, total: 0, status: "failed", nextCursor: null, errors: ["TMDB_API_KEY missing"], recommendedBatchSize: batchSize };
  }

  const progressId = `external-ratings:${scope}`;

  // Ensure progress row exists
  const { data: existingProgress } = await sb
    .from("backfill_progress")
    .select("*")
    .eq("id", progressId)
    .maybeSingle();

  let total: number;
  let currentDone: number;
  let currentCursor: string | null;

  if (!existingProgress) {
    const { count: rowCount } = await sb
      .from(scope)
      .select("*", { count: "exact", head: true });

    total = rowCount ?? 0;
    currentDone = 0;
    currentCursor = cursor;

    await sb.from("backfill_progress").insert({
      id: progressId,
      total,
      done: 0,
      cursor: cursor ?? null,
      status: "running",
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
  } else {
    total = existingProgress.total as number;
    currentDone = existingProgress.done as number;
    currentCursor = cursor ?? (existingProgress.cursor as string | null);

    if (existingProgress.status === "success") {
      return {
        done: currentDone,
        total,
        status: "success",
        nextCursor: null,
        errors: [],
        recommendedBatchSize: batchSize,
      };
    }

    await sb
      .from("backfill_progress")
      .update({ status: "running", updated_at: new Date().toISOString() })
      .eq("id", progressId);
  }

  // Fetch next batch
  let query = sb
    .from(scope)
    .select("id, tmdb_id, title, year")
    .order("tmdb_id", { ascending: true })
    .limit(batchSize);

  if (currentCursor) {
    query = query.gt("tmdb_id", parseInt(currentCursor, 10));
  }

  const { data: rows, error: rowsError } = await query;

  if (rowsError) {
    await sb
      .from("backfill_progress")
      .update({ status: "failed", error_sample: rowsError.message, updated_at: new Date().toISOString() })
      .eq("id", progressId);
    return {
      done: currentDone,
      total,
      status: "failed",
      nextCursor: null,
      errors: [rowsError.message],
      recommendedBatchSize: batchSize,
    };
  }

  if (!rows || rows.length === 0) {
    await sb
      .from("backfill_progress")
      .update({ status: "success", done: total, updated_at: new Date().toISOString() })
      .eq("id", progressId);
    return {
      done: total,
      total,
      status: "success",
      nextCursor: null,
      errors: [],
      recommendedBatchSize: batchSize,
    };
  }

  let tmdbFailCount = 0;
  let tmdbTotalCount = 0;
  const errors: string[] = [];
  let lastTmdbId: string | null = null;

  for (const row of rows) {
    const tmdbId = row.tmdb_id as number;
    const title = (row.title as string) || "";
    const yearStr = (row.year as string) || "";
    const year = yearStr ? parseInt(yearStr, 10) : undefined;

    tmdbTotalCount++;
    lastTmdbId = String(tmdbId);

    try {
      const [tmdbDetail, omdbDetail, mdbDetail] = await Promise.allSettled([
        fetchTmdbDetail(tmdbId, scope, tmdbKey),
        getOmdbBySearch(title, year),
        getMdbMediaInfo("tmdb", scope === "movies" ? "movie" : "show", tmdbId),
      ]);

      const tmdbData = tmdbDetail.status === "fulfilled" ? tmdbDetail.value : null;
      const omdbData = omdbDetail.status === "fulfilled" ? omdbDetail.value : null;
      const mdbData = mdbDetail.status === "fulfilled" ? mdbDetail.value : null;

      if (tmdbDetail.status === "rejected") {
        tmdbFailCount++;
        errors.push(`tmdb:${tmdbId} — ${String(tmdbDetail.reason)}`);
      }
      if (omdbDetail.status === "rejected") {
        errors.push(`omdb:${tmdbId}/${title} — ${String(omdbDetail.reason)}`);
      }

      const update: Record<string, unknown> = {};
      if (tmdbData?.vote_average != null) update.tmdb_vote_average = tmdbData.vote_average;
      if (tmdbData?.genres && tmdbData.genres.length > 0) {
        update.genres = tmdbData.genres.map((g) => g.name);
      }
      if (omdbData?.imdbRating != null) update.imdb_rating = omdbData.imdbRating;
      if (scope === "movies" && omdbData?.metascore != null) update.metascore = omdbData.metascore;
      // MDBList birleşik puanı (0-100) — arşiv "MDBList puanı" sıralaması için.
      if (mdbData?.score != null) update.mdblist_score = mdbData.score;

      if (Object.keys(update).length > 0) {
        const { error: upsertError } = await sb
          .from(scope)
          .update(update)
          .eq("id", row.id as string);
        if (upsertError) errors.push(`upsert:${tmdbId} — ${upsertError.message}`);
      }
    } catch (err) {
      tmdbFailCount++;
      errors.push(`batch:${tmdbId} — ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  const tmdbFailRate = tmdbTotalCount > 0 ? tmdbFailCount / tmdbTotalCount : 0;
  const recommendedBatchSize = tmdbFailRate > 0.3 ? Math.max(5, Math.floor(batchSize / 2)) : batchSize;

  const newDone = currentDone + rows.length;
  const isDone = newDone >= total;
  const newStatus = isDone ? "success" : "running";

  await sb
    .from("backfill_progress")
    .update({
      done: newDone,
      cursor: lastTmdbId,
      status: newStatus,
      error_sample: errors.length > 0 ? errors[0] : null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", progressId);

  return {
    done: newDone,
    total,
    status: newStatus,
    nextCursor: isDone ? null : lastTmdbId,
    errors: errors.slice(0, 10),
    recommendedBatchSize,
  };
}
