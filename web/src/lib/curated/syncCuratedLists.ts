/**
 * FAZ D — Küratör listeleri senkronu.
 *
 * MDBList'in popüler topluluk listelerini çeker, her öğeyi TMDB'ye çözümler
 * (poster/başlık/yıl) ve curated_lists / curated_list_items tablolarına yazar.
 * Keşfet algoritmasından bağımsız "insan seçkisi" katmanı.
 *
 * Genişletilebilir: ileride Trakt/TMDB/editöryel kaynaklar da aynı tabloya yazar.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getMdbTopLists, getMdbListItems, type MdbListItem } from "@/lib/external/mdblist";

const TMDB_BASE = "https://api.themoviedb.org/3";
const TMDB_IMG = "https://image.tmdb.org/t/p/w500";

function tmdbKey(): string {
  return process.env.TMDB_API_KEY ?? process.env.NEXT_PUBLIC_TMDB_API_KEY ?? "";
}

interface ResolvedItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
}

async function tmdbDetails(tmdbId: number, scope: "movies" | "series"): Promise<ResolvedItem | null> {
  const key = tmdbKey();
  if (!key) return null;
  const path = scope === "movies" ? "movie" : "tv";
  try {
    const res = await fetch(`${TMDB_BASE}/${path}/${tmdbId}?api_key=${key}&language=tr-TR`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as Record<string, unknown>;
    const poster = d.poster_path;
    if (typeof poster !== "string") return null;
    const title = (d.title as string) ?? (d.name as string) ?? "";
    const date = (d.release_date as string) ?? (d.first_air_date as string) ?? "";
    return { tmdbId, title, posterUrl: `${TMDB_IMG}${poster}`, year: date.slice(0, 4) };
  } catch {
    return null;
  }
}

async function tmdbFindByImdb(imdb: string, scope: "movies" | "series"): Promise<number | null> {
  const key = tmdbKey();
  if (!key) return null;
  try {
    const res = await fetch(`${TMDB_BASE}/find/${imdb}?api_key=${key}&external_source=imdb_id`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const d = (await res.json()) as Record<string, unknown>;
    const arr = scope === "movies" ? d.movie_results : d.tv_results;
    if (Array.isArray(arr) && arr[0] && typeof (arr[0] as Record<string, unknown>).id === "number") {
      return (arr[0] as Record<string, unknown>).id as number;
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveItem(item: MdbListItem, scope: "movies" | "series"): Promise<ResolvedItem | null> {
  let id = item.tmdbId;
  if (!id && item.imdbId) {
    id = (await tmdbFindByImdb(item.imdbId, scope)) ?? undefined;
  }
  if (!id) return null;
  return tmdbDetails(id, scope);
}

export interface SyncResult {
  listsUpserted: number;
  itemsUpserted: number;
  errors: string[];
}

export async function syncCuratedListsFromMdb(
  opts: { maxLists?: number; itemsPerList?: number } = {},
): Promise<SyncResult> {
  const sb = getSupabaseAdmin();
  const result: SyncResult = { listsUpserted: 0, itemsUpserted: 0, errors: [] };
  if (!sb) {
    result.errors.push("supabase-admin yok");
    return result;
  }
  if (!process.env.MDBLIST_API_KEY) {
    result.errors.push("MDBLIST_API_KEY yok");
    return result;
  }

  const maxLists = opts.maxLists ?? 16;
  const itemsPerList = opts.itemsPerList ?? 30;

  const topLists = await getMdbTopLists(maxLists * 2);
  let order = 0;

  for (const list of topLists.slice(0, maxLists)) {
    const scope: "movies" | "series" = list.mediatype === "show" ? "series" : "movies";
    const items = await getMdbListItems(list.id, itemsPerList);
    if (items.length === 0) continue;

    const { data: listRow, error: listErr } = await sb
      .from("curated_lists")
      .upsert(
        {
          source: "mdblist",
          source_ref: String(list.id),
          scope,
          title: list.name,
          description: list.description ?? null,
          curator: list.user ?? null,
          item_count: items.length,
          likes: list.likes ?? 0,
          sort_order: order++,
          active: true,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "source,source_ref,scope" },
      )
      .select("id")
      .maybeSingle();

    if (listErr || !listRow) {
      result.errors.push(`list ${list.id}: ${listErr?.message ?? "no id"}`);
      continue;
    }
    result.listsUpserted++;

    const mediaType = scope === "movies" ? "movie" : "series";
    const resolved: Array<{
      list_id: string;
      tmdb_id: number;
      media_type: string;
      position: number;
      title: string;
      poster_url: string;
      year: string;
    }> = [];
    let pos = 0;

    for (let i = 0; i < items.length; i += 5) {
      const chunk = items.slice(i, i + 5);
      const r = await Promise.all(chunk.map((it) => resolveItem(it, scope)));
      for (const x of r) {
        if (x) {
          resolved.push({
            list_id: listRow.id as string,
            tmdb_id: x.tmdbId,
            media_type: mediaType,
            position: pos++,
            title: x.title,
            poster_url: x.posterUrl,
            year: x.year,
          });
        }
      }
    }

    if (resolved.length > 0) {
      await sb.from("curated_list_items").delete().eq("list_id", listRow.id);
      const { error: itemsErr } = await sb.from("curated_list_items").insert(resolved);
      if (itemsErr) result.errors.push(`items ${list.id}: ${itemsErr.message}`);
      else result.itemsUpserted += resolved.length;
      await sb.from("curated_lists").update({ item_count: resolved.length }).eq("id", listRow.id);
    }
  }

  return result;
}
