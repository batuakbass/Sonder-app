"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

/**
 * Detay sayfası — MDBList içgörüleri:
 *  - "MDBList Puanı": çoklu-platformu birleştiren tek skor (0-100).
 *  - "Puanlar": IMDb/RT/Letterboxd/Metacritic/Trakt... ayrı ayrı.
 *  - "Nerede izlenir": yayın platformları.
 *  - "Bu film şu listelerde": eserin dahil olduğu küratör listeleri (tıklanınca liste sayfası).
 * Hiç veri yoksa bölüm render edilmez.
 */

interface Rating {
  source: string;
  value: number | null;
  score: number | null;
  votes: number | null;
}
interface MediaInfo {
  score: number | null;
  scoreAverage: number | null;
  ratings: Rating[];
  streams: string[];
}
interface ListRef {
  id: string;
  title: string;
  curator: string | null;
  likes: number;
}

const RATING_META: Record<string, { label: string; fmt: (v: number) => string }> = {
  imdb: { label: "IMDb", fmt: (v) => v.toFixed(1) },
  tomatoes: { label: "Rotten Tomatoes", fmt: (v) => `%${Math.round(v)}` },
  popcorn: { label: "RT İzleyici", fmt: (v) => `%${Math.round(v)}` },
  metacritic: { label: "Metacritic", fmt: (v) => `${Math.round(v)}` },
  letterboxd: { label: "Letterboxd", fmt: (v) => `${v.toFixed(1)}/5` },
  trakt: { label: "Trakt", fmt: (v) => `%${Math.round(v)}` },
  tmdb: { label: "TMDB", fmt: (v) => `%${Math.round(v)}` },
  rogerebert: { label: "Roger Ebert", fmt: (v) => `${v.toFixed(1)}/4` },
};
const ORDER = ["imdb", "tomatoes", "popcorn", "metacritic", "letterboxd", "trakt", "tmdb", "rogerebert"];

function scoreColor(s: number): string {
  if (s >= 70) return "var(--accent-green)";
  if (s >= 50) return "var(--accent-orange)";
  return "var(--accent-blue)";
}

export default function MdbInsightsCard({ tmdbId, scope }: { tmdbId: number; scope: "movies" | "series" }) {
  const [info, setInfo] = useState<MediaInfo | null | undefined>(undefined);
  const [lists, setLists] = useState<ListRef[] | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/mdb/ratings?scope=${scope}&tmdbId=${tmdbId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { info?: MediaInfo | null } | null) => {
        if (!cancelled) setInfo(d?.info ?? null);
      })
      .catch(() => {
        if (!cancelled) setInfo(null);
      });
    fetch(`/api/curated-lists/for-item?scope=${scope}&tmdbId=${tmdbId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { lists?: ListRef[] } | null) => {
        if (!cancelled) setLists(d?.lists ?? []);
      })
      .catch(() => {
        if (!cancelled) setLists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [tmdbId, scope]);

  const ratings = (info?.ratings ?? [])
    .filter((r) => r.value != null && RATING_META[r.source])
    .sort((a, b) => ORDER.indexOf(a.source) - ORDER.indexOf(b.source));
  const combined = info?.score ?? null;
  const streams = info?.streams ?? [];

  if (info === undefined && lists === undefined) {
    return <div className="h-2 w-32 rounded bg-surface-raised animate-pulse" />;
  }
  if (combined == null && ratings.length === 0 && (!lists || lists.length === 0)) return null;

  return (
    <div className="space-y-5">
      {(combined != null || ratings.length > 0) && (
        <div>
          <h3 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">Puanlar</h3>
          <div className="flex flex-wrap items-stretch gap-2">
            {/* MDBList birleşik puanı — öne çıkan */}
            {combined != null && (
              <div
                className="flex flex-col justify-center rounded-xl px-4 py-2 border"
                style={{ borderColor: scoreColor(combined), background: "var(--surface)" }}
                title="MDBList'in tüm platform puanlarını birleştirdiği tek skor"
              >
                <span className="text-[9px] tracking-widest uppercase text-text-tertiary">MDBList Puanı</span>
                <span className="text-2xl font-bold tabular-nums leading-none" style={{ color: scoreColor(combined) }}>
                  %{combined}
                </span>
              </div>
            )}
            {ratings.map((r) => (
              <div
                key={r.source}
                className="flex flex-col justify-center rounded-lg border border-border bg-surface px-3 py-1.5"
                title={r.votes ? `${r.votes.toLocaleString("tr-TR")} oy` : undefined}
              >
                <span className="text-[10px] text-text-tertiary">{RATING_META[r.source].label}</span>
                <span className="text-sm font-bold tabular-nums text-text-primary">
                  {RATING_META[r.source].fmt(r.value as number)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {streams.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">Nerede İzlenir</h3>
          <div className="flex flex-wrap gap-1.5">
            {streams.slice(0, 10).map((s) => (
              <span key={s} className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] text-text-secondary">
                {s}
              </span>
            ))}
          </div>
        </div>
      )}

      {lists && lists.length > 0 && (
        <div>
          <h3 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary mb-3">
            Bu {scope === "movies" ? "film" : "dizi"} şu listelerde
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {lists.map((l) => (
              <Link
                key={l.id}
                href={`/listeler/${l.id}`}
                className="rounded-full border border-border bg-surface-raised px-2.5 py-1 text-[11px] text-text-secondary hover:text-text-primary hover:border-text-tertiary transition-colors"
                title={l.curator ? `@${l.curator}` : undefined}
              >
                {l.title}
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
