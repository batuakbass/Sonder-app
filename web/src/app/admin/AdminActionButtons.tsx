"use client";

import { useState } from "react";

interface AdminActionButtonsProps {
  userId: string;
  userEmail: string;
}

export default function AdminActionButtons({ userId, userEmail }: AdminActionButtonsProps) {
  const [loading, setLoading] = useState<"movies" | "series" | "both" | null>(null);
  const [status, setStatus] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const triggerReanalysis = async (scope: "movies" | "series" | "both") => {
    if (!confirm(`${userEmail} kullanıcısının ${scope === "both" ? "tüm film ve dizi" : scope === "movies" ? "film" : "dizi"} DNA verilerini sıfırlayıp baştan analiz ettirmek istediğinize emin misiniz?`)) {
      return;
    }

    setLoading(scope);
    setStatus(null);

    try {
      const res = await fetch("/api/admin/reanalyze-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, scope }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "İşlem başarısız oldu.");
      }

      setStatus({
        type: "success",
        message: `${scope === "both" ? "Tüm" : scope === "movies" ? "Film" : "Dizi"} DNA'ları sıfırlandı ve Inngest arka plan analizi başarıyla tetiklendi!`,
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
          className="rounded-lg bg-indigo-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-indigo-500 disabled:opacity-50"
        >
          {loading === "movies" ? "Filmler Sıfırlanıyor..." : "Filmleri Sıfırla & Analiz Et"}
        </button>

        <button
          onClick={() => triggerReanalysis("series")}
          disabled={loading !== null}
          className="rounded-lg bg-pink-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-pink-500 disabled:opacity-50"
        >
          {loading === "series" ? "Diziler Sıfırlanıyor..." : "Dizileri Sıfırla & Analiz Et"}
        </button>

        <button
          onClick={() => triggerReanalysis("both")}
          disabled={loading !== null}
          className="rounded-lg bg-emerald-600/80 px-3 py-1.5 text-xs font-semibold text-white transition-all hover:bg-emerald-500 disabled:opacity-50"
        >
          {loading === "both" ? "Hepsi Sıfırlanıyor..." : "Hepsini Sıfırla & Analiz Et"}
        </button>
      </div>

      {status && (
        <div
          className={`mt-2 rounded-lg p-2 text-xs font-medium ${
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
