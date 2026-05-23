"use client";

import { useState, useRef, useCallback } from "react";
import { m, AnimatePresence } from "framer-motion";
import { parseSeriesImport, SeriesImportResult, downloadCSVTemplate } from "@/lib/seriesImportParser";
import { useSeriesStore } from "@/store/useSeriesStore";

type Step = "upload" | "preview" | "resolving" | "done";

export default function SeriesImportModal({ onClose }: { onClose: () => void }) {
  const { importSeries, seriesLibrary } = useSeriesStore();
  const [step, setStep] = useState<Step>("upload");
  const [parseResult, setParseResult] = useState<SeriesImportResult | null>(null);
  const [textInput, setTextInput] = useState("");
  const [inputMode, setInputMode] = useState<"file" | "text">("file");
  const [resolveProgress, setResolveProgress] = useState({ current: 0, total: 0 });
  const [importResult, setImportResult] = useState<{ added: number; skipped: number; failed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [analyzingDNA, setAnalyzingDNA] = useState(false);
  const [dnaProgress, setDnaProgress] = useState({ current: 0, total: 0 });
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Parse file or text ──
  const handleParseText = useCallback((text: string) => {
    if (!text.trim()) { setError("İçerik boş."); return; }
    setError(null);
    const result = parseSeriesImport(text);
    if (result.watched.length === 0 && result.watchlist.length === 0) {
      setError("Geçerli dizi bulunamadı. Lütfen formatı kontrol edin.");
      return;
    }
    setParseResult(result);
    setStep("preview");
  }, []);

  const handleFile = useCallback(async (file: File) => {
    setError(null);
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!["csv", "json", "txt"].includes(ext || "")) {
      setError("Desteklenen formatlar: .csv, .json, .txt");
      return;
    }
    const text = await file.text();
    const format = ext === "json" ? "json" : "csv";
    const result = parseSeriesImport(text, format);
    if (result.watched.length === 0 && result.watchlist.length === 0) {
      setError("Geçerli dizi bulunamadı. Şablonu indirip doldurmayı deneyin.");
      return;
    }
    setParseResult(result);
    setStep("preview");
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  }, [handleFile]);

  // ── TMDB resolve + import ──
  const handleImport = useCallback(async () => {
    if (!parseResult) return;
    setStep("resolving");
    setError(null);

    const allItems = [
      ...parseResult.watched.map((w) => ({
        name: w.name,
        year: w.year,
        rating: w.rating,
        status: w.status,
        userReview: (w as { review?: string }).review,
        userTags: (w as { tags?: string[] }).tags,
      })),
      ...parseResult.watchlist.map((w) => ({ name: w.name, year: w.year, status: "backlog" })),
    ];

    setResolveProgress({ current: 0, total: allItems.length });

    const CHUNK = 40;
    const resolved: any[] = [];
    let failedCount = 0;

    for (let i = 0; i < allItems.length; i += CHUNK) {
      const chunk = allItems.slice(i, i + CHUNK);
      try {
        const res = await fetch("/api/series/batch-resolve", {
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

    const seriesToImport = resolved.map((r) => ({
      tmdbId: r.tmdbId,
      title: r.title,
      posterUrl: r.posterUrl,
      year: r.year,
      overview: r.overview,
      status: (r.status === "backlog" ? "backlog" : r.status === "in_progress" ? "in_progress" : "completed") as "backlog" | "in_progress" | "completed",
      rating: r.rating,
      userReview: r.userReview,
      userTags: r.userTags,
      customLists: r.customLists,
    }));

    const result = await importSeries(seriesToImport);
    setImportResult({ added: result.added, skipped: result.skipped, failed: failedCount });
    setStep("done");

    // Wave 16: Trigger background enrichment pipeline (DNA + embeddings + backfill)
    if (result.added > 0) {
      fetch("/api/library/trigger-enrichment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ scope: "series" }),
      }).catch(() => {});
    }
  }, [parseResult, importSeries]);

  // ── Auto DNA ──
  const handleAutoDNA = useCallback(async () => {
    setAnalyzingDNA(true);
    const library = useSeriesStore.getState().seriesLibrary;
    const topRated = library
      .filter((s) => s.status === "completed" && (s.rating ?? 0) >= 7 && !s.dna)
      .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
      .slice(0, 10);

    setDnaProgress({ current: 0, total: topRated.length });
    for (let i = 0; i < topRated.length; i++) {
      await useSeriesStore.getState().analyzeSeriesDNA(topRated[i].id, topRated[i].tmdbId, topRated[i].title);
      setDnaProgress({ current: i + 1, total: topRated.length });
      await new Promise((r) => setTimeout(r, 800));
    }
    setAnalyzingDNA(false);
  }, []);

  return (
    <m.div
      initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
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
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-500 flex items-center justify-center">
              <span className="material-symbols-outlined text-white text-[18px]">tv</span>
            </div>
            <div>
              <h2 className="font-sans text-[15px] font-semibold text-text-primary">Dizi Verisi İçe Aktar</h2>
              <p className="font-sans text-[10px] text-text-tertiary">
                {step === "upload" && "CSV, JSON veya Trakt export'u"}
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
            <div key={s} className={`flex-1 h-1 rounded-full transition-colors ${
              i <= ["upload", "preview", "resolving", "done"].indexOf(step) ? "bg-text-primary" : "bg-border"
            }`} />
          ))}
        </div>

        <div className="px-6 pb-6 min-h-[240px]">
          <AnimatePresence mode="wait">
            {/* UPLOAD */}
            {step === "upload" && (
              <m.div key="upload" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                {/* Mode tabs */}
                <div className="flex gap-1 p-1 bg-surface-raised rounded-xl mb-4">
                  {(["file", "text"] as const).map((mode) => (
                    <button key={mode} onClick={() => setInputMode(mode)}
                      className={`flex-1 py-1.5 rounded-lg text-[11px] font-sans transition-all ${inputMode === mode ? "bg-white text-text-primary shadow-sm" : "text-text-secondary"}`}
                    >
                      {mode === "file" ? "Dosya Yükle" : "Yapıştır"}
                    </button>
                  ))}
                </div>

                {inputMode === "file" ? (
                  <>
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
                        <p className="font-sans text-[13px] font-medium text-text-primary">CSV / JSON sürükleyin</p>
                        <p className="font-sans text-[11px] text-text-tertiary mt-1">veya tıklayarak seçin</p>
                      </div>
                      <input ref={fileRef} type="file" accept=".csv,.json,.txt" className="hidden"
                        onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])} />
                    </div>
                    <button
                      onClick={downloadCSVTemplate}
                      className="mt-3 w-full py-2 border border-border rounded-xl text-[11px] font-sans text-text-secondary hover:bg-bg transition-colors flex items-center justify-center gap-1.5"
                    >
                      <span className="material-symbols-outlined text-[14px]">download</span>
                      Şablon CSV İndir
                    </button>
                  </>
                ) : (
                  <>
                    <textarea
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder={"title,year,rating,status\nBreaking Bad,2008,10,completed\nSuccession,2018,9,completed"}
                      className="w-full h-36 bg-bg border border-border rounded-xl px-3 py-2.5 text-[11px] font-mono text-text-primary focus:outline-none resize-none placeholder:text-text-tertiary"
                    />
                    <p className="mt-1.5 text-[10px] text-text-tertiary">CSV (Sondera şablonu) veya JSON formatını destekler</p>
                    <button
                      onClick={() => handleParseText(textInput)}
                      disabled={!textInput.trim()}
                      className="mt-3 w-full py-3 bg-text-primary text-white rounded-xl text-[12px] font-sans font-medium uppercase tracking-wider disabled:opacity-40 transition-opacity"
                    >
                      Analiz Et
                    </button>
                  </>
                )}

                <div className="mt-3 p-3 bg-bg rounded-xl">
                  <p className="font-sans text-[10px] text-text-secondary leading-relaxed">
                    <strong>Trakt kullanıcıları:</strong> Settings → Export → Watched Shows CSV dosyasını yükleyin.
                  </p>
                </div>
                {error && <p className="mt-3 text-[11px] text-rose-500 font-sans">{error}</p>}
              </m.div>
            )}

            {/* PREVIEW */}
            {step === "preview" && parseResult && (
              <m.div key="preview" initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 20 }}>
                <div className="grid grid-cols-3 gap-2 mb-4">
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[20px] font-bold text-text-primary">{parseResult.stats.totalWatched}</p>
                    <p className="font-sans text-[8px] text-text-tertiary uppercase tracking-wider">İzlendi</p>
                  </div>
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[20px] font-bold text-text-primary">{parseResult.stats.totalWatchlist}</p>
                    <p className="font-sans text-[8px] text-text-tertiary uppercase tracking-wider">Liste</p>
                  </div>
                  <div className="bg-bg rounded-xl p-3 text-center">
                    <p className="font-sans text-[20px] font-bold text-text-primary">{parseResult.stats.withRatings}</p>
                    <p className="font-sans text-[8px] text-text-tertiary uppercase tracking-wider">Puanlı</p>
                  </div>
                </div>
                <div className="mb-4">
                  <p className="font-sans text-[9px] text-text-tertiary uppercase tracking-wider mb-2">En Yüksek Puanlar</p>
                  <div className="flex flex-col gap-1.5 max-h-32 overflow-y-auto">
                    {parseResult.watched.slice(0, 5).map((w, i) => (
                      <div key={i} className="flex items-center justify-between px-3 py-1.5 bg-bg rounded-lg">
                        <span className="font-sans text-[12px] text-text-primary truncate flex-1">{w.name} {w.year && `(${w.year})`}</span>
                        {w.rating && <span className="font-sans text-[11px] text-amber-500 ml-2 font-medium">{w.rating}/10</span>}
                      </div>
                    ))}
                  </div>
                </div>
                <button onClick={handleImport}
                  className="w-full py-3 bg-text-primary text-white rounded-xl text-[12px] font-sans font-medium uppercase tracking-wider hover:bg-text-primary transition-colors"
                >
                  İçe Aktarmayı Başlat
                </button>
              </m.div>
            )}

            {/* RESOLVING */}
            {step === "resolving" && (
              <m.div key="resolving" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="flex flex-col items-center gap-4 py-8"
              >
                <m.div className="w-16 h-16 rounded-full bg-surface-raised border border-border flex items-center justify-center"
                  animate={{ scale: [1, 1.08, 1] }} transition={{ repeat: Infinity, duration: 2 }}
                >
                  <m.span className="material-symbols-outlined text-[28px] text-text-primary"
                    animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 3, ease: "linear" }}>sync</m.span>
                </m.div>
                <div className="text-center">
                  <p className="font-sans text-[14px] font-medium text-text-primary">TMDB Eşleştiriliyor</p>
                  <p className="font-sans text-[11px] text-text-secondary mt-1">{resolveProgress.current} / {resolveProgress.total} dizi</p>
                </div>
                <div className="w-full bg-border rounded-full h-1.5">
                  <m.div className="bg-text-primary h-full rounded-full"
                    animate={{ width: `${resolveProgress.total > 0 ? (resolveProgress.current / resolveProgress.total) * 100 : 0}%` }} />
                </div>
              </m.div>
            )}

            {/* DONE */}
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
                {!analyzingDNA && dnaProgress.current === 0 && importResult.added > 0 && (
                  <button onClick={handleAutoDNA}
                    className="w-full py-3 bg-gradient-to-r from-[#111827] to-[#374151] text-white rounded-xl text-[11px] font-sans font-medium uppercase tracking-wider hover:opacity-90 transition-opacity mb-3 flex items-center justify-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
                    En İyi 10 Dizinin DNA'sını Otomatik Analiz Et
                  </button>
                )}
                {analyzingDNA && (
                  <div className="mb-3 p-3 bg-bg rounded-xl">
                    <div className="flex items-center justify-between mb-2">
                      <p className="font-sans text-[11px] text-text-primary">DNA analiz ediliyor...</p>
                      <p className="font-sans text-[10px] text-text-tertiary">{dnaProgress.current}/{dnaProgress.total}</p>
                    </div>
                    <div className="w-full bg-border rounded-full h-1.5">
                      <m.div className="bg-gradient-to-r from-violet-500 to-indigo-500 h-full rounded-full"
                        animate={{ width: `${dnaProgress.total > 0 ? (dnaProgress.current / dnaProgress.total) * 100 : 0}%` }} />
                    </div>
                  </div>
                )}
                {dnaProgress.current > 0 && !analyzingDNA && (
                  <div className="mb-3 p-3 bg-emerald-50 rounded-xl text-center">
                    <p className="font-sans text-[11px] text-emerald-600">✓ {dnaProgress.current} dizinin DNA'sı analiz edildi</p>
                  </div>
                )}
                {importResult.added > 0 && (
                  <div className="mb-3 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                    <p className="font-sans text-[11px] text-amber-700 leading-relaxed">
                      {importResult.added} dizi içeri aktarıldı. Zenginleştirme arka planda başladı (~30dk).
                    </p>
                  </div>
                )}

                <button onClick={onClose}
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
