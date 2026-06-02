"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BackButton from "@/components/BackButton";

/**
 * /takvim — Yaklaşan içerikler + kullanıcının kişisel takvimi.
 * Hepsini takvime koymak yerine: "Yaklaşanlar"dan istediğini ekler, "Takvimim"de görür.
 */

interface Item {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year?: string;
  releaseDate: string;
  popularity?: number;
  mediaType?: string; // "movie" | "series" (me listesinde dolu)
}

type SortMode = "date" | "popular";

function fmtDate(d: string): string {
  if (!d) return "";
  try {
    return new Date(d + "T00:00:00").toLocaleDateString("tr-TR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return d;
  }
}

function daysUntil(d: string): number | null {
  if (!d) return null;
  const ms = new Date(d + "T00:00:00").getTime() - Date.now();
  return Math.ceil(ms / 86400000);
}

export default function TakvimPage() {
  const router = useRouter();
  const [scope, setScope] = useState<"movies" | "series">("movies");
  const [sortMode, setSortMode] = useState<SortMode>("date");
  const [upcoming, setUpcoming] = useState<Item[] | null>(null);
  const [mine, setMine] = useState<Item[]>([]);

  const shownUpcoming = upcoming
    ? [...upcoming].sort((a, b) =>
        sortMode === "date"
          ? a.releaseDate.localeCompare(b.releaseDate)
          : (b.popularity ?? 0) - (a.popularity ?? 0),
      )
    : null;
  const mediaType = scope === "movies" ? "movie" : "series";

  const mineKeys = new Set(mine.map((m) => `${m.mediaType}:${m.tmdbId}`));

  const loadMine = useCallback(() => {
    fetch("/api/calendar/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: Item[] } | null) => setMine(d?.items ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    // not: skeleton için reset, scope butonunun onClick'inde yapılır (lint: set-state-in-effect)
    let cancelled = false;
    fetch(`/api/calendar/upcoming?scope=${scope}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { items?: Item[] } | null) => {
        if (!cancelled) setUpcoming(d?.items ?? []);
      })
      .catch(() => {
        if (!cancelled) setUpcoming([]);
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  const add = async (it: Item) => {
    const optimistic: Item = { ...it, mediaType };
    setMine((prev) => [...prev, optimistic].sort((a, b) => a.releaseDate.localeCompare(b.releaseDate)));
    const res = await fetch("/api/calendar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tmdbId: it.tmdbId,
        mediaType,
        title: it.title,
        posterUrl: it.posterUrl,
        releaseDate: it.releaseDate,
      }),
    }).catch(() => null);
    if (!res || !res.ok) {
      setMine((prev) => prev.filter((m) => !(m.tmdbId === it.tmdbId && m.mediaType === mediaType)));
      if (res && res.status === 401) alert("Takvime eklemek için giriş yapmalısın.");
    }
  };

  const remove = async (tmdbId: number, mt: string) => {
    const prev = mine;
    setMine((p) => p.filter((m) => !(m.tmdbId === tmdbId && m.mediaType === mt)));
    const res = await fetch(`/api/calendar?tmdbId=${tmdbId}&mediaType=${mt}`, { method: "DELETE" }).catch(() => null);
    if (!res || !res.ok) setMine(prev);
  };

  const goDetail = (tmdbId: number, mt: string) =>
    router.push(`/${mt === "series" ? "series" : "movies"}/${tmdbId}`);

  return (
    <div className="min-h-screen bg-bg text-text-primary">
      <div className="max-w-5xl mx-auto px-4 py-8 pb-24">
        <BackButton fallback="/" />

        <header className="mt-4 mb-6">
          <p className="text-[10px] tracking-[0.15em] uppercase text-text-tertiary">Takvim</p>
          <h1 className="font-semibold text-2xl md:text-3xl leading-tight mt-1">Yaklaşan İçerikler</h1>
          <p className="text-xs text-text-tertiary mt-1.5 max-w-xl leading-relaxed">
            Çıkacak film ve dizileri gör; istediklerini takvimine ekle, hatırlatıcı listende dursun.
          </p>
        </header>

        {/* Takvimim */}
        {mine.length > 0 && (
          <section className="mb-10">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary border-b border-border pb-2 mb-4">
              Takvimim ({mine.length})
            </h2>
            <div className="flex flex-col gap-2">
              {mine.map((m) => {
                const du = daysUntil(m.releaseDate);
                return (
                  <div
                    key={`${m.mediaType}:${m.tmdbId}`}
                    className="flex items-center gap-3 rounded-xl border border-border bg-surface p-2.5"
                  >
                    <button onClick={() => goDetail(m.tmdbId, m.mediaType ?? "movie")} className="shrink-0">
                      {m.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={m.posterUrl} alt={m.title} className="w-10 h-[60px] object-cover rounded-md bg-surface-raised" />
                      ) : (
                        <div className="w-10 h-[60px] rounded-md bg-surface-raised" />
                      )}
                    </button>
                    <div className="flex-1 min-w-0">
                      <button
                        onClick={() => goDetail(m.tmdbId, m.mediaType ?? "movie")}
                        className="block text-left font-sans text-[13px] font-medium text-text-primary line-clamp-1 hover:text-accent-blue"
                      >
                        {m.title}
                      </button>
                      <p className="text-[11px] text-text-tertiary mt-0.5">
                        {fmtDate(m.releaseDate)}
                        {du != null && du >= 0 ? ` · ${du} gün kaldı` : ""}
                        {m.mediaType === "series" ? " · Dizi" : " · Film"}
                      </p>
                    </div>
                    <button
                      onClick={() => remove(m.tmdbId, m.mediaType ?? "movie")}
                      className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-text-tertiary hover:text-rose-400 hover:bg-surface-raised transition-colors"
                      aria-label="Takvimden çıkar"
                      title="Takvimden çıkar"
                    >
                      <span className="material-symbols-outlined text-[18px]">event_busy</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Yaklaşanlar */}
        <section>
          <div className="flex items-center justify-between border-b border-border pb-2 mb-4 gap-3 flex-wrap">
            <h2 className="text-xs font-semibold tracking-widest uppercase text-text-tertiary">Yaklaşanlar</h2>
            <div className="flex items-center gap-2">
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="bg-white border border-border text-text-primary text-[11px] rounded-lg px-2 py-1"
                aria-label="Sıralama"
              >
                <option value="date">Çıkış tarihine göre</option>
                <option value="popular">En çok merak edilen</option>
              </select>
              <div className="flex items-center gap-1 p-0.5 bg-surface-raised rounded-lg">
                {(["movies", "series"] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => {
                      if (s !== scope) setUpcoming(null);
                      setScope(s);
                    }}
                    className={`px-3 py-1 rounded-md text-[11px] font-medium transition-colors ${
                      scope === s ? "bg-white text-text-primary shadow-sm" : "text-text-secondary"
                    }`}
                  >
                    {s === "movies" ? "Filmler" : "Diziler"}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {shownUpcoming === null ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
              {Array.from({ length: 12 }).map((_, i) => (
                <div key={i} className="aspect-[2/3] rounded-xl bg-surface-raised animate-pulse" />
              ))}
            </div>
          ) : shownUpcoming.length === 0 ? (
            <p className="text-text-tertiary text-sm py-10">Yaklaşan içerik bulunamadı.</p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
              {shownUpcoming.map((it) => {
                const added = mineKeys.has(`${mediaType}:${it.tmdbId}`);
                const du = daysUntil(it.releaseDate);
                return (
                  <div key={it.tmdbId} className="flex flex-col gap-1.5">
                    <div
                      className="relative aspect-[2/3] rounded-xl overflow-hidden bg-surface-raised cursor-pointer group"
                      style={{ boxShadow: "0 4px 14px -4px oklch(0% 0 0 / 0.15)" }}
                      onClick={() => goDetail(it.tmdbId, mediaType)}
                    >
                      {it.posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={it.posterUrl} alt={it.title} className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform" loading="lazy" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary text-[10px]">
                          {it.title}
                        </div>
                      )}
                      {du != null && du >= 0 && (
                        <div className="absolute top-1.5 left-1.5 rounded-md bg-black/65 backdrop-blur-sm px-1.5 py-0.5">
                          <span className="text-[9px] font-semibold text-white">{du === 0 ? "Bugün" : `${du} gün`}</span>
                        </div>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!added) add(it);
                          else remove(it.tmdbId, mediaType);
                        }}
                        className={`absolute bottom-1.5 right-1.5 w-7 h-7 rounded-full flex items-center justify-center transition-colors ${
                          added ? "bg-emerald-500 text-white" : "bg-black/60 text-white hover:bg-black/80"
                        }`}
                        aria-label={added ? "Takvimden çıkar" : "Takvime ekle"}
                        title={added ? "Takvimde · çıkarmak için tıkla" : "Takvime ekle"}
                      >
                        <span className="material-symbols-outlined text-[16px]">{added ? "event_available" : "add"}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-text-primary font-medium leading-tight line-clamp-2">{it.title}</p>
                    <p className="text-[10px] text-text-tertiary">{fmtDate(it.releaseDate)}</p>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
