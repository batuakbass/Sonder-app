"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { m, AnimatePresence } from "framer-motion";

// ─── Types ────────────────────────────────────────────────────────────────────

interface MatchedPerson {
  id: string;
  name: string;
  kind: "director" | "actor";
}

interface SimilarResult {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  vote_average: number;
  vote_count: number;
  reason: string;
  breakdown: {
    embedding: number;
    cf: number;
    tag: number;
    person: number;
    genre: number;
  };
  matchedTags: string[];
  matchedPersons: MatchedPerson[];
  finalScore: number;
}

interface SelectedItem {
  tmdbId: number;
  title: string;
  posterUrl?: string;
}

export interface SimilarFilmsModalProps {
  open: boolean;
  onClose: () => void;
  scope: "movies" | "series";
  initialTmdbId: number;
  initialTitle: string;
  initialPosterUrl?: string;
  libraryItems: Array<{ tmdbId: number; title: string; posterUrl?: string }>;
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function SelectedChip({
  item,
  onRemove,
  isInitial,
}: {
  item: SelectedItem;
  onRemove: () => void;
  isInitial: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-[#F1F5F9] border border-[#E5E7EB] rounded-full text-[11px] text-[#111827] font-sans">
      {item.posterUrl && (
        <img src={item.posterUrl} alt={item.title} className="w-4 h-6 rounded object-cover flex-shrink-0" />
      )}
      <span className="line-clamp-1 max-w-[100px]">{item.title}</span>
      {!isInitial && (
        <button
          onClick={onRemove}
          className="ml-0.5 text-[#9CA3AF] hover:text-[#374151] transition-colors"
          aria-label={`${item.title} kaldır`}
        >
          <span className="material-symbols-outlined text-[14px]">close</span>
        </button>
      )}
    </div>
  );
}

function ResultCard({ item }: { item: SimilarResult }) {
  return (
    <div
      className="relative rounded-2xl overflow-hidden bg-white border border-[#E5E7EB] flex flex-col"
      style={{ boxShadow: "var(--shadow-card)" }}
    >
      {/* Poster */}
      <div className="relative w-full aspect-[2/3] bg-[#F1F5F9]">
        {item.posterUrl ? (
          <img
            src={item.posterUrl}
            alt={item.title}
            className="w-full h-full object-cover"
            loading="lazy"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#9CA3AF] text-[10px] text-center p-2">
            {item.title}
          </div>
        )}
        {/* Score badge */}
        <div className="absolute top-1.5 left-1.5 bg-black/55 backdrop-blur-sm px-1.5 py-0.5 rounded-md text-[9px] text-white font-semibold">
          {Math.round(item.finalScore * 100)}%
        </div>
        {item.vote_average > 0 && (
          <div className="absolute top-1.5 right-1.5 bg-black/55 backdrop-blur-sm px-1.5 py-0.5 rounded-md text-[9px] text-white/90 font-medium">
            ★ {item.vote_average.toFixed(1)}
          </div>
        )}
      </div>

      {/* Info */}
      <div className="p-2.5 flex flex-col gap-1.5 flex-1">
        <div>
          <h3 className="font-sans text-[12px] font-semibold text-[#111827] leading-tight line-clamp-2">
            {item.title}
          </h3>
          <p className="font-sans text-[10px] text-[#6B7280] mt-0.5">{item.year}</p>
        </div>

        {/* Matched tags */}
        {item.matchedTags.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {item.matchedTags.slice(0, 3).map((tag) => (
              <span
                key={tag}
                className="px-1.5 py-0.5 rounded-full bg-[#F1F5F9] border border-[#E5E7EB] text-[8px] text-[#374151] font-sans"
              >
                {tag}
              </span>
            ))}
          </div>
        )}

        {/* Reason */}
        <p className="font-sans text-[9px] text-[#6B7280] leading-relaxed line-clamp-2 mt-auto">
          {item.reason}
        </p>
      </div>
    </div>
  );
}

// ─── Main modal ───────────────────────────────────────────────────────────────

export default function SimilarFilmsModal({
  open,
  onClose,
  scope,
  initialTmdbId,
  initialTitle,
  initialPosterUrl,
  libraryItems,
}: SimilarFilmsModalProps) {
  const [selected, setSelected] = useState<SelectedItem[]>([
    { tmdbId: initialTmdbId, title: initialTitle, posterUrl: initialPosterUrl },
  ]);
  const [showLibraryPicker, setShowLibraryPicker] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SimilarResult[]>([]);
  const [searched, setSearched] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Reset on open/close
  useEffect(() => {
    if (open) {
      setSelected([{ tmdbId: initialTmdbId, title: initialTitle, posterUrl: initialPosterUrl }]);
      setResults([]);
      setSearched(false);
      setShowLibraryPicker(false);
      setPickerQuery("");
    }
  }, [open, initialTmdbId, initialTitle, initialPosterUrl]);

  // ESC key
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  // Close picker on outside click
  useEffect(() => {
    if (!showLibraryPicker) return;
    const handleClick = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setShowLibraryPicker(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [showLibraryPicker]);

  const addItem = useCallback(
    (item: { tmdbId: number; title: string; posterUrl?: string }) => {
      if (selected.length >= 5) return;
      if (selected.some((s) => s.tmdbId === item.tmdbId)) return;
      setSelected((prev) => [...prev, item]);
      setShowLibraryPicker(false);
      setPickerQuery("");
    },
    [selected]
  );

  const removeItem = useCallback((tmdbId: number) => {
    setSelected((prev) => prev.filter((s) => s.tmdbId !== tmdbId));
  }, []);

  const handleFind = useCallback(async () => {
    if (selected.length === 0) return;
    setLoading(true);
    setSearched(true);
    try {
      const apiPath = scope === "movies" ? "/api/movies/similar" : "/api/series/similar";
      const res = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tmdbIds: selected.map((s) => s.tmdbId),
          limit: 20,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        console.error("[SimilarFilmsModal] API error:", err);
        setResults([]);
        return;
      }
      const data = (await res.json()) as { items: SimilarResult[] };
      setResults(data.items ?? []);
    } catch (e) {
      console.error("[SimilarFilmsModal] fetch error:", e);
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, [selected, scope]);

  // Library items not already selected
  const availableLibrary = libraryItems.filter(
    (lib) => !selected.some((s) => s.tmdbId === lib.tmdbId)
  );
  const filteredLibrary = pickerQuery.trim()
    ? availableLibrary.filter((lib) =>
        lib.title.toLowerCase().includes(pickerQuery.toLowerCase())
      )
    : availableLibrary;

  const contentLabel = scope === "movies" ? "film" : "dizi";

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <m.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
            onClick={onClose}
          />

          {/* Modal */}
          <m.div
            key="modal"
            initial={{ y: "100%", opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: "100%", opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            className="fixed bottom-0 left-0 right-0 z-50 md:relative md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:fixed"
            style={{ maxWidth: "28rem", margin: "0 auto" }}
          >
            <div
              className="bg-white rounded-t-3xl md:rounded-3xl border border-[#E5E7EB] flex flex-col"
              style={{
                boxShadow: "var(--shadow-card)",
                maxHeight: "90vh",
                height: "90vh",
              }}
            >
              {/* Header */}
              <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-[#E5E7EB] flex-shrink-0">
                <div>
                  <h2 className="font-sans text-[15px] font-semibold text-[#111827]">
                    Bu {contentLabel === "film" ? "Filme" : "Diziye"} Benzer
                  </h2>
                  <p className="font-sans text-[11px] text-[#6B7280] mt-0.5">
                    1-5 {contentLabel} seçerek benzer içerikler bul
                  </p>
                </div>
                <button
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-[#F1F5F9] flex items-center justify-center text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB] transition-colors"
                  aria-label="Kapat"
                >
                  <span className="material-symbols-outlined text-[18px]">close</span>
                </button>
              </div>

              {/* Body — scrollable */}
              <div className="flex-1 overflow-y-auto [&::-webkit-scrollbar]:hidden px-5 py-4 flex flex-col gap-4">
                {/* Selected chips + Add button */}
                <div className="flex flex-col gap-2">
                  <p className="font-sans text-[10px] uppercase tracking-widest text-[#9CA3AF]">
                    Seçilen {contentLabel}ler
                  </p>
                  <div className="flex flex-wrap gap-2 relative" ref={pickerRef}>
                    {selected.map((item, idx) => (
                      <SelectedChip
                        key={item.tmdbId}
                        item={item}
                        isInitial={idx === 0}
                        onRemove={() => removeItem(item.tmdbId)}
                      />
                    ))}

                    {selected.length < 5 && availableLibrary.length > 0 && (
                      <button
                        onClick={() => setShowLibraryPicker((v) => !v)}
                        className="flex items-center gap-1 px-2.5 py-1.5 border border-dashed border-[#D4B886] text-[#D4B886] rounded-full text-[11px] font-sans hover:bg-[#D4B886]/5 transition-colors"
                        aria-expanded={showLibraryPicker}
                      >
                        <span className="material-symbols-outlined text-[14px]">add</span>
                        Ekle
                      </button>
                    )}

                    {/* Library picker dropdown */}
                    <AnimatePresence>
                      {showLibraryPicker && (
                        <m.div
                          initial={{ opacity: 0, y: -8, scale: 0.97 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -8, scale: 0.97 }}
                          transition={{ duration: 0.15 }}
                          className="absolute top-full left-0 mt-1 z-50 w-64 bg-white border border-[#E5E7EB] rounded-xl shadow-lg overflow-hidden"
                          style={{ boxShadow: "0 8px 24px -4px rgba(0,0,0,0.12)" }}
                        >
                          <div className="p-2 border-b border-[#E5E7EB]">
                            <input
                              type="text"
                              placeholder={`${contentLabel} ara...`}
                              value={pickerQuery}
                              onChange={(e) => setPickerQuery(e.target.value)}
                              autoFocus
                              className="w-full text-[12px] font-sans text-[#111827] placeholder-[#9CA3AF] bg-[#F1F5F9] rounded-lg px-3 py-2 outline-none"
                            />
                          </div>
                          <div className="max-h-48 overflow-y-auto [&::-webkit-scrollbar]:hidden">
                            {filteredLibrary.length === 0 ? (
                              <p className="text-[11px] text-[#9CA3AF] text-center py-4 font-sans">
                                Sonuç bulunamadı
                              </p>
                            ) : (
                              filteredLibrary.slice(0, 20).map((lib) => (
                                <button
                                  key={lib.tmdbId}
                                  onClick={() => addItem(lib)}
                                  className="w-full flex items-center gap-2.5 px-3 py-2.5 hover:bg-[#F1F5F9] transition-colors text-left"
                                >
                                  {lib.posterUrl ? (
                                    <img
                                      src={lib.posterUrl}
                                      alt={lib.title}
                                      className="w-7 h-10 rounded object-cover flex-shrink-0"
                                    />
                                  ) : (
                                    <div className="w-7 h-10 rounded bg-[#E5E7EB] flex-shrink-0" />
                                  )}
                                  <span className="font-sans text-[12px] text-[#111827] line-clamp-2 leading-tight">
                                    {lib.title}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        </m.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Find button */}
                <m.button
                  whileHover={{ scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={handleFind}
                  disabled={loading || selected.length === 0}
                  className="w-full py-3 rounded-2xl bg-[#111827] text-white font-sans text-[13px] font-medium disabled:opacity-50 transition-opacity flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
                      Aranıyor...
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-[16px]">travel_explore</span>
                      Benzerlerini Bul
                    </>
                  )}
                </m.button>

                {/* Results */}
                {searched && !loading && (
                  <div>
                    {results.length === 0 ? (
                      <m.div
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex flex-col items-center gap-3 py-10 text-center"
                      >
                        <span className="material-symbols-outlined text-[40px] text-[#D1D5DB]">search_off</span>
                        <p className="font-sans text-[12px] text-[#6B7280]">
                          Bu {contentLabel === "film" ? "filmler" : "diziler"} için benzer önerimiz şu an yok.
                        </p>
                      </m.div>
                    ) : (
                      <m.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ duration: 0.25 }}
                      >
                        <p className="font-sans text-[10px] uppercase tracking-widest text-[#9CA3AF] mb-3">
                          {results.length} sonuç
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          {results.map((item) => (
                            <ResultCard key={item.tmdbId} item={item} />
                          ))}
                        </div>
                      </m.div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </m.div>
        </>
      )}
    </AnimatePresence>
  );
}
