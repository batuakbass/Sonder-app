/**
 * Task E — Letterboxd-tarzı 4 favori film + favori-centroid.
 *
 * Kullanıcı scope başına en fazla 4 favori eser seçer. Bu eserler kişisel
 * "çıpa"dır: film detayında DNA karşılaştırması artık jenerik anchor'lar
 * (Tarkovsky/Inception/Mad Max) yerine kullanıcının KENDİ favorilerine göre
 * yapılır → "bu film senin favorilerine göre nerede duruyor?".
 *
 * Centroid = 4 favorinin 8-eksen DNA ortalaması (eşit ağırlık). Eksen uzayı
 * user_profile_cache.radar_axes ve person_signatures ile birebir aynıdır.
 */

import { getSupabaseAdmin } from "@/lib/supabase-admin";
import type { RadarAxes } from "./aggregate";

export type FavoriteScope = "movies" | "series";

export const MAX_FAVORITES = 4;

export interface FavoriteItem {
  position: number;     // 1-4
  tmdbId: number;
  title: string | null;
}

export interface FavoriteFilmDna {
  tmdbId: number;
  title: string | null;
  rating: number | null;
}

/** Favori eksen etiketleri — DnaInsightCard AXIS_LABELS ile birebir aynı. */
export const FAVORITE_AXIS_META: Array<{ key: keyof RadarAxes; label: string }> = [
  { key: "pacing", label: "Tempo" },
  { key: "mood", label: "Duygusal Pozitiflik" },
  { key: "complexity", label: "Karmaşıklık" },
  { key: "visuality", label: "Görsellik" },
  { key: "dialogueDensity", label: "Diyalog Yoğunluğu" },
  { key: "narrativeLinearity", label: "Kronoloji" },
  { key: "emotionalIntensity", label: "Duygusal Yoğunluk" },
  { key: "realismLevel", label: "Gerçekçilik" },
];

export interface FavoritesCentroid {
  centroid: RadarAxes;
  films: FavoriteFilmDna[];
  /** Favorileri en çok TANIMLAYAN eksenler (|değer-5| azalan, ilk 3). */
  definingAxes: Array<{ axis: keyof RadarAxes; label: string; value: number }>;
  /** Centroid'in hesaplandığı (DNA'sı olan) favori sayısı. */
  sourceCount: number;
}

const AXES = FAVORITE_AXIS_META.map((a) => a.key);

interface RawFavDna {
  tmdb_id: number;
  title: string | null;
  rating: number | null;
  dna: Partial<Record<keyof RadarAxes, number>> | null;
}

/** Kullanıcının bir scope'taki favorilerini pozisyon sırasıyla döner. */
export async function getUserFavorites(
  userId: string,
  scope: FavoriteScope,
): Promise<FavoriteItem[]> {
  const sb = getSupabaseAdmin();
  if (!sb) return [];
  const { data, error } = await sb
    .from("user_favorites")
    .select("position, tmdb_id, title")
    .eq("user_id", userId)
    .eq("scope", scope)
    .order("position", { ascending: true });
  if (error || !data) return [];
  return data.map((r) => ({
    position: r.position as number,
    tmdbId: r.tmdb_id as number,
    title: (r.title as string | null) ?? null,
  }));
}

/**
 * Favorileri tamamen değiştirir (max 4). Yalnız kullanıcının kendi
 * kütüphanesinde (ilgili scope tablosunda) bulunan tmdb_id'ler kabul edilir.
 * Title'lar kütüphaneden çekilir. Eski satırlar silinip yenileri yazılır.
 */
