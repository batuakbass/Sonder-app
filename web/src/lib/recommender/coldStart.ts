import { getSupabaseAdmin } from "@/lib/supabase-admin";

export type ColdStartScope = "movie" | "series" | "music" | "book";

export interface ColdStartItem {
  extId: string;
  title: string;
  metadata: Record<string, unknown>;
  moodTags: string[];
  era: string | null;
}

/**
 * Cold-start pool'dan rastgele weighted N item çek.
 * Mood ve excludeIds opsiyonel filtre.
 *
 * Hiçbir AI veya external API çağrısı yok — yalnızca DB read.
 */
export async function getColdStartItems(
  scope: ColdStartScope,
  options?: {
    mood?: string;
    excludeExtIds?: string[];
    limit?: number;
  }
): Promise<ColdStartItem[]> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return [];

    const limit = options?.limit ?? 15;
    const excludeExtIds = options?.excludeExtIds ?? [];

    // Fetch a larger candidate set (top-50 by weight) then shuffle + slice in JS
    // because Supabase JS doesn't support ORDER BY random() * weight directly.
    let query = sb
      .from("cold_start_pool")
      .select("ext_id, title, metadata, mood_tags, era, weight")
      .eq("scope", scope)
      .order("weight", { ascending: false })
      .limit(50);

    if (options?.mood) {
      query = query.contains("mood_tags", [options.mood]);
    }

    if (excludeExtIds.length > 0) {
      query = query.not("ext_id", "in", `(${excludeExtIds.map((id) => `"${id}"`).join(",")})`);
    }

    const { data, error } = await query;

    if (error) {
      console.error("[coldStart] getColdStartItems error:", error.message);
      return [];
    }
    if (!data || data.length === 0) return [];

    // Weighted shuffle: repeat each item by its weight factor, then shuffle, then slice
    type Row = {
      ext_id: string;
      title: string;
      metadata: Record<string, unknown>;
      mood_tags: string[];
      era: string | null;
      weight: number;
    };

    const pool: Row[] = [];
    for (const row of data as Row[]) {
      const w = Math.max(1, row.weight);
      for (let i = 0; i < w; i++) {
        pool.push(row);
      }
    }

    // Fisher-Yates shuffle
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    // Deduplicate by ext_id while collecting up to limit
    const seen = new Set<string>();
    const results: ColdStartItem[] = [];
    for (const row of pool) {
      if (seen.has(row.ext_id)) continue;
      seen.add(row.ext_id);
      results.push({
        extId: row.ext_id,
        title: row.title,
        metadata: row.metadata as Record<string, unknown>,
        moodTags: row.mood_tags ?? [],
        era: row.era ?? null,
      });
      if (results.length >= limit) break;
    }

    return results;
  } catch (err) {
    console.error("[coldStart] getColdStartItems exception:", err);
    return [];
  }
}

/**
 * Bir item'ı cold-start pool'a ekle (admin/AI generation script kullanır).
 */
export async function addColdStartItem(item: {
  scope: ColdStartScope;
  extId: string;
  title: string;
  metadata: Record<string, unknown>;
  moodTags?: string[];
  era?: string;
  curatedBy: "ai" | "manual" | "editor";
  weight?: number;
}): Promise<boolean> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return false;

    const { error } = await sb.from("cold_start_pool").upsert({
      scope: item.scope,
      ext_id: item.extId,
      title: item.title,
      metadata: item.metadata,
      mood_tags: item.moodTags ?? [],
      era: item.era ?? null,
      curated_by: item.curatedBy,
      weight: item.weight ?? 1,
    });

    if (error) {
      console.error("[coldStart] addColdStartItem error:", error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[coldStart] addColdStartItem exception:", err);
    return false;
  }
}

/**
 * Pool boyutu (admin/health check için).
 */
export async function getColdStartPoolSize(scope?: ColdStartScope): Promise<number> {
  try {
    const sb = getSupabaseAdmin();
    if (!sb) return 0;

    let query = sb
      .from("cold_start_pool")
      .select("id", { count: "exact", head: true });

    if (scope) {
      query = query.eq("scope", scope);
    }

    const { count, error } = await query;

    if (error) {
      console.error("[coldStart] getColdStartPoolSize error:", error.message);
      return 0;
    }
    return count ?? 0;
  } catch (err) {
    console.error("[coldStart] getColdStartPoolSize exception:", err);
    return 0;
  }
}
