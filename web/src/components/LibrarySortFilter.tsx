"use client";

import { genreName } from "@/lib/util/genreMap";

export type LibSortKey = "rating" | "year-new" | "year-old" | "imdb" | "mdb" | "dna" | "fav";

export interface LibSortMeta {
  rating?: number;
  year?: string;
  imdbRating?: number | null;
  mdbScore?: number | null;
  dnaScore?: number | null;
  favScore?: number | null;
}

/**
 * Arşiv/liste sıralaması — saf fonksiyon. Stabil: eşitlikte orijinal sıra korunur.
 * - rating: verilen puan (desc)
 * - year-new / year-old: çıkış yılı
 * - imdb: gerçek IMDb puanı (backfill); yoksa en sona
 * - dna: toplam DNA uyumu %
 * - fav: favori uyumu %
 */
export function applyLibrarySort<T>(
  items: T[],
  sort: LibSortKey,
  getMeta: (item: T) => LibSortMeta,
): T[] {
  const withIdx = items.map((item, i) => ({ item, i, m: getMeta(item) }));
  const num = (v: number | null | undefined, fallback: number) =>
    typeof v === "number" && !isNaN(v) ? v : fallback;

  withIdx.sort((a, b) => {
    let d = 0;
    switch (sort) {
      case "rating": d = num(b.m.rating, -1) - num(a.m.rating, -1); break;
      case "year-new": d = num(parseInt(b.m.year ?? "", 10), -1) - num(parseInt(a.m.year ?? "", 10), -1); break;
      case "year-old": d = num(parseInt(a.m.year ?? "", 10), 9999) - num(parseInt(b.m.year ?? "", 10), 9999); break;
      case "imdb": d = num(b.m.imdbRating, -1) - num(a.m.imdbRating, -1); break;
      case "mdb": d = num(b.m.mdbScore, -1) - num(a.m.mdbScore, -1); break;
      case "dna": d = num(b.m.dnaScore, -1) - num(a.m.dnaScore, -1); break;
      case "fav": d = num(b.m.favScore, -1) - num(a.m.favScore, -1); break;
    }
    return d !== 0 ? d : a.i - b.i;
  });
  return withIdx.map((x) => x.item);
}

interface Props {
  scope: "movies" | "series";
  sort: LibSortKey;
  onSortChange: (s: LibSortKey) => void;
  availableGenres: Array<{ id: number; count: number }>;
  selectedGenres: number[];
  onToggleGenre: (id: number) => void;
  /** Favori uyumu sıralaması kullanılabilir mi (kullanıcının favorisi var mı). */
  hasFav?: boolean;
}

export default function LibrarySortFilter({
  scope,
  sort,
  onSortChange,
  availableGenres,
  selectedGenres,
  onToggleGenre,
  hasFav = true,
}: Props) {
  return (
    <div className="flex flex-col gap-2.5">
      {/* Sıralama */}
      <div className="flex items-center gap-2">
        <span className="material-symbols-outlined text-[16px] text-text-tertiary">sort</span>
        <select
          value={sort}
          onChange={(e) => onSortChange(e.target.value as LibSortKey)}
          className="flex-1 bg-white border border-border text-text-primary text-xs rounded-lg px-3 py-1.5 sm:flex-none"
          aria-label="Sıralama"
        >
          <option value="rating">Verdiğim puana göre</option>
          <option value="dna">DNA uyumuma göre</option>
          {hasFav && <option value="fav">Favori uyumuma göre</option>}
          <option value="imdb">IMDb puanına göre</option>
          <option value="mdb">MDBList puanına göre</option>
          <option value="year-new">Yeniden eskiye</option>
          <option value="year-old">Eskiden yeniye</option>
        </select>
      </div>

      {/* Tür filtresi */}
      {availableGenres.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto pb-1 [&::-webkit-scrollbar]:hidden">
          {selectedGenres.length > 0 && (
            <button
              onClick={() => selectedGenres.forEach((g) => onToggleGenre(g))}
              className="flex-shrink-0 px-3 py-1 rounded-full text-[11px] bg-rose-400/15 text-rose-500 border border-rose-300/40"
            >
              Temizle ✕
            </button>
          )}
          {availableGenres.map(({ id, count }) => {
            const active = selectedGenres.includes(id);
            return (
              <button
                key={id}
                onClick={() => onToggleGenre(id)}
                className={`flex-shrink-0 px-3 py-1 rounded-full text-[11px] whitespace-nowrap transition-colors border ${
                  active
                    ? "bg-text-primary text-white border-text-primary"
                    : "bg-white text-text-secondary border-border hover:text-text-primary"
                }`}
                aria-pressed={active}
              >
                {genreName(scope, id)}
                <span className={`ml-1 ${active ? "text-white/60" : "text-text-tertiary"}`}>{count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
