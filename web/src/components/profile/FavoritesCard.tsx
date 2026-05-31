"use client";

import { useEffect, useMemo, useState } from "react";
import { useMovieStore } from "@/store/useMovieStore";
import { useSeriesStore } from "@/store/useSeriesStore";
import { invalidateFavCentroidCache } from "@/lib/profile/favCentroidClient";

type Scope = "movies" | "series";

interface FavRow {
  position: number;
  tmdbId: number;
  title: string | null;
}

interface LibChoice {
  tmdbId: number;
  title: string;
  posterUrl: string;
  rating?: number;
  hasDna: boolean;
}

const MAX = 4;

/**
 * Task E — Letterboxd-tarzı 4 favori seçici.
 * Kullanıcı kütüphanesinden en fazla 4 eser seçer; bu çıpa film detayındaki
 * "favorilerine göre" DNA karşılaştırmasını ve favori-centroid'i besler.
 */
export default function FavoritesCard({ scope }: { scope: Scope }) {
  const movieLibrary = useMovieStore((s) => s.movieLibrary);
  const seriesLibrary = useSeriesStore((s) => s.seriesLibrary);

  const library: LibChoice[] = useMemo(() => {
    const src = scope === "movies" ? movieLibrary : seriesLibrary;
    return src
      .map((it) => ({
        tmdbId: it.tmdbId,
        title: it.title,
        posterUrl: it.posterUrl,
        rating: it.rating,
        hasDna: Boolean(it.dna),
      }))
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.title.localeCompare(b.title));
  }, [scope, movieLibrary, seriesLibrary]);

  const posterByTmdb = useMemo(() => {
    const m = new Map<number, string>();
    for (const it of library) m.set(it.tmdbId, it.posterUrl);
    return m;
  }, [library]);

  const [favorites, setFavorites] = useState<FavRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // loading başlangıçta true; scope değişince fetch resolve olunca tazelenir.
    let cancelled = false;
    fetch(`/api/profile/favorites?scope=${scope}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { favorites?: FavRow[] } | null) => {
        if (cancelled) return;
        setFavorites(d?.favorites ?? []);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setFavorites([]);
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  function startEdit() {
    setSelected(favorites.map((f) => f.tmdbId));
    setSearch("");
    setEditing(true);
  }

  function toggle(tmdbId: number) {
    setSelected((prev) => {
      if (prev.includes(tmdbId)) return prev.filter((id) => id !== tmdbId);
      if (prev.length >= MAX) return prev; // 4'ten fazla seçilemez
      return [...prev, tmdbId];
    });
  }

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/profile/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scope, tmdbIds: selected }),
      });
      if (res.ok) {
        const d = (await res.json()) as { saved?: FavRow[] };
        setFavorites(d.saved ?? []);
        invalidateFavCentroidCache(scope); // detay karşılaştırması tazelensin
        setEditing(false);
      }
    } finally {
      setSaving(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("tr");
    const list = q ? library.filter((it) => it.title.toLocaleLowerCase("tr").includes(q)) : library;
    return list.slice(0, 60);
  }, [library, search]);

  const label = scope === "movies" ? "Film" : "Dizi";

  return (
    <div
      className="rounded-2xl p-5"
      style={{ background: "var(--surface-raised)", border: "1px solid var(--border)" }}
    >
      <div className="flex items-center justify-between gap-3 mb-1">
        <p className="text-[10px] font-semibold tracking-widest uppercase" style={{ color: "var(--text-tertiary)" }}>
          4 Favori {label}
        </p>
        {!editing && (
          <button
            onClick={startEdit}
            disabled={loading || library.length === 0}
            className="text-[11px] px-2.5 py-1 rounded-full transition disabled:opacity-40 hover:opacity-80"
            style={{ border: "1px solid var(--border)", color: "var(--text-primary)" }}
          >
            {favorites.length > 0 ? "Düzenle" : "Seç"}
          </button>
        )}
      </div>
      <p className="text-[11px] mb-4" style={{ color: "var(--text-tertiary)" }}>
        Bu 4 eser kişisel çıpan. Film detayında her {label.toLocaleLowerCase("tr")} bunlara göre kıyaslanır.
      </p>

      {/* Görünüm: mevcut favoriler */}
      {!editing && (
        <>
          {loading ? (
            <p className="text-xs" style={{ color: "var(--text-tertiary)" }}>Yükleniyor…</p>
          ) : favorites.length === 0 ? (
            <p className="text-xs" style={{ color: "var(--text-secondary)" }}>
              Henüz favori seçmedin. “Seç” ile en sevdiğin 4 {label.toLocaleLowerCase("tr")}i belirle.
            </p>
          ) : (
            <div className="grid grid-cols-4 gap-2">
              {favorites.map((f) => {
                const poster = posterByTmdb.get(f.tmdbId);
                return (
                  <div key={f.position} className="flex flex-col gap-1">
                    <div
                      className="aspect-[2/3] rounded-lg overflow-hidden flex items-center justify-center text-[10px] text-center px-1"
                      style={{ background: "var(--surface)", color: "var(--text-tertiary)" }}
                    >
                      {poster ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={poster} alt={f.title ?? ""} className="w-full h-full object-cover" />
                      ) : (
                        <span>{f.title}</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* Düzenleme: kütüphaneden seç */}
      {editing && (
        <div className="flex flex-col gap-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`${label} ara…`}
            className="w-full rounded-lg px-3 py-2 text-sm outline-none"
            style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--text-primary)" }}
          />
          <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-72 overflow-y-auto">
            {filtered.map((it) => {
              const idx = selected.indexOf(it.tmdbId);
              const isSel = idx >= 0;
              return (
                <button
                  key={it.tmdbId}
                  onClick={() => toggle(it.tmdbId)}
                  className="relative flex flex-col gap-1 text-left group"
                  title={it.title}
                >
                  <div
                    className="aspect-[2/3] rounded-lg overflow-hidden flex items-center justify-center text-[9px] text-center px-1 transition"
                    style={{
                      background: "var(--surface)",
                      color: "var(--text-tertiary)",
                      outline: isSel ? "2px solid var(--accent-green)" : "none",
                      opacity: isSel ? 1 : 0.85,
                    }}
                  >
                    {it.posterUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={it.posterUrl} alt={it.title} className="w-full h-full object-cover" />
                    ) : (
                      <span>{it.title}</span>
                    )}
                  </div>
                  {isSel && (
                    <span
                      className="absolute top-1 left-1 w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center"
                      style={{ background: "var(--accent-green)", color: "#fff" }}
                    >
                      {idx + 1}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px]" style={{ color: "var(--text-tertiary)" }}>
              {selected.length}/{MAX} seçildi
            </span>
            <div className="flex gap-2">
              <button
                onClick={() => setEditing(false)}
                disabled={saving}
                className="text-[11px] px-3 py-1.5 rounded-full transition disabled:opacity-40 hover:opacity-80"
                style={{ border: "1px solid var(--border)", color: "var(--text-secondary)" }}
              >
                İptal
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="text-[11px] px-3 py-1.5 rounded-full font-semibold transition disabled:opacity-40 hover:opacity-90"
                style={{ background: "var(--accent-green)", color: "#fff" }}
              >
                {saving ? "Kaydediliyor…" : "Kaydet"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
