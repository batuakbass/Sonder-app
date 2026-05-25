"use client";

import { useEffect, useState } from "react";
import { useMovieStore, type MovieDNA } from "@/store/useMovieStore";
import { useSeriesStore, type SeriesDNA } from "@/store/useSeriesStore";
import {
  movieDnaToUniversal,
  seriesDnaToUniversal,
  type UniversalDna,
} from "@/lib/recommender/universalDna";
import Link from "next/link";

/**
 * DNA Uyumu Kartı — film/dizi detay sayfasında DNA Uyumu bölümünü doldurur.
 *
 * Strateji:
 *   1. useMovieStore/useSeriesStore'dan bu item'ın kütüphane DNA'sını al
 *   2. /api/profile/aggregate'den user aggregate DNA centroid'ini al
 *      (UniversalDna formatında: 6 eksen)
 *   3. Item DNA'yı (MovieDNA/SeriesDNA, 4 zorunlu + 4 opsiyonel eksen) da
 *      UniversalDna'ya normalize et — böylece eski eserlerde opsiyonel
 *      eksenler yokken null vektör değil, fallback'lerle vektör elde edilir.
 *   4. 6-eksen cosine similarity hesapla → 0-100 uyum
 *   5. Eksenleri TR etiketlerle göster
 */

interface Props {
  tmdbId: number;
  scope: "movies" | "series";
}

// UniversalDna eksenleri → TR label (radar etiketleriyle hizalı, kullanıcıya tanıdık)
const AXIS_LABELS: Record<keyof Omit<UniversalDna, "tags">, string> = {
  pacing: "Tempo",
  mood: "Duygusal Pozitiflik",
  complexity: "Karmaşıklık",
  intensity: "Duygusal Yoğunluk",
  realism: "Gerçekçilik",
  narrativeDensity: "Anlatı Yoğunluğu",
};

const AXIS_KEYS: (keyof Omit<UniversalDna, "tags">)[] = [
  "pacing",
  "mood",
  "complexity",
  "intensity",
  "realism",
  "narrativeDensity",
];

/** UniversalDna'nın 6 sayısal eksenini sırayla [pacing, mood, ...] vektörüne çevirir. */
function universalToVector(dna: UniversalDna | null | undefined): number[] | null {
  if (!dna) return null;
  const vec: number[] = [];
  for (const key of AXIS_KEYS) {
    const v = dna[key];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    vec.push(v);
  }
  return vec;
}

/** Cosine similarity, 0-1 → 0-100. */
function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

interface AxisDiff {
  key: keyof Omit<UniversalDna, "tags">;
  label: string;
  itemVal: number;
  userVal: number;
  diff: number;
}

export default function DnaCompatibilityCard({ tmdbId, scope }: Props) {
  const movieLibrary = useMovieStore((s) => s.movieLibrary);
  const seriesLibrary = useSeriesStore((s) => s.seriesLibrary);

  const [userDna, setUserDna] = useState<UniversalDna | null>(null);
  const [loading, setLoading] = useState(true);

  // Library item lookup
  const libItem =
    scope === "movies"
      ? movieLibrary.find((m) => m.tmdbId === tmdbId)
      : seriesLibrary.find((s) => s.tmdbId === tmdbId);

  // Item DNA → UniversalDna (opsiyonel eksenler için fallback'ler movieDnaToUniversal
  // içinde uygulanır; eski eserlerin DNA'sında dialogueDensity/realismLevel olmasa
  // bile null değil makul bir vektör çıkar)
  const itemDna: UniversalDna | null = libItem?.dna
    ? scope === "movies"
      ? movieDnaToUniversal(libItem.dna as MovieDNA)
      : seriesDnaToUniversal(libItem.dna as SeriesDNA)
    : null;

  // Fetch user aggregate DNA (UniversalDna)
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/profile/aggregate?scope=${scope}`, { method: "POST" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { aggregateDna?: UniversalDna | null } | null) => {
        if (cancelled) return;
        setUserDna(data?.aggregateDna ?? null);
      })
      .catch(() => {
        if (cancelled) return;
        setUserDna(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  // ── Calculate ──
  const itemVec = universalToVector(itemDna);
  const userVec = universalToVector(userDna);

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        <div className="h-2 bg-surface-raised rounded animate-pulse w-32" />
      </div>
    );
  }

  // No DNA available for this item in user's library
  if (!itemVec) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-4">
        <p className="text-xs text-text-secondary leading-relaxed mb-3">
          DNA Uyumu için bu {scope === "movies" ? "filmin" : "dizinin"} senin
          kütüphanende olması ve DNA analizinin tamamlanmış olması gerekir.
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

  if (!userVec) {
    return (
      <div className="rounded-xl border border-border bg-surface px-4 py-3">
        <p className="text-xs text-text-secondary leading-relaxed">
          Henüz kendi seyir DNA&apos;n yok. En az 5-6 izlediğin filme/diziye 7+ puan ver ve DNA
          analizi başlat.
        </p>
      </div>
    );
  }

  const score = Math.round(cosineSimilarity(itemVec, userVec) * 100);

  // Axis-level diffs (closest = aligned, biggest gap = divergent)
  const diffs: AxisDiff[] = AXIS_KEYS.map((key, i) => ({
    key,
    label: AXIS_LABELS[key] ?? key,
    itemVal: itemVec[i],
    userVal: userVec[i],
    diff: Math.abs(itemVec[i] - userVec[i]),
  }));
  const aligned = [...diffs].sort((a, b) => a.diff - b.diff).slice(0, 3);
  const divergent = [...diffs].sort((a, b) => b.diff - a.diff).slice(0, 2);

  const scoreColor =
    score >= 75
      ? "text-accent-green"
      : score >= 55
        ? "text-accent-yellow"
        : "text-text-tertiary";
  const scoreLabel =
    score >= 80
      ? "Zevkine birebir oturuyor"
      : score >= 65
        ? "Güçlü uyum"
        : score >= 50
          ? "Orta düzeyde uyum"
          : "Düşük uyum — yine de denemeye değer";

  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-4 space-y-3">
      {/* Score header */}
      <div className="flex items-baseline gap-3">
        <span className={`text-3xl font-semibold ${scoreColor}`}>%{score}</span>
        <span className="text-xs text-text-secondary">{scoreLabel}</span>
      </div>

      {/* Aligned axes */}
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
                title={`Sen: ${d.userVal.toFixed(1)} · Film: ${d.itemVal.toFixed(1)} · Fark: ${d.diff.toFixed(1)}`}
              >
                {d.label}{" "}
                <span className="text-text-tertiary">
                  ({d.diff > 0 ? "Δ" : ""}
                  {d.diff.toFixed(1)})
                </span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
