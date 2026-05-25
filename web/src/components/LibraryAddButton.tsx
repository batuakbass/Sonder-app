"use client";

import { useEffect, useState } from "react";
import { useMovieStore } from "@/store/useMovieStore";
import { useSeriesStore } from "@/store/useSeriesStore";

interface LibraryAddButtonProps {
  scope: "movies" | "series";
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview?: string;
  /** "lg" = detay sayfası hero CTA, "sm" = benzer kart overlay'i */
  variant?: "lg" | "sm";
}

/**
 * Tekrar kullanılabilir "Listeye Ekle / Eklendi" butonu.
 * Detay sayfası header CTA'sı olarak ya da benzer kartların altında küçük overlay olarak.
 * Store API: useMovieStore.addMovie / removeMovie (analog series).
 */
export default function LibraryAddButton({
  scope,
  tmdbId,
  title,
  posterUrl,
  year,
  overview = "",
  variant = "lg",
}: LibraryAddButtonProps) {
  const movieLibrary = useMovieStore((s) => s.movieLibrary);
  const addMovie = useMovieStore((s) => s.addMovie);
  const removeMovie = useMovieStore((s) => s.removeMovie);

  const seriesLibrary = useSeriesStore((s) => s.seriesLibrary);
  const addSeries = useSeriesStore((s) => s.addSeries);
  const removeSeries = useSeriesStore((s) => s.removeSeries);

  const existing =
    scope === "movies"
      ? movieLibrary.find((m) => m.tmdbId === tmdbId)
      : seriesLibrary.find((s) => s.tmdbId === tmdbId);

  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState<"added" | "removed" | null>(null);

  // Flash mesajını 1.6s sonra temizle
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 1600);
    return () => clearTimeout(t);
  }, [flash]);

  const handleAdd = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy || existing) return;
    setBusy(true);
    try {
      if (scope === "movies") {
        await addMovie({
          tmdbId,
          title,
          posterUrl,
          year,
          overview,
          status: "backlog",
        });
      } else {
        await addSeries({
          tmdbId,
          title,
          posterUrl,
          year,
          overview,
          status: "backlog",
        });
      }
      setFlash("added");
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (busy || !existing) return;
    setBusy(true);
    try {
      if (scope === "movies") await removeMovie(existing.id);
      else await removeSeries(existing.id);
      setFlash("removed");
    } finally {
      setBusy(false);
    }
  };

  // ─── Small variant: benzer kart overlay'i ─────────────────────────────────
  if (variant === "sm") {
    const inLib = !!existing;
    return (
      <button
        onClick={inLib ? handleRemove : handleAdd}
        disabled={busy}
        aria-label={inLib ? "Listeden kaldır" : "Listeye ekle"}
        title={inLib ? "Listede — kaldırmak için tıkla" : "Listeye ekle"}
        className={`absolute top-1.5 right-1.5 w-7 h-7 rounded-full flex items-center justify-center transition-all z-10 active:scale-90 ${
          inLib
            ? "bg-accent-green text-white shadow-md"
            : "bg-black/60 hover:bg-black/80 text-white backdrop-blur-sm"
        } ${busy ? "opacity-60" : ""}`}
      >
        <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
          {inLib ? "check" : "add"}
        </span>
      </button>
    );
  }

  // ─── Large variant: detay sayfası CTA ─────────────────────────────────────
  const status = existing?.status;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2 items-center">
        {!existing ? (
          <button
            onClick={handleAdd}
            disabled={busy}
            className="inline-flex items-center gap-2 bg-text-primary hover:opacity-90 text-bg px-4 py-2 rounded-xl text-[12px] font-semibold uppercase tracking-wider transition-opacity disabled:opacity-50"
          >
            <span className="material-symbols-outlined" style={{ fontSize: 18 }}>
              add
            </span>
            Listeye Ekle
          </button>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5 bg-accent-green/15 text-accent-green px-3 py-1.5 rounded-xl text-[11px] font-semibold uppercase tracking-wider">
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                check_circle
              </span>
              {status === "completed"
                ? `İzlendi${existing.rating ? ` · ${existing.rating}/10` : ""}`
                : status === "in_progress"
                  ? "İzleniyor"
                  : "Listede"}
            </span>
            <button
              onClick={handleRemove}
              disabled={busy}
              className="inline-flex items-center gap-1 text-rose-400/80 hover:text-rose-400 text-[11px] uppercase tracking-wider transition-colors px-2 py-1.5"
              title="Listeden kaldır"
            >
              <span className="material-symbols-outlined" style={{ fontSize: 16 }}>
                close
              </span>
              Kaldır
            </button>
          </>
        )}
      </div>
      {flash && (
        <span
          className={`text-[10px] uppercase tracking-wider ${
            flash === "added" ? "text-accent-green" : "text-text-tertiary"
          }`}
        >
          {flash === "added" ? "✓ Listeye eklendi" : "Listeden kaldırıldı"}
        </span>
      )}
    </div>
  );
}
