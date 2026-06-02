"use client";

import { useState } from "react";

/**
 * Global veri senkron butonları (admin paneli):
 *  - Küratör listelerini MDBList'ten çek (FAZ D)
 *  - IMDb puanlarını OMDb ile backfill et (film/dizi) — resumable, "done" olana dek döner.
 */
export default function DataSyncButtons() {
  const [loading, setLoading] = useState<string | null>(null);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const runSync = async () => {
    setLoading("sync");
    setStatus(null);
    try {
      const res = await fetch("/api/admin/sync-curated-lists", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxLists: 50, itemsPerList: 100 }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "Senkron başarısız.");
      const lists = d.listsUpserted ?? 0;
      const items = d.itemsUpserted ?? 0;
      // Gerçek hata metnini göster (tanı için) — sadece sayı değil.
      const warn =
        Array.isArray(d.errors) && d.errors.length ? ` — Hata: ${d.errors.join(" | ")}` : "";
      setStatus({
        type: lists > 0 ? "success" : "error",
        message: `Listeler: ${lists} liste · ${items} yapım${warn}`,
      });
    } catch (e) {
      setStatus({ type: "error", message: e instanceof Error ? e.message : "Hata." });
    } finally {
      setLoading(null);
    }
  };

  const runBackfill = async (scope: "movies" | "series") => {
    setLoading(`imdb-${scope}`);
    setStatus(null);
    const label = scope === "movies" ? "film" : "dizi";
    try {
      let done = 0;
      let total = 0;
      let prev = -1;
      let guard = 0;
      while (guard++ < 300) {
        const res = await fetch("/api/admin/backfill-external-ratings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scope, batchSize: 25 }),
        });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || "Backfill başarısız.");
        done = d.done ?? 0;
        total = d.total ?? 0;
        setStatus({ type: "success", message: `IMDb ${label}: ${done}/${total} işleniyor…` });
        if (d.status === "done" || (total > 0 && done >= total) || done === prev) break;
        prev = done;
        await new Promise((r) => setTimeout(r, 300));
      }
      setStatus({ type: "success", message: `IMDb ${label} tamamlandı: ${done}/${total}.` });
    } catch (e) {
      setStatus({ type: "error", message: e instanceof Error ? e.message : "Hata." });
    } finally {
      setLoading(null);
    }
  };

  const btn =
    "rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition-all disabled:opacity-50 flex items-center gap-1.5";

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button onClick={runSync} disabled={loading !== null} className={`${btn} bg-sky-600/80 hover:bg-sky-500`}>
          {loading === "sync" ? "Listeler çekiliyor…" : "Küratör Listelerini Senkronla (MDBList)"}
        </button>
        <button
          onClick={() => runBackfill("movies")}
          disabled={loading !== null}
          className={`${btn} bg-amber-600/80 hover:bg-amber-500`}
        >
          {loading === "imdb-movies" ? "Film IMDb çekiliyor…" : "IMDb Puanları: Filmler"}
        </button>
        <button
          onClick={() => runBackfill("series")}
          disabled={loading !== null}
          className={`${btn} bg-amber-600/80 hover:bg-amber-500`}
        >
          {loading === "imdb-series" ? "Dizi IMDb çekiliyor…" : "IMDb Puanları: Diziler"}
        </button>
      </div>
      {status && (
        <div
          className={`rounded-lg p-2.5 text-xs font-medium leading-relaxed ${
            status.type === "success"
              ? "border border-emerald-800 bg-emerald-950/40 text-emerald-400"
              : "border border-red-800 bg-red-950/40 text-red-400"
          }`}
        >
          {status.message}
        </div>
      )}
    </div>
  );
}