export async function setUserFavorites(
  userId: string,
  scope: FavoriteScope,
  tmdbIds: number[],
): Promise<{ ok: boolean; saved: FavoriteItem[]; error?: string }> {
  const sb = getSupabaseAdmin();
  if (!sb) return { ok: false, saved: [], error: "no-supabase" };

  // Tekilleştir + max 4 + geçerli sayı
  const unique: number[] = [];
  for (const id of tmdbIds) {
    const n = Number(id);
    if (Number.isFinite(n) && n > 0 && !unique.includes(n)) unique.push(n);
    if (unique.length >= MAX_FAVORITES) break;
  }

  // Kütüphane doğrulaması — yalnız kullanıcının sahip olduğu eserler
  let validIds = unique;
  const titleMap = new Map<number, string | null>();
  if (unique.length > 0) {
    const { data } = await sb
      .from(scope)
      .select("tmdb_id, title")
      .eq("user_id", userId)
      .in("tmdb_id", unique);
    const owned = new Set<number>();
    for (const row of (data ?? []) as Array<{ tmdb_id: number; title: string | null }>) {
      owned.add(row.tmdb_id);
      titleMap.set(row.tmdb_id, row.title ?? null);
    }
    validIds = unique.filter((id) => owned.has(id));
  }

  // Eski satırları temizle
  const del = await sb.from("user_favorites").delete().eq("user_id", userId).eq("scope", scope);
  if (del.error) return { ok: false, saved: [], error: del.error.message };

  if (validIds.length === 0) return { ok: true, saved: [] };

  const rows = validIds.map((tmdbId, i) => ({
    user_id: userId,
    scope,
    position: i + 1,
    tmdb_id: tmdbId,
    title: titleMap.get(tmdbId) ?? null,
  }));
  const ins = await sb.from("user_favorites").insert(rows);
  if (ins.error) return { ok: false, saved: [], error: ins.error.message };

  return {
    ok: true,
    saved: rows.map((r) => ({ position: r.position, tmdbId: r.tmdb_id, title: r.title })),
  };
}

/**
 * Favorilerin 8-eksen DNA centroid'ini hesaplar (eşit ağırlık).
 * DNA'sı olmayan favori centroid'e katılmaz; hiçbiri yoksa null döner.
 */
export async function computeFavoritesCentroid(
  userId: string,
  scope: FavoriteScope,
): Promise<FavoritesCentroid | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;

  const favorites = await getUserFavorites(userId, scope);
  if (favorites.length === 0) return null;

  const ids = favorites.map((f) => f.tmdbId);
  const { data } = await sb
    .from(scope)
    .select("tmdb_id, title, rating, dna")
    .eq("user_id", userId)
    .in("tmdb_id", ids);

  const rows = (data ?? []) as RawFavDna[];
  const withDna = rows.filter((r) => r.dna && typeof r.dna === "object");
  if (withDna.length === 0) return null;

  const sums: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const ax of AXES) {
    sums[ax] = 0;
    counts[ax] = 0;
  }
  for (const row of withDna) {
    for (const ax of AXES) {
      const v = row.dna?.[ax];
      if (typeof v === "number" && !isNaN(v)) {
        sums[ax] += v;
        counts[ax] += 1;
      }
    }
  }

  const get = (ax: keyof RadarAxes): number =>
    counts[ax] > 0 ? +(sums[ax] / counts[ax]).toFixed(2) : 5;

  const centroid: RadarAxes = {
    pacing: get("pacing"),
    mood: get("mood"),
    complexity: get("complexity"),
    visuality: get("visuality"),
    dialogueDensity: get("dialogueDensity"),
    narrativeLinearity: get("narrativeLinearity"),
    emotionalIntensity: get("emotionalIntensity"),
    realismLevel: get("realismLevel"),
  };

  // Favorileri en çok tanımlayan eksenler: nötr 5'ten en uzak 3'ü.
  const definingAxes = FAVORITE_AXIS_META.map(({ key, label }) => ({
    axis: key,
    label,
    value: centroid[key],
  }))
    .sort((a, b) => Math.abs(b.value - 5) - Math.abs(a.value - 5))
    .slice(0, 3);

  // films: favori sırasını koru, title fallback library'den
  const titleByTmdb = new Map(rows.map((r) => [r.tmdb_id, r.title]));
  const ratingByTmdb = new Map(rows.map((r) => [r.tmdb_id, r.rating]));
  const films: FavoriteFilmDna[] = favorites.map((f) => ({
    tmdbId: f.tmdbId,
    title: titleByTmdb.get(f.tmdbId) ?? f.title,
    rating: ratingByTmdb.get(f.tmdbId) ?? null,
  }));

  return { centroid, films, definingAxes, sourceCount: withDna.length };
}
