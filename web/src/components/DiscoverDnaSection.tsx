"use client";

import { useEffect, useState } from "react";
import DnaInsightCard from "@/components/DnaInsightCard";
import { fetchFavCentroid, type FavCentroid } from "@/lib/profile/favCentroidClient";
import type { MovieDNA } from "@/store/useMovieStore";
import type { SeriesDNA } from "@/store/useSeriesStore";

/**
 * Keşfet / keyword / prompt panellerinin DNA bölümü.
 *
 * - Açılınca `dna_profiles` cache'inden DNA çeker (`/api/dna/by-tmdb`).
 * - Cache'te yoksa "DNA Çıkar" ile on-demand analiz yapar
 *   (`/api/{scope}/analyze-dna` — kütüphane üyeliği gerektirmez, sonucu cache'e yazar).
 * - DNA varsa favori centroid ile DnaInsightCard gösterir (favori uyumu + eksen farkı).
 *
 * Kullanıcının "DNA analizini keşfet/prompt/anahtar kelime ekranındayken de yapabilme"
 * isteğini arşiv paritesinde karşılar.
 */
export default function DiscoverDnaSection({
  scope,
  tmdbId,
  title,
  year,
  overview,
}: {
  scope: "movies" | "series";
  tmdbId: number;
  title: string;
  year?: string;
  overview?: string;
}) {
  const type = scope === "movies" ? "movie" : "series";
  const [dna, setDna] = useState<MovieDNA | SeriesDNA | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [favCentroid, setFavCentroid] = useState<FavCentroid>(null);

  useEffect(() => {
    // Not: loading başlangıçta true; her kart kendi DiscoverDnaSection'ını mount
    // ettiğinden effect içinde senkron setState'e gerek yok (lint: set-state-in-effect).
    let cancelled = false;
    fetchFavCentroid(scope).then((c) => {
      if (!cancelled) setFavCentroid(c);
    });
    fetch(`/api/dna/by-tmdb?scope=${scope}&tmdbId=${tmdbId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { dna?: MovieDNA | SeriesDNA | null } | null) => {
        if (!cancelled) setDna(d?.dna ?? null);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, tmdbId]);

  const handleAnalyze = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await fetch(`/api/${scope}/analyze-dna`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tmdbId, title, year, overview }),
      });
      const data = (await res.json()) as { dna?: MovieDNA | SeriesDNA; error?: string };
      if (!res.ok || !data.dna) {
        setError(data.error ?? "DNA analizi yapılamadı.");
        return;
      }
      setDna(data.dna);
    } catch {
      setError("Bağlantı hatası. Tekrar deneyin.");
    } finally {
      setAnalyzing(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        <div className="h-2 w-32 animate-pulse rounded bg-surface-raised" />
      </div>
    );
  }

  if (dna) {
    return (
      <DnaInsightCard
        dna={dna}
        type={type}
        title="DNA Detay"
        compact={false}
        theme="dark"
        animated={false}
        favoriteComparison={favCentroid}
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={handleAnalyze}
        disabled={analyzing}
        className="w-full rounded-xl border border-border py-2.5 text-[11px] font-medium uppercase tracking-wider text-text-primary transition-colors hover:bg-surface-raised disabled:opacity-50"
      >
        {analyzing ? "Analiz ediliyor..." : "DNA Çıkar"}
      </button>
      {error && <span className="text-[11px] text-rose-400">{error}</span>}
      <p className="text-center text-[10px] leading-relaxed text-text-tertiary">
        DNA analizi bu eseri kütüphanene eklemeden de yapılabilir; sonuç önbelleğe yazılır.
      </p>
    </div>
  );
}
