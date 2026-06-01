"use client";

import { useEffect, useState } from "react";
import { fetchFavCentroid } from "./favCentroidClient";
import { computeDnaCompatibility } from "./dnaCompatibility";

/**
 * Arşiv/liste ekranlarında kart-başı uyum hesabı için referansları bir kez yükler:
 *   - radar: kullanıcının genel zevk radarı (8 eksen) — /api/profile/aggregate
 *   - favCentroid: 4 favorinin DNA centroid'i — fetchFavCentroid
 *
 * Bunlar grid seviyesinde bir kez çekilir, her kart için `itemCompat` ile
 * toplam DNA uyumu ve favori uyumu hesaplanır (ek ağ isteği yok).
 */
export function useTasteRefs(scope: "movies" | "series") {
  const [radar, setRadar] = useState<Record<string, number> | null>(null);
  const [favCentroid, setFavCentroid] = useState<Record<string, number> | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // ready başlangıçta false; scope view başına sabit olduğundan effect içinde
    // senkron setState'e gerek yok (lint: set-state-in-effect).
    let cancelled = false;
    Promise.all([
      fetch(`/api/profile/aggregate?scope=${scope}`, { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { radarAxes?: Record<string, number> | null } | null) => {
          if (!cancelled) setRadar(d?.radarAxes ?? null);
        })
        .catch(() => {}),
      fetchFavCentroid(scope).then((c) => {
        if (!cancelled) setFavCentroid(c?.centroid ?? null);
      }),
    ]).finally(() => {
      if (!cancelled) setReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  return { radar, favCentroid, ready };
}

export interface ItemCompat {
  /** Toplam DNA uyumu (profil + favori birleşik), 0-100 veya null. */
  total: number | null;
  /** Favori uyumu (4 favori centroid'i), 0-100 veya null. */
  fav: number | null;
}

/** Bir eserin DNA'sından toplam + favori uyumunu türetir (saf, ağ isteği yok). */
export function itemCompat(
  dna: Record<string, number> | null | undefined,
  radar: Record<string, number> | null,
  favCentroid: Record<string, number> | null,
): ItemCompat {
  const res = computeDnaCompatibility(dna ?? null, radar, favCentroid);
  return { total: res?.score ?? null, fav: res?.favoriteScore ?? null };
}
