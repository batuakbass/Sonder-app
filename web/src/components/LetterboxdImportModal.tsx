"use client";

import { useState, useRef, useCallback } from "react";
import { m, AnimatePresence } from "framer-motion";
import { parseLetterboxdZip, LetterboxdImportResult } from "@/lib/letterboxdParser";
import { useMovieStore } from "@/store/useMovieStore";

type Step = "upload" | "preview" | "resolving" | "done";

interface ResolvedMovie {
  tmdbId: number;
  title: string;
  posterUrl: string;
  overview: string;
  year: string;
  rating?: number;
  status: string;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
  originalRating?: number;
}

export default function LetterboxdImportModal({ onClose }: { onClose: () => void }) {
  const { importMovies, bulkAnalyzeDNA, movieLibrary } = useMovieStore();
  const [step, setStep] = useState<Step>("upload");
  const [parseResult, setParseResult] = useState<LetterboxdImportResult | null>(null);
  const [resolveProgress, setResolveProgress] = useState({ current: 0, total: 0 });
  const [importResult, setImportResult] = useState<{ added: number; skipped: number; failed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [analyzingDNA, setAnalyzingDNA] = useState(false);
  const [dnaProgress, setDnaProgress] = useState({ current: 0, total: 0 });
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);

  // ── Step 1: Upload & Parse ZIP ──
  const handleFile = useCallback(async (file: File) => {
    if (!file.name.endsWith(".zip")) {
      setError("Lütfen Letterboxd'dan indirdiğiniz ZIP dosyasını seçin.");
      return;
    }
    setError(null);
    try {
      const result = await parseLetterboxdZip(file);
      setParseResult(result);
      setStep("preview");
    } catch (err) {
      setError("ZIP dosyası okunamadı. Letterboxd export dosyası olduğundan emin olun.");
    }
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  // ── Step 2→3: Resolve via TMDB ──
  const handleImport = useCallback(async () => {
    if (!parseResult) return;
    setStep("resolving");
    setError(null);

    const allItems = [
      ...parseResult.watched.map((w) => ({
        name: w.name,
        year: w.year,
        rating: w.rating,
        status: "completed",
        userReview: w.review,
        userTags: w.tags,
        customLists: w.customLists,
        originalRating: w.originalRating,
      })),
      ...parseResult.watchlist.map((w) => ({ name: w.name, year: w.year, status: "backlog" })),
    ];

    setResolveProgress({ current: 0, total: allItems.length });

    // Batch in chunks of 40
    const CHUNK = 40;
    const resolved: ResolvedMovie[] = [];
    let failedCount = 0;

    for (let i = 0; i < allItems.length; i += CHUNK) {
      const chunk = allItems.slice(i, i + CHUNK);
      try {
        const res = await fetch("/api/movies/batch-resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items: chunk }),
        });
        if (res.ok) {
          const data = await res.json();
          resolved.push(...(data.resolved || []));
          failedCount += (data.failed || []).length;
        } else {
          failedCount += chunk.length;
        }
      } catch {
        failedCount += chunk.length;
      }
      setResolveProgress({ current: Math.min(i + CHUNK, allItems.length), total: allItems.length });
    }

    // Import resolved movies
    const moviesToImport = resolved.map((r) => ({
      tmdbId: r.tmdbId,
      title: r.title,
      posterUrl: r.posterUrl,
      year: r.year,
      overview: r.overview,
      status: (r.status === "backlog" ? "backlog" : "completed") as "backlog" | "completed",
      rating: r.rating,
      userReview: r.userReview,
      userTags: r.userTags,
      customLists: r.customLists,
    }));

    const result = await importMovies(moviesToImport);
    setImportResult({ added: result.added, skipped: result.skipped, failed: failedCount });
    setStep("done");

    // Wave 16: Trigger background enrichment pipeline (DNA + embeddings + backfill)
    if (result.added > 0) {
      fetch("/api/library/trigger-enrichment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ scope: "movies" }),
      }).catch(() => {});
    }
  }, [parseResult, importMovies]);

  // ── Step 4: Auto DNA Analysis ──
  const handleAutoDNA = useCallback(async () => {
    setAnalyzingDNA(true);
    const library = useMovieStore.getState().movieLibrary;
    const topRated = library
      .filter((m) => m.status === "completed" && (m.rating ?? 0) >= 7 && !m.dna)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, 10);

    setDnaProgress({ current: 0, total: topRated.length });

    for (let i = 0; i < topRated.length; i++) {
      await useMovieStore.getState().analyzeMovieDNA(topRated[i].id, topRated[i].tmdbId, topRated[i].title);
      setDnaProgress({ current: i + 1, total: topRated.length });
      await new Promise((r) => setTimeout(r, 800));
    }

    setAnalyzingDNA(false);
  }, []);

  const existingTmdbIds = new Set(movieLibrary.map((m) => m.tmdbId));
  const newWatchedCount = parseResult?.watched.filter((w) => !existingTmdbIds.has(0)).length ?? 0;

  return (
    <m.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
      <m.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="relative w-full max-w-md bg-white rounded-3xl overflow-hidden"
        style={{ boxShadow: "0 25px 60px -12px rgba(0,0,0,0.25)" }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-5 pb-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#00C030] to-[#40BCF4] flex items-center justify-center">
              <span className="text-white text-[14px] font-bold">L</span>
            </div>
            <div>
              <h2 className="font-sans text-[15px] font-semibold text-text-primary">Letterboxd İçe Aktar</h2>
              <p className="font-sans text-[10px] text-text-tertiary">
                {step === "upload" && "ZIP dosyanızı yükleyin"}
                {step === "preview" && "Verileriniz hazır"}
                {step === "resolving" && "TMDB eşleştiriliyor..."}
                {step === "done" && "Tamamlandı"}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-surface-raised rounded-xl transition-colors">
            <span className="material-symbols-outlined text-[18px] text-text-tertiary">close</span>
          </button>
        </div>

        {/* Step indicator */}
        <div className="flex gap-1 px-6 pb-4">
          {["upload", "preview", "resolving", "done"].map((s, i) => (
            <div
              key={s}
              className={`flex-1 h-1 rounded-full transition-colors ${
                i <= ["upload", "preview", "resolving", "done"].indexOf(step)
                  ? "bg-text-primary"
                  : "bg-border"
              }`}
            />
          ))}
        </div>

        {/* Content */}
        <div className="px-6 pb-6 min-h-[240px]">
          <AnimatePresence mode="wait">
            {/* UPLOAD STEP */}
            {step === "upload" && (
              <m.div key="upload" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={onDrop}
                  onClick={() => fileRef.current?.click()}
                  className={`border-2 border-dashed rounded-2xl p-8 flex flex-col items-center gap-3 cursor-pointer transition-colors ${
                    dragOver ? "border-text-primary bg-bg" : "border-border hover:border-[#9CA3AF]"
                  }`}
                >
                  <div className="w-14 h-14 rounded-2xl bg-surface-raised flex items-center justify-center">
                    <span className="material-symbols-outlined text-[28px] text-text-tertiary">upload_file</span>
                  </div>
                  <div className="text-center">
                    <p className="font-sans text-[13px] font-medium text-text-primary">ZIP dosyasını sürükleyin</p>
                    <p className="font-sans text-[11px] text-text-tertiary mt-1">veya tıklayarak seçin</p>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".zip"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
                  />
                </div>
                <div className="mt-4 p-3 bg-bg rounded-xl">
                  <p className="font-sans text-[10px] text-text-secondary leading-relaxed">
                    <strong>Nasıl alınır?</strong> Letterboxd → Settings → Import & Export → Export Your Data
                  </p>
                </div>
                {error && (
                  <p className="mt-3 text-[11px] text-rose-500 font-sans">{error}</p>
                )}
              </m.div>
            )}

            {/* PREVIEW STEP */}
            {step === "preview" && parseResult && (
              <m.div key="preview" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <div className="grid grid-cols-2 gap-2 mb-4">
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[22px] font-bold text-text-primary">{parseResult.stats.totalWatched}</p>
                    <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider">İzlenen Film</p>
                  </div>
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[22px] font-bold text-text-primary">{parseResult.stats.totalWatchlist}</p>
                    <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider">İzleme Listesi</p>
                  </div>
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[22px] font-bold text-text-primary">{parseResult.stats.withRatings}</p>
                    <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider">Puanlanmış</p>
                  </div>
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[22px] font-bold text-text-primary">{parseResult.stats.withReviews}</p>
                    <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider">Yorumlu</p>
                  </div>
                </div>
                {parseResult.stats.dateRange && (
                  <p className="text-[10px] text-text-secondary text-center mb-2">
                    {parseResult.stats.dateRange.earliest} — {parseResult.stats.dateRange.latest}
                  </p>
                )}
                {parseResult.stats.customListNames.length > 0 && (
                  <div className="mb-4 p-2.5 bg-bg rounded-xl">
                    <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider mb-1.5">
                      {parseResult.stats.customListNames.length} Özel Liste • {parseResult.stats.withCustomLists} Filmde Etiketli
                    </p>
                    <p className="font-sans text-[10px] text-text-secondary line-clamp-2">
                      {parseResult.stats.customListNames.slice(0, 6).join(" · ")}
                      {parseResult.stats.customListNames.length > 6 && ` +${parseResult.stats.customListNames.length - 6}`}
                    </p>
                  </div>
                )}
                {/* Top rated preview */}
                <div className="mb-4">
                  <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider mb-2">En Yüksek Puanlar</p>
                  <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                    {parseResult.watched.slice(0, 5).map((w, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-1.5 bg-bg rounded-lg">
                        <span className="font-sans text-[12px] text-text-primary truncate flex-1">{w.name} ({w.year})</span>
                        {w.rating && <span className="font-sans text-[11px] text-amber-500 ml-2 font-medium">{w.rating}/10</span>}
                      </div>
                    ))}
                  </div>
                </div>
                <button
                  onClick={handleImport}
                  className="w-full py-3 bg-text-primary text-white rounded-xl text-[12px] font-sans font-medium uppercase tracking-wider hover:bg-text-primary transition-colors"
                >
                  İçe Aktarmayı Başlat
                </button>
              </m.div>
            )}

            {/* RESOLVING STEP */}
            {step === "resolving" && (
              <m.div key="resolving" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}
                className="flex flex-col items-center gap-4 py-8"
              >
                <m.div
                  className="w-16 h-16 rounded-full bg-surface-raised border border-border flex items-center justify-center"
                  animate={{ scale: [1, 1.08, 1] }}
                  transition={{ repeat: Infinity, duration: 2 }}
                >
                  <m.span
                    className="material-symbols-outlined text-[28px] text-text-primary"
                    animate={{ rotate: 360 }}
                    transition={{ repeat: Infinity, duration: 3, ease: "linear" }}
                  >sync</m.span>
                </m.div>
                <div className="text-center">
                  <p className="font-sans text-[14px] font-medium text-text-primary">TMDB Eşleştiriliyor</p>
                  <p className="font-sans text-[11px] text-text-secondary mt-1">
                    {resolveProgress.current} / {resolveProgress.total} film
                  </p>
                </div>
                <div className="w-full bg-border rounded-full h-1.5">
                  <m.div
                    className="bg-text-primary h-full rounded-full"
                    animate={{ width: `${resolveProgress.total > 0 ? (resolveProgress.current / resolveProgress.total) * 100 : 0}%` }}
                  />
                </div>
              </m.div>
            )}

            {/* DONE STEP */}
            {step === "done" && importResult && (
              <m.div key="done" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <div className="flex flex-col items-center gap-3 py-4 mb-4">
                  <div className="w-14 h-14 rounded-full bg-emerald-500/10 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[28px] text-emerald-500">check_circle</span>
                  </div>
                  <p className="font-sans text-[15px] font-semibold text-text-primary">İçe Aktarma Tamamlandı</p>
                </div>

                <div className="grid grid-cols-3 gap-2 mb-4">
                  <div className="bg-emerald-50 rounded-xl p-3 text-center">
                    <p className="font-sans text-[18px] font-bold text-emerald-600">{importResult.added}</p>
                    <p className="font-sans text-[8px] text-emerald-500 uppercase tracking-wider">Eklendi</p>
                  </div>
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[18px] font-bold text-text-tertiary">{importResult.skipped}</p>
                    <p className="font-sans text-[8px] text-text-tertiary uppercase tracking-wider">Zaten Var</p>
                  </div>
                  <div className="bg-rose-50 rounded-xl p-3 text-center">
                    <p className="font-sans text-[18px] font-bold text-rose-400">{importResult.failed}</p>
                    <p className="font-sans text-[8px] text-rose-400 uppercase tracking-wider">Bulunamadı</p>
                  </div>
                </div>

                {/* Auto DNA */}
                {!analyzingDNA && dnaProgress.current === 0 && importResult.added > 0 && (
                  <button
                    onClick={handleAutoDNA}
                    className="w-full py-3 bg-gradient-to-r from-[#111827] to-[#374151] text-white rounded-xl text-[11px] font-sans font-medium uppercase tracking-wider hover:opacity-90 transition-opacity mb-3 flex items-center justify-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
                    En İyi 10 Filmin DNA'sını Otomatik Analiz Et
                  </button>
                )}

                {analyzingDNA && (
                  <div className="mb-3 p-3 bg-bg rounded-xl">
                    <div className="flex items-center justify-between mb-2">
                      <p className="font-sans text-[11px] text-text-primary">DNA analiz ediliyor...</p>
                      <p className="font-sans text-[10px] text-text-tertiary">{dnaProgress.current}/{dnaProgress.total}</p>
                    </div>
                    <div className="w-full bg-border rounded-full h-1.5">
                      <m.div
                        className="bg-gradient-to-r from-emerald-500 to-[#111827] h-full rounded-full"
                        animate={{ width: `${dnaProgress.total > 0 ? (dnaProgress.current / dnaProgress.total) * 100 : 0}%` }}
                      />
                    </div>
                  </div>
                )}

                {dnaProgress.current > 0 && !analyzingDNA && (
                  <div className="mb-3 p-3 bg-emerald-50 rounded-xl text-center">
                    <p className="font-sans text-[11px] text-emerald-600">✓ {dnaProgress.current} filmin DNA'sı analiz edildi</p>
                  </div>
                )}

                {importResult.added > 0 && (
                  <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <p className="font-sans text-[11px] text-amber-700 leading-relaxed">
                      {importResult.added} film içeri aktarıldı. Zenginleştirme arka planda başladı (~30dk).
                    </p>
                  </div>
                )}

                <button
                  onClick={onClose}
                  className="w-full py-3 border border-border text-text-primary rounded-xl text-[12px] font-sans font-medium hover:bg-bg transition-colors"
                >
                  Kapat
                </button>
              </m.div>
            )}
          </AnimatePresence>
        </div>
      </m.div>
    </m.div>
  );
}
