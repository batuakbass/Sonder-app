"use client";

import { useEffect, useState } from "react";
import { useMovieStore } from "@/store/useMovieStore";
import { useSeriesStore } from "@/store/useSeriesStore";
import Link from "next/link";
import {
  computeDnaCompatibility,
  dnaCompatLabel,
  type DnaCompatResult,
} from "@/lib/profile/dnaCompatibility";
import { fetchFavCentroid } from "@/lib/profile/favCentroidClient";

/**
 * DNA Uyumu Kartı — film/dizi detay sayfasında "DNA Uyumu" bölümünü doldurur.
 *
 * 2026-06 güncelleme:
 *   - 8-eksen DNA-tabanlı uyum (favori centroid + genel zevk radarı), mesafe-temelli.
 *   - Kütüphanede OLMAYAN filmler (keşfet/keyword/prompt) için DNA'yı /api/dna/by-tmdb
 *     üzerinden çeker → onlar da uyum gösterir (DNA cache'te varsa).
 */

interface Props {
  tmdbId: number;
  scope: "movies" | "series";
}

export default function DnaCompatibilityCard({ tmdbId, scope }: Props) {
  const movieLibrary = useMovieStore((s) => s.movieLibrary);
  const seriesLibrary = useSeriesStore((s) => s.seriesLibrary);

  const libItem =
    scope === "movies"
      ? movieLibrary.find((m) => m.tmdbId === tmdbId)
      : seriesLibrary.find((s) => s.tmdbId === tmdbId);
  const libDna = libItem?.dna ? (libItem.dna as unknown as Record<string, number>) : null;
  const hasLibDna = Boolean(libDna);

  const [radar, setRadar] = useState<Record<string, number> | null>(null);
  const [favCentroid, setFavCentroid] = useState<Record<string, number> | null>(null);
  const [fetchedDna, setFetchedDna] = useState<Record<string, number> | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // loading başlangıçta true; sayfa her film için yeniden mount olur.
    let cancelled = false;
    const tasks: Promise<unknown>[] = [
      fetch(`/api/profile/aggregate?scope=${scope}`, { method: "POST" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: { radarAxes?: Record<string, number> | null } | null) => {
          if (!cancelled) setRadar(d?.radarAxes ?? null);
        })
        .catch(() => {}),
      fetchFavCentroid(scope === "series" ? "series" : "movies").then((c) => {
        if (!cancelled) setFavCentroid(c?.centroid ?? null);
      }),
    ];
    if (!hasLibDna) {
      tasks.push(
        fetch(`/api/dna/by-tmdb?scope=${scope}&tmdbId=${tmdbId}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { dna?: Record<string, number> | null } | null) => {
            if (!cancelled) setFetchedDna(d?.dna ?? null);
          })
          .catch(() => {}),
      );
    }
    Promise.all(tasks).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [scope, tmdbId, hasLibDna]);

  const filmDna = libDna ?? fetchedDna;
  const result: DnaCompatResult | null = computeDnaCompatibility(filmDna, radar, favCentroid);

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        <div className="h-2 bg-surface-raised rounded animate-pulse w-32" />
      </div>
    );
  }

  // Bu eserin DNA'sı yok (ne kütüphanede ne cache'te) → analiz/ekle ipucu
  if (!filmDna) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-4">
        <p className="text-xs text-text-secondary leading-relaxed mb-3">
          Bu {scope === "movies" ? "filmin" : "dizinin"} DNA analizi henüz yok. Kütüphanene ekleyip
          analiz edince uyum skoru burada görünür.
        </p>
        <Link
          href="/"
          className="inline-flex items-center gap-1 text-xs text-accent-blue hover:underline"
        >
          <span className="material-symbols-outlined text-[14px]">add_circle</span>
          Kütüphane&apos;ye ekle
        </Link>
      </div>
    );
  }

  // Kullanıcının ne radarı ne favorisi var → profil ipucu
  if (!result) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        <p className="text-xs text-text-secondary leading-relaxed">
          Henüz kendi seyir profilin yok. Birkaç esere 7+ puan ver veya profilinde 4 favori seç —
          uyum skoru otomatik hesaplanır.
        </p>
      </div>
    );
  }

  const { score, aligned, divergent, favoriteScore } = result;
  const scoreColor =
    score >= 75 ? "text-accent-green" : score >= 55 ? "text-accent-yellow" : "text-text-tertiary";

  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-4 space-y-3">
      {/* Score header */}
      <div className="flex items-baseline gap-3 flex-wrap">
        <span className={`text-3xl font-semibold ${scoreColor}`}>%{score}</span>
        <span className="text-xs text-text-secondary">{dnaCompatLabel(score)}</span>
        {favoriteScore != null && (
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-accent-orange/15 text-accent-orange ml-auto">
            Favori uyumu %{favoriteScore}
          </span>
        )}
      </div>

      {/* Aligned axes */}
      {aligned.length > 0 && (
        <div>
          <p className="text-[10px] tracking-widest uppercase text-text-tertiary mb-1.5">
            En uyumlu eksenler
          </p>
          <div className="flex flex-wrap gap-1.5">
            {aligned.map((a) => (
              <span
                key={a.key}
                className="text-[11px] px-2 py-0.5 rounded-full bg-accent-green/15 text-accent-green"
                title={`Sen: ${a.userVal.toFixed(1)} · Film: ${a.itemVal.toFixed(1)}`}
              >
                {a.label}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Divergent axes (only if score < 90) */}
      {score < 90 && divergent.length > 0 && (
        <div>
          <p className="text-[10px] tracking-widest uppercase text-text-tertiary mb-1.5">
            En farklı eksen
          </p>
          <div className="flex flex-wrap gap-1.5">
            {divergent.map((d) => (
              <span
                key={d.key}
                className="text-[11px] px-2 py-0.5 rounded-full bg-surface-hover text-text-secondary"
                title={`Sen: ${d.userVal.toFixed(1)} · Film: ${d.itemVal.toFixed(1)}`}
              >
                {d.label}{" "}
                <span className="text-text-tertiary">(Δ{Math.abs(d.diff).toFixed(1)})</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
