/**
 * FAZ D — Küratör listeleri senkronu (MDBList).
 *
 * Tema anahtar kelimeleriyle `/lists/search` + (platform olmayan) top listeleri
 * toplar, MDBList'in döndürdüğü poster'ları doğrudan kullanır (TMDB çağrısı yok →
 * hızlı), curated_lists / curated_list_items tablolarına yazar. "İnsan seçkisi"
 * katmanı: Letterboxd-temaları tarzı sinefil listeleri.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import {
  getMdbTopLists,
  getMdbListItems,
  searchMdbLists,
  type MdbListInfo,
} from "@/lib/external/mdblist";

// Tema anahtar kelimeleri — gerçek tema/storytelling listelerini çeker
// (sadece "Netflix Movies" gibi platform listeleri değil).
const THEME_KEYWORDS = [
  "heartfelt", "coming of age", "mind bending", "slow burn", "feel good",
  "dystopian", "found family", "time loop", "one location", "psychological",
  "neo noir", "tearjerker", "dark comedy", "road trip", "heist",
  "whodunit", "friendship", "redemption", "underrated", "hidden gem",
  "cult classic", "survival", "loneliness", "revenge", "masterpiece",
  "feel-good", "thought provoking", "visually stunning", "father", "war",
];

// Platform/jenerik listeleri ele — kullanıcı tema istiyor.
const PLATFORM_BLOCK =
  /netflix|amazon|prime video|hbo|disney|hulu|apple tv|paramount|peacock|\bmax\b|trending|latest|box office|new releases|upcoming|this week|popular movies|popular shows|top movies|top shows/i;

export interface SyncResult {
  listsUpserted: number;
  itemsUpserted: number;
  errors: string[];
}

function qualityOk(l: MdbListInfo): boolean {
  if ((l.items ?? 0) < 12) return false;
  if (l.name && PLATFORM_BLOCK.test(l.name)) return false;
  return true;
}

export async function syncCuratedListsFromMdb(
  opts: { maxLists?: number; itemsPerList?: number } = {},
): Promise<SyncResult> {
  const sb = getSupabaseAdmin();
  const result: SyncResult = { listsUpserted: 0, itemsUpserted: 0, errors: [] };
  const runStart = new Date().toISOString();
  if (!sb) {
    result.errors.push("supabase-admin yok");
    return result;
  }
  if (!process.env.MDBLIST_API_KEY) {
    result.errors.push("MDBLIST_API_KEY yok");
    return result;
  }

  const maxLists = opts.maxLists ?? 50;
  const itemsPerList = opts.itemsPerList ?? 100;

  // 1) Aday listeleri topla: tema aramaları + (platform olmayan) top listeler.
  const candidates = new Map<number, MdbListInfo>();
  for (const kw of THEME_KEYWORDS) {
    const lists = await searchMdbLists(kw, 5);
    for (const l of lists) {
      if (qualityOk(l) && !candidates.has(l.id)) candidates.set(l.id, l);
    }
  }
  try {
    const top = await getMdbTopLists(40);
    for (const l of top) {
      if (qualityOk(l) && !candidates.has(l.id)) candidates.set(l.id, l);
    }
  } catch {
    // top listeler opsiyonel
  }

  if (candidates.size === 0) {
    result.errors.push("aday liste bulunamadı — MDBLIST_API_KEY geçerli mi / arama boş döndü mü?");
    return result;
  }

  // En çok beğenilenler önce, maxLists ile sınırla.
  const chosen = [...candidates.values()]
    .sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0))
    .slice(0, maxLists);

  let order = 0;
  for (const list of chosen) {
    const scope: "movies" | "series" = list.mediatype === "show" ? "series" : "movies";
    const mediaType = scope === "movies" ? "movie" : "series";

    const items = await getMdbListItems(list.id, itemsPerList);
    const usable = items.filter((it) => typeof it.tmdbId === "number");
    if (usable.length < 5) continue; // çok küçük/çözülemeyen listeleri atla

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
          item_count: usable.length,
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
      result.errors.push(`list ${list.id} (${list.name}): ${listErr?.message ?? "no id"}`);
      continue;
    }
    result.listsUpserted++;

    const rows = usable.map((it, idx) => ({
      list_id: listRow.id as string,
      tmdb_id: it.tmdbId as number,
      media_type: mediaType,
      position: idx,
      title: it.title,
      poster_url: it.posterUrl ?? "",
      year: it.year ? String(it.year) : "",
    }));

    await sb.from("curated_list_items").delete().eq("list_id", listRow.id);
    const { error: itemsErr } = await sb.from("curated_list_items").insert(rows);
    if (itemsErr) result.errors.push(`items ${list.id}: ${itemsErr.message}`);
    else result.itemsUpserted += rows.length;
    await sb.from("curated_lists").update({ item_count: rows.length }).eq("id", listRow.id);
  }

  // Bu turda dokunulmayan eski mdblist listelerini temizle (ör. eski platform listeleri).
  if (result.listsUpserted > 0) {
    await sb.from("curated_lists").delete().eq("source", "mdblist").lt("updated_at", runStart);
  }

  return result;
}
