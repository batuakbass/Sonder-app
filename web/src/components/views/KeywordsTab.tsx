"use client";

import { useState, useEffect } from "react";
import { useMovieStore, DiscoverMovieItem } from "@/store/useMovieStore";
import { useSeriesStore, DiscoverSeriesItem } from "@/store/useSeriesStore";
import { useDiscoverCacheStore } from "@/store/useDiscoverCacheStore";
import MasonryGallery from "@/components/MasonryGallery";
import KeywordAutocomplete from "@/components/KeywordAutocomplete";

// ── Types ─────────────────────────────────────────────────────────────────────

interface UserTag {
  tag: string;
  frequency: number;
}

type DiscoverItem = DiscoverMovieItem | DiscoverSeriesItem;

// ── Result card (poster + title + reason) ─────────────────────────────────────

function KeywordResultCard({ item }: { item: DiscoverItem }) {
  const [showReason, setShowReason] = useState(false);

  return (
    <div
      className="relative h-full w-full rounded-2xl overflow-hidden bg-surface-raised cursor-pointer group border border-white/20"
      style={{ boxShadow: "0 10px 30px -10px rgba(0,0,0,0.1)" }}
      onClick={() => setShowReason((v) => !v)}
    >
      <div className="absolute inset-0">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary font-sans text-xs bg-surface-raised">
            {item.title}
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500" />
      </div>

      {showReason && (
        <div
          className="absolute inset-0 bg-black/60 backdrop-blur-xl p-4 flex flex-col justify-between z-10 border-t border-white/20"
          onClick={(e) => e.stopPropagation()}
        >
          <div>
            <p className="font-sans text-[14px] font-bold text-white leading-tight line-clamp-2 mb-1">
              {item.title}
            </p>
            <span className="font-sans text-[10px] text-white/70">{item.year}</span>
            <p className="font-sans text-[10px] text-white/80 mt-3 leading-relaxed line-clamp-5">
              {item.reason}
            </p>
          </div>
        </div>
      )}

      {!showReason && (
        <div className="absolute bottom-0 left-0 w-full p-4 flex flex-col justify-end">
          <h3 className="font-sans text-[13px] font-bold text-white leading-tight line-clamp-2 shadow-sm">
            {item.title}
          </h3>
          <p className="text-[10px] text-white/70 font-medium mt-0.5">{item.year}</p>
        </div>
      )}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────

interface Props {
  scope: "movies" | "series";
}

export default function KeywordsTab({ scope }: Props) {
  const { movieLibrary, userMovieDNA, rejectedMovies } = useMovieStore();
  const { seriesLibrary, userSeriesDNA } = useSeriesStore();

  // Tab dışı persist — selectedThemes, results, error küratör sekmesi değişince kaybolmasın
  const cached = useDiscoverCacheStore((s) => s.keywords[scope]);
  const setKeywordsCache = useDiscoverCacheStore((s) => s.setKeywords);

  const selectedThemes = cached.selectedThemes;
  const results = cached.results as DiscoverItem[];
  const discoverError = cached.error;

  const setSelectedThemes = (next: string[] | ((prev: string[]) => string[])) => {
    const value = typeof next === "function" ? next(cached.selectedThemes) : next;
    setKeywordsCache(scope, { selectedThemes: value });
  };
  const setResults = (items: DiscoverItem[]) => setKeywordsCache(scope, { results: items });
  const setDiscoverError = (err: string | null) => setKeywordsCache(scope, { error: err });

  // Bu state'ler local kalabilir (UI-only)
  const [userTags, setUserTags] = useState<UserTag[]>([]);
  const [tagsLoading, setTagsLoading] = useState(true);
  const [discovering, setDiscovering] = useState(false);

  // Load user tags on mount
  useEffect(() => {
    setTagsLoading(true);
    fetch(`/api/user/canonical-tags?scope=${scope}`)
      .then((r) => r.json())
      .then((data) => {
        setUserTags(data.tags ?? []);
      })
      .catch(() => {
        setUserTags([]);
      })
      .finally(() => setTagsLoading(false));
  }, [scope]);

  const toggleTheme = (tag: string) => {
    setSelectedThemes((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]
    );
  };

  const addToSelection = (tag: string) => {
    if (!selectedThemes.includes(tag)) {
      setSelectedThemes((prev) => [...prev, tag]);
    }
  };

  const removeFromSelection = (tag: string) => {
    setSelectedThemes((prev) => prev.filter((t) => t !== tag));
  };

  const clearAll = () => {
    setSelectedThemes([]);
  };

  const handleDiscover = async () => {
    if (selectedThemes.length === 0) return;
    setDiscovering(true);
    setDiscoverError(null);

    try {
      if (scope === "movies") {
        const library = movieLibrary;
        const dna = userMovieDNA;
        const rejected = rejectedMovies ?? [];
        const excludeIds = [...library.map((m) => m.tmdbId), ...rejected];

        const favoriteHighRated = library
          .filter((m) => (m.rating || 0) >= 8)
          .sort((a, b) => {
            const aComp = a.status === "completed" ? 1 : 0;
            const bComp = b.status === "completed" ? 1 : 0;
            if (bComp !== aComp) return bComp - aComp;
            return (b.rating || 0) - (a.rating || 0);
          })
          .slice(0, 20);

        const favoriteShuffled = [...favoriteHighRated]
          .sort(() => 0.5 - Math.random())
          .slice(0, 5);

        const favoriteMovies = favoriteShuffled.slice(0, 3).map((m) => m.title);
        const favoriteTmdbIds = favoriteShuffled
          .map((m) => m.tmdbId)
          .filter((id): id is number => typeof id === "number");

        const res = await fetch("/api/movies/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userDNA: dna,
            favoriteMovies,
            favoriteTmdbIds,
            excludeTmdbIds: excludeIds,
            filters: {
              themes: selectedThemes,
            },
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setDiscoverError(err.error || "Keşif başarısız oldu.");
          return;
        }
        const data = await res.json();
        setResults(data.recommendations ?? []);
      } else {
        // series
        const library = seriesLibrary;
        const dna = userSeriesDNA;
        const excludeIds = library.map((m) => m.tmdbId);

        const favoriteHighRated = library
          .filter((m) => (m.rating || 0) >= 8)
          .sort((a, b) => {
            const aComp = a.status === "completed" ? 1 : 0;
            const bComp = b.status === "completed" ? 1 : 0;
            if (bComp !== aComp) return bComp - aComp;
            return (b.rating || 0) - (a.rating || 0);
          })
          .slice(0, 20);

        const favoriteShuffled = [...favoriteHighRated]
          .sort(() => 0.5 - Math.random())
          .slice(0, 5);

        const favoriteSeriess = favoriteShuffled.slice(0, 3).map((m) => m.title);
        const favoriteTmdbIds = favoriteShuffled
          .map((m) => m.tmdbId)
          .filter((id): id is number => typeof id === "number");

        const res = await fetch("/api/series/discover", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userDNA: dna,
            favoriteSeriess,
            favoriteTmdbIds,
            excludeTmdbIds: excludeIds,
            filters: {
              themes: selectedThemes,
            },
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          setDiscoverError(err.error || "Keşif başarısız oldu.");
          return;
        }
        const data = await res.json();
        setResults(data.recommendations ?? []);
      }
    } catch {
      setDiscoverError("Bağlantı hatası. İnternet bağlantınızı kontrol edin.");
    } finally {
      setDiscovering(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Bolum 1: Header */}
      <div className="text-center">
        <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">
          Anahtar Kelimeler
        </p>
        <p className="text-[11px] text-text-secondary max-w-[280px] mx-auto mt-1 leading-relaxed">
          Kütüphanenden derlenen kanonik tag'lerinden seçim yap veya kendin ekle — sistem bu
          temalarla eşleşen {scope === "movies" ? "filmleri" : "dizileri"} çıkarır.
        </p>
      </div>

      {/* Bolum 2: Senin Kelimelerin */}
      <div
        className="border border-border rounded-2xl bg-white p-4"
        style={{ boxShadow: "var(--shadow-card)" }}
      >
        <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary mb-3">
          Senin Kelimelerin
        </p>

        {tagsLoading ? (
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="h-7 rounded-full bg-surface-raised animate-pulse"
                style={{ width: `${60 + (i * 17) % 40}px` }}
              />
            ))}
          </div>
        ) : userTags.length === 0 ? (
          <p className="text-[11px] text-text-tertiary leading-relaxed">
            Henüz kanonik tag yok — kütüphanende analiz edilmiş{" "}
            {scope === "movies" ? "film" : "dizi"}/film olduğundan emin ol.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {userTags.map(({ tag }) => {
              const isSelected = selectedThemes.includes(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTheme(tag)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-sans transition-all ${
                    isSelected
                      ? "bg-text-primary text-white"
                      : "bg-bg text-text-primary border border-border hover:border-[#9CA3AF]/40"
                  }`}
                >
                  {tag}
                  {isSelected && (
                    <span className="material-symbols-outlined text-[12px]">check</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Bolum 3: Ekle */}
      <div className="flex flex-col gap-1.5">
        <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">
          Ekle
        </p>
        <KeywordAutocomplete
          scope={scope}
          excludeTags={selectedThemes}
          onSelect={(tag) => addToSelection(tag)}
          placeholder={`Yeni kelime ekle... (örn. Melankoli)`}
        />
      </div>

      {/* Bolum 4: Secili Kombinasyon */}
      {selectedThemes.length > 0 && (
        <div
          className="border border-border rounded-2xl bg-white p-4"
          style={{ boxShadow: "var(--shadow-card)" }}
        >
          <div className="flex items-center justify-between mb-3">
            <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">
              Seçili Kombinasyon
            </p>
            <button
              type="button"
              onClick={clearAll}
              className="text-[10px] font-sans text-text-tertiary hover:text-text-primary transition-colors"
            >
              Hepsini Temizle
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {selectedThemes.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => removeFromSelection(tag)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-text-primary text-white text-[11px] font-sans hover:bg-black transition-colors"
              >
                {tag}
                <span className="material-symbols-outlined text-[12px]">close</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Bolum 5: Kesfet Butonu */}
      <button
        type="button"
        onClick={handleDiscover}
        disabled={selectedThemes.length === 0 || discovering}
        className="bg-text-primary text-white py-3 rounded-2xl w-full font-sans font-medium text-[13px] disabled:opacity-40 hover:bg-black transition-colors flex items-center justify-center gap-2"
      >
        {discovering ? (
          <>
            <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
            Keşfediliyor...
          </>
        ) : (
          <>
            <span className="material-symbols-outlined text-[16px]">travel_explore</span>
            Tema Bazlı Keşfet
          </>
        )}
      </button>

      {/* Error */}
      {discoverError && (
        <div className="border border-rose-500/20 bg-rose-500/5 rounded-xl px-4 py-3 text-rose-400 text-[12px] font-sans">
          {discoverError}
        </div>
      )}

      {/* Bolum 6: Sonuclar */}
      {results.length > 0 && (
        <div className="flex flex-col gap-4">
          <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">
            Sonuclar ({results.length})
          </p>
          <MasonryGallery
            items={results.map((item, index) => ({
              id: String(item.tmdbId),
              img: item.posterUrl || "",
              height: index % 3 === 0 ? 350 : index % 2 === 0 ? 400 : 250,
              title: item.title,
              originalItem: item,
            }))}
            animateFrom="bottom"
            blurToFocus={true}
            stagger={0.08}
            scaleOnHover={false}
            colorShiftOnHover={false}
            renderItem={(mItem) => (
              <KeywordResultCard item={mItem.originalItem as DiscoverItem} />
            )}
          />
        </div>
      )}

      {!discovering && results.length === 0 && selectedThemes.length > 0 && !discoverError && (
        <div className="flex flex-col items-center justify-center py-10 gap-3">
          <span className="material-symbols-outlined text-[40px] text-text-tertiary">search_off</span>
          <p className="font-sans text-[12px] text-text-secondary">
            Bu tema kombinasyonu için sonuç bulunamadı.
          </p>
        </div>
      )}
    </div>
  );
}
