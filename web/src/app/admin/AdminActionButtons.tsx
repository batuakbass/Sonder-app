"use client";

import { useState } from "react";

interface AdminActionButtonsProps {
  userId: string;
  userEmail: string;
}

interface DnaBatchItem {
  id: string;
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
}

export default function AdminActionButtons({ userId, userEmail }: AdminActionButtonsProps) {
  const [loading, setLoading] = useState<"movies" | "series" | "both" | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const chunkArray = <T,>(arr: T[], size: number): T[][] => {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  };

  const executeScopeAnalysis = async (
    targetScope: "movies" | "series",
    updateProgressOffset: number,
    totalItemsCount: number
  ): Promise<{ success: number; failed: number }> => {
    // 1. Fetch items without DNA for the target user
    const listRes = await fetch("/api/admin/items-without-dna", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, scope: targetScope }),
    });

    if (!listRes.ok) {
      const errData = await listRes.json();
      throw new Error(errData.error || `${targetScope} listesi alınamadı.`);
    }

    const { items } = (await listRes.json()) as { items: DnaBatchItem[] };
    if (items.length === 0) {
      return { success: 0, failed: 0 };
    }

    // 2. Chunk items into small batches (4) — sync endpoint, bireysel buton ile aynı
    //    kalitede per-item analyzeDnaOne çalıştırır (validator + outlier düzeltme).
    //    Per-item çağrı yavaş olduğundan 60sn bütçesine sığacak küçük parça.
    const batches = chunkArray(items, 4);
    let successCount = 0;
    let failedCount = 0;
    let processed = 0;

    // Tek senkron endpoint: hem film hem dizi için aynı (scope body'de gönderilir).
    const apiPath = "/api/admin/recompute-dna-sync";

    for (const batch of batches) {
      // Show progress
      setProgress({
        current: updateProgressOffset + processed,
        total: totalItemsCount,
      });

      // Per-item paritesi olan senkron endpoint'i çağır
      const batchRes = await fetch(apiPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: targetScope,
          items: batch.map((it) => ({
            tmdbId: it.tmdbId,
            title: it.title,
            userRating: it.userRating,
            userReview: it.userReview,
            userTags: it.userTags,
            customLists: it.customLists,
          })),
        }),
      });

      if (!batchRes.ok) {
        // Tolerated batch error, mark items as failed and proceed
        failedCount += batch.length;
        processed += batch.length;
        continue;
      }

      const result = (await batchRes.json()) as {
        dnas: Record<string, any>;
        failedIds: number[];
      };

      const dnasMap = result.dnas ?? {};
      const failedIds = new Set(result.failedIds ?? []);

      // Prepare updates payload for our persist endpoint
      const updates = [];
      for (const item of batch) {
        if (failedIds.has(item.tmdbId)) continue;
        const dna = dnasMap[String(item.tmdbId)];
        if (!dna) continue;

        const hasUserSignal = Boolean(
          item.userRating ||
          item.userReview ||
          (item.userTags && item.userTags.length > 0) ||
          (item.customLists && item.customLists.length > 0)
        );

        updates.push({
          id: item.id,
          tmdbId: item.tmdbId,
          dna,
          hasUserSignal,
        });
      }

      if (updates.length > 0) {
        // Persist to database securely
        const persistRes = await fetch("/api/admin/persist-dna", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            scope: targetScope,
            updates,
          }),
        });

        if (persistRes.ok) {
          successCount += updates.length;
          failedCount += batch.length - updates.length;
        } else {
          failedCount += batch.length;
        }
      } else {
        failedCount += batch.length;
      }

      processed += batch.length;

      // Small cooldown delay between batches to respect API limits
      await new Promise((r) => setTimeout(r, 800));
    }

    return { success: successCount, failed: failedCount };
  };

  const triggerReanalysis = async (scope: "movies" | "series" | "both") => {
    const scopeLabel = scope === "both" ? "tüm film ve dizi" : scope === "movies" ? "film" : "dizi";
    if (!confirm(`${userEmail} kullanıcısının ${scopeLabel} DNA verilerini sıfırlayıp tarayıcınız üzerinden toplu analiz başlatmak istediğinize emin misiniz? (Bu işlem birkaç dakika sürebilir ve tarayıcınızı kapatmamanız gerekir.)`)) {
      return;
    }

    setLoading(scope);
    setStatus(null);
    setProgress(null);

    try {
      // 1. Reset user DNA column to NULL in the database
      const resetRes = await fetch("/api/admin/reanalyze-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, scope }),
      });

      if (!resetRes.ok) {
        const errData = await resetRes.json();
        throw new Error(errData.error || "DNA sıfırlama işlemi başarısız.");
      }

      // 2. Fetch total items that need analysis
      let totalItems = 0;
      let moviesCount = 0;
      let seriesCount = 0;

      if (scope === "movies" || scope === "both") {
        const listRes = await fetch("/api/admin/items-without-dna", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, scope: "movies" }),
        });
        if (listRes.ok) {
          const { items } = await listRes.json();
          moviesCount = items.length;
          totalItems += moviesCount;
        }
      }

      if (scope === "series" || scope === "both") {
        const listRes = await fetch("/api/admin/items-without-dna", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId, scope: "series" }),
        });
        if (listRes.ok) {
          const { items } = await listRes.json();
          seriesCount = items.length;
          totalItems += seriesCount;
        }
      }

      if (totalItems === 0) {
        setStatus({
          type: "success",
          message: "Kütüphanede analiz edilecek içerik bulunamadı veya hepsi zaten analiz edilmiş.",
        });
        return;
      }

      let totalSuccess = 0;
      let totalFailed = 0;

      // 3. Process Movies
      if (scope === "movies" || scope === "both") {
        const { success, failed } = await executeScopeAnalysis("movies", 0, totalItems);
        totalSuccess += success;
        totalFailed += failed;
      }

      // 4. Process Series
      if (scope === "series" || scope === "both") {
        const { success, failed } = await executeScopeAnalysis("series", moviesCount, totalItems);
        totalSuccess += success;
        totalFailed += failed;
      }

      setProgress({ current: totalItems, total: totalItems });
      setStatus({
        type: "success",
        message: `İşlem tamamlandı! ${totalSuccess} içerik başarıyla analiz edildi, ${totalFailed} içerik başarısız oldu. Grafikleri görmek için sayfayı yenileyebilirsiniz!`,
      });
    } catch (err) {
      setStatus({
        type: "error",
        message: err instanceof Error ? err.message : "Bilinmeyen bir hata oluştu.",
      });
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="flex flex-col space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => triggerReanalysis("movies")}
          disabled={loading !== null}
          className="rounded-lg bg-indigo-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-indigo-500 disabled:opacity-50 flex items-center gap-1.5"
        >
          {loading === "movies" ? (
            <>
              <div className="h-2.5 w-2.5 animate-spin rounded-full border border-white border-t-transparent" />
              Filmler Analiz Ediliyor...
            </>
          ) : (
            "Filmleri Sıfırla & Analiz Et"
          )}
        </button>

        <button
          onClick={() => triggerReanalysis("series")}
          disabled={loading !== null}
          className="rounded-lg bg-pink-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-pink-500 disabled:opacity-50 flex items-center gap-1.5"
        >
          {loading === "series" ? (
            <>
              <div className="h-2.5 w-2.5 animate-spin rounded-full border border-white border-t-transparent" />
              Diziler Analiz Ediliyor...
            </>
          ) : (
            "Dizileri Sıfırla & Analiz Et"
          )}
        </button>

        <button
          onClick={() => triggerReanalysis("both")}
          disabled={loading !== null}
          className="rounded-lg bg-emerald-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-emerald-500 disabled:opacity-50 flex items-center gap-1.5"
        >
          {loading === "both" ? (
            <>
              <div className="h-2.5 w-2.5 animate-spin rounded-full border border-white border-t-transparent" />
              Tümü Analiz Ediliyor...
            </>
          ) : (
            "Hepsini Sıfırla & Analiz Et"
          )}
        </button>
      </div>

      {progress && (
        <div className="mt-2 w-full bg-zinc-900 rounded-lg p-3 border border-zinc-800 space-y-2">
          <div className="flex justify-between text-[11px] font-bold text-zinc-400">
            <span>Yapay Zeka Analiz İlerlemesi</span>
            <span className="text-white">
              {progress.current} / {progress.total}
            </span>
          </div>
          <div className="w-full bg-zinc-800 rounded-full h-2 overflow-hidden border border-zinc-700/50">
            <div
              className="h-full bg-indigo-500 rounded-full transition-all duration-300 shadow-[0_0_8px_rgba(99,102,241,0.5)]"
              style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {status && (
        <div
          className={`mt-2 rounded-lg p-3 text-xs font-medium leading-relaxed ${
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
