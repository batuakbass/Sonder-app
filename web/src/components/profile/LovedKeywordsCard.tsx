"use client";

import { useEffect, useState } from "react";

interface TagEntry {
  tag: string;
  frequency: number;
}

interface Props {
  scope: "movies" | "series";
}

export default function LovedKeywordsCard({ scope }: Props) {
  const [tags, setTags] = useState<TagEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalAnalyzed, setTotalAnalyzed] = useState(0);

  useEffect(() => {
    setLoading(true);
    setTags([]);
    setTotalAnalyzed(0);

    fetch(`/api/user/canonical-tags?scope=${scope}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { tags: TagEntry[]; totalAnalyzed: number } | null) => {
        if (data) {
          setTags(data.tags ?? []);
          setTotalAnalyzed(data.totalAnalyzed ?? 0);
        }
      })
      .catch(() => {
        // silently ignore
      })
      .finally(() => setLoading(false));
  }, [scope]);

  return (
    <div
      className="rounded-2xl bg-white border border-[#E5E7EB] p-6"
      style={{ boxShadow: "0 1px 4px oklch(0% 0 0 / 0.06)" }}
    >
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#9CA3AF]">
          Sevdiğin Kelimeler
        </h3>
        {totalAnalyzed > 0 && (
          <span className="font-sans text-[9px] text-[#9CA3AF]">
            {totalAnalyzed} içerikten
          </span>
        )}
      </div>

      {loading ? (
        <div className="flex flex-wrap gap-1.5">
          {[...Array(8)].map((_, i) => (
            <div
              key={i}
              className="h-5 bg-[#F1F5F9] rounded-full animate-pulse"
              style={{ width: `${40 + (i % 4) * 20}px` }}
            />
          ))}
        </div>
      ) : tags.length === 0 ? (
        <p className="font-sans text-[11px] text-[#6B7280] leading-relaxed">
          Kanonik kelimeler henüz oluşmadı — kütüphanenizi analiz ettikçe burada görünür.
        </p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {tags.slice(0, 15).map((t) => {
            const maxFreq = tags[0]?.frequency ?? 1;
            const size = Math.max(0.5, t.frequency / maxFreq);
            return (
              <span
                key={t.tag}
                className="px-2.5 py-1 rounded-full border border-[#E5E7EB] text-[#374151] text-[10px] font-sans"
                style={{
                  backgroundColor: `rgba(212, 184, 134, ${size * 0.25})`,
                  borderColor: size > 0.7 ? "#D4B886" : "#E5E7EB",
                }}
                title={`${t.tag} (×${Math.round(t.frequency)})`}
              >
                {t.tag}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
