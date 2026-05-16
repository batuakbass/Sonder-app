/**
 * FAZ 5.6 / FAZ 6.5 — Recommendation telemetri helper.
 *
 * Server-side için: hem ham insert (service-role admin client) hem de batch insert.
 * Auth user'ın etkileşimini RLS allow ettiği için frontend tarafı public client'la da
 * yazabilir; ama yorumu A/B variant gibi server-only field'lar varsa burayı kullan.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";

export type RecAction = "shown" | "clicked" | "loved" | "saved" | "skipped";
export type RecSource =
  | "ai"
  | "cf"
  | "external"
  | "cross_domain"
  | "bandit"
  | "person"
  | "cold_start";

export interface RecommendationEvent {
  userId: string;
  scope: "movie" | "series" | "music" | "book" | "person";
  extId: string;
  action: RecAction;
  source: RecSource;
  variant?: string;
  metadata?: Record<string, unknown>;
}

/** Tek event yaz. true/false döner; throw etmez. */
export async function logRecommendationEvent(ev: RecommendationEvent): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (!sb) return false;
  try {
    const { error } = await sb.from("recommendation_events").insert({
      user_id: ev.userId,
      scope: ev.scope,
      ext_id: ev.extId,
      action: ev.action,
      source: ev.source,
      variant: ev.variant ?? null,
      metadata: ev.metadata ?? null,
    });
    if (error) {
      console.warn("[telemetry] logRecommendationEvent error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[telemetry] logRecommendationEvent exception:", err);
    return false;
  }
}

/** Toplu event yaz. başarılı satır sayısını döner. */
export async function logRecommendationEventsBatch(
  events: RecommendationEvent[],
): Promise<number> {
  if (events.length === 0) return 0;
  const sb = getSupabaseAdmin();
  if (!sb) return 0;
  try {
    const rows = events.map((ev) => ({
      user_id: ev.userId,
      scope: ev.scope,
      ext_id: ev.extId,
      action: ev.action,
      source: ev.source,
      variant: ev.variant ?? null,
      metadata: ev.metadata ?? null,
    }));
    const { error, count } = await sb
      .from("recommendation_events")
      .insert(rows, { count: "exact" });
    if (error) {
      console.warn("[telemetry] logRecommendationEventsBatch error:", error.message);
      return 0;
    }
    return count ?? rows.length;
  } catch (err) {
    console.warn("[telemetry] logRecommendationEventsBatch exception:", err);
    return 0;
  }
}
