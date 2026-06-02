"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/**
 * "Listeler" — küratör/tema listeleri (MDBList vb. insan seçkisi). Keşfet algoritmasından
 * bağımsız: her başlık altında küratörün seçtiği filmler/diziler yatay sıralanır.
 */

interface CuratedItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
}

interface CuratedList {
  id: string;
  title: string;
  theme: string | null;
  description: string | null;
  curator: string | null;
  itemCount: number;
  likes: number;
  items: CuratedItem[];
}

export default function CuratedListsView({ scope }: { scope: "movies" | "series" }) {
  const router = useRouter();
  const [lists, setLists] = useState<CuratedList[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/curated-lists?scope=${scope}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { lists?: CuratedList[] } | null) => {
        if (!cancelled) setLists(d?.lists ?? []);
      })
      .catch(() => {
        if (!cancelled) setLists([]);
      });
    return () => {
      cancelled = true;
    };
  }, [scope]);

  // Yükleniyor
  if (lists === null) {
    return (
      <div className="flex flex-col gap-6">
        {[1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <div className="h-3 w-40 rounded bg-surface-raised animate-pulse" />
            <div className="flex gap-3 overflow-hidden">
              {[1, 2, 3, 4, 5].map((j) => (
                <div key={j} className="w-[96px] h-[144px] rounded-xl bg-surface-raised animate-pulse shrink-0" />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  }

  // Boş
  if (lists.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="material-symbols-outlined text-[44px] text-text-tertiary">format_list_bulleted</span>
        <p className="font-sans text-[15px] font-semibold text-text-primary">Henüz küratör listesi yok</p>
        <p className="font-sans text-[12px] text-text-tertiary max-w-[280px] leading-relaxed">
          Sinefiller tarafından oluşturulmuş tema listeleri burada görünecek. (Admin senkronu çalıştırılınca dolar.)
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="text-center">
        <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">Listeler — İnsan Seçkisi</p>
        <p className="text-[11px] text-text-secondary max-w-[300px] mx-auto mt-1 leading-relaxed">
          Algoritma değil; sinefiller ve topluluk tarafından temalara göre derlenmiş hazır listeler.
        </p>
      </div>

      {lists.map((list) => (
        <section key={list.id}>
          <div className="flex items-end justify-between mb-3 gap-2">
            <div className="min-w-0">
              <h2 className="font-sans text-[15px] font-semibold text-text-primary leading-tight line-clamp-2">
                {list.title}
              </h2>
              <p className="font-sans text-[10px] text-text-tertiary mt-0.5">
                {list.itemCount} yapım{list.curator ? ` · ${list.curator}` : ""}
                {list.likes > 0 ? ` · ♥ ${list.likes}` : ""}
              </p>
            </div>
            <Link
              href={`/listeler/${list.id}`}
              className="shrink-0 flex items-center gap-0.5 text-[10px] font-sans text-text-secondary hover:text-text-primary transition-colors"
            >
              Tümü <span className="material-symbols-outlined text-[13px]">arrow_forward_ios</span>
            </Link>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-1 -mx-4 px-4 [&::-webkit-scrollbar]:hidden">
            {list.items.map((it) => (
              <button
                key={it.tmdbId}
                onClick={() => router.push(`/${scope}/${it.tmdbId}`)}
                className="flex-shrink-0 w-[96px] flex flex-col gap-1 text-left group"
              >
                <div
                  className="relative w-[96px] h-[144px] rounded-xl overflow-hidden bg-surface-raised transition-transform duration-300 group-hover:scale-[1.04]"
                  style={{ boxShadow: "0 4px 14px -4px oklch(0% 0 0 / 0.15)" }}
                >
                  {it.posterUrl ? (
                    <img src={it.posterUrl} alt={it.title} className="w-full h-full object-cover" loading="lazy" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary text-[9px]">
                      {it.title}
                    </div>
                  )}
                </div>
                <p className="font-sans text-[10px] text-text-primary font-medium line-clamp-2 leading-tight">{it.title}</p>
                {it.year && <p className="font-sans text-[9px] text-text-tertiary">{it.year}</p>}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
