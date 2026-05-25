"use client";

import { useState } from "react";

export default function FlushDnaCacheButton() {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<string[] | null>(null);

  const handleFlush = async (clearUserDna: boolean) => {
    if (loading) return;
    const label = clearUserDna
      ? "Cache + kütüphane DNA'ları silinecek. Devam?"
      : "DNA cache temizlenecek. Devam?";
    if (!confirm(label)) return;

    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/admin/flush-dna-cache", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearUserDna }),
      });
      const data = await res.json();
      setResult(data.results ?? [data.error ?? "Bilinmeyen hata"]);
    } catch (err) {
      setResult(["Bağlantı hatası"]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-3">
      <h3 className="text-sm font-semibold text-zinc-300">DNA Cache Yönetimi</h3>
      <p className="text-xs text-zinc-500 leading-relaxed">
        Global <code className="text-zinc-400">dna_profiles</code> cache&apos;ini temizler.
        &quot;Kütüphane DNA Sıfırla&quot; seçeneği ayrıca senin movies/series tablolarındaki
        DNA&apos;ları da NULL yapar — sonra toplu analiz ile baştan çıkartabilirsin.
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => handleFlush(false)}
          disabled={loading}
          className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-sm font-medium text-white transition disabled:opacity-50"
        >
          {loading ? "İşleniyor..." : "Sadece Cache Temizle"}
        </button>
        <button
          onClick={() => handleFlush(true)}
          disabled={loading}
          className="rounded-lg bg-red-600 hover:bg-red-500 px-4 py-2 text-sm font-medium text-white transition disabled:opacity-50"
        >
          {loading ? "İşleniyor..." : "Cache + Kütüphane DNA Sıfırla"}
        </button>
      </div>
      {result && (
        <div className="rounded-lg bg-zinc-950 border border-zinc-800 p-3 space-y-1">
          {result.map((r, i) => (
            <p key={i} className="text-xs text-zinc-300">{r}</p>
          ))}
        </div>
      )}
    </div>
  );
}
