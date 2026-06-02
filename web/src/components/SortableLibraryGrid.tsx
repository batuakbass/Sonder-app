"use client";

import { useMemo, useState, type ReactNode } from "react";
import LibrarySortFilter, { applyLibrarySort, type LibSortKey } from "@/components/LibrarySortFilter";
import { useTasteRefs, itemCompat, type ItemCompat } from "@/lib/profile/tasteRefsClient";
import { distinctGenres } from "@/lib/util/genreMap";

/** Arşiv/liste öğesi için gereken minimum şekil (MovieItem ve SeriesItem karşılar). */
export interface LibItemLike {
  id: string;
  tmdbId: number;
  rating?: number;
  year: string;
  dna?: Record<string, number> | object;
  genres?: number[];
  /** Gerçek IMDb puanı (backfill sonrası dolu). */
  imdbRating?: number | null;
  /** MDBList birleşik puanı 0-100 (backfill sonrası dolu). */
  mdblistScore?: number | null;
}

/**
 * Sıralama + tür filtresi + kart-başı uyum rozeti olan kütüphane grid'i.
 * Radar/favori centroid bir kez yüklenir; her kart için toplam + favori uyumu
 * hesaplanır. renderCard, uyum verisini alıp kartı çizer (rozet kart içinde).
 */
export default function SortableLibraryGrid<T extends LibItemLike>({
  scope,
  items,
  renderCard,
  defaultSort = "rating",
}: {
  scope: "movies" | "series";
  items: T[];
  renderCard: (item: T, compat: ItemCompat) => ReactNode;
  defaultSort?: LibSortKey;
}) {
  const { radar, favCentroid } = useTasteRefs(scope);
  const [sort, setSort] = useState<LibSortKey>(defaultSort);
  const [selectedGenres, setSelectedGenres] = useState<number[]>([]);

  const toggleGenre = (id: number) =>
    setSelectedGenres((prev) => (prev.includes(id) ? prev.filter((g) => g !== id) : [...prev, id]));

  // Kart-başı uyum (memoize — radar/fav/items değişince).
  const compatMap = useMemo(() => {
    const map = new Map<number, ItemCompat>();
    for (const it of items) {
      map.set(it.tmdbId, itemCompat(it.dna as Record<string, number> | undefined, radar, favCentroid));
    }
    return map;
  }, [items, radar, favCentroid]);

  const availableGenres = useMemo(() => distinctGenres(items), [items]);

  const visible = useMemo(() => {
    const filtered =
      selectedGenres.length === 0
        ? items
        : items.filter((it) => (it.genres ?? []).some((g) => selectedGenres.includes(g)));
    return applyLibrarySort(filtered, sort, (it) => {
      const c = compatMap.get(it.tmdbId);
      return {
        rating: it.rating,
        year: it.year,
        imdbRating: it.imdbRating ?? null,
        mdbScore: it.mdblistScore ?? null,
        dnaScore: c?.total ?? null,
        favScore: c?.fav ?? null,
      };
    });
  }, [items, selectedGenres, sort, compatMap]);

  const hasFav = Boolean(favCentroid);

  return (
    <div className="flex flex-col gap-4">
      <LibrarySortFilter
        scope={scope}
        sort={sort}
        onSortChange={setSort}
        availableGenres={availableGenres}
        selectedGenres={selectedGenres}
        onToggleGenre={toggleGenre}
        hasFav={hasFav}
      />

      {visible.length === 0 ? (
        <div className="text-text-secondary text-xs py-4 px-1">Bu filtreyle eşleşen öğe yok.</div>
      ) : (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7 gap-2 sm:gap-3">
          {visible.map((item) => (
            <div key={item.id} className="aspect-[2/3] [content-visibility:auto] [contain-intrinsic-size:auto_220px]">
              {renderCard(item, compatMap.get(item.tmdbId) ?? { total: null, fav: null })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
