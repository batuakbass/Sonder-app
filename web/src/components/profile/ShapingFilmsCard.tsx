"use client";

import Link from "next/link";

export interface ShapingFilmEntry {
  tmdbId: number;
  scope: "movies" | "series";
  title: string | null;
  rating: number;
  shapingScore: number; // 0-100
}

/**
 * #6 Bilinç katmanı — "Seni En Çok Şekillendiren Filmler".
 * Skor = puan ağırlığı × DNA'nın profil centroid'inden uzaklığı. Yüksek puanlı +
 * ayırt edici eserler profili en çok çeker. Kullanıcıya "neden bu profil?" sezgisi.
 */
export default function ShapingFilmsCard({
  films,
  scope,
}: {
  films: ShapingFilmEntry[] | null | undefined;
  scope: "movies" | "series" | "music" | "cross-domain";
}) {
  if (!films || films.length === 0) return null;
  const label = scope === "series" ? "Diziler" : "Filmler";

  return (
    <div
      className="rounded-2xl p-5"
      style={{ background: "var(--surface-raised)", border: "1px solid var(--border)" }}
    >
      <p className="text-[10px] font-semibold tracking-widest uppercase mb-1" style={{ color: "var(--text-tertiary)" }}>
        Seni En Çok Şekillendiren {label}
      </p>
      <p className="text-[11px] mb-4" style={{ color: "var(--text-tertiary)" }}>
        Yüksek puan verdiğin + ortalamandan en ayırt edici eserler — DNA profilini en çok bunlar çekiyor.
      </p>
      <div className="flex flex-col gap-2.5">
        {films.map((f, i) => {
          const href = `/${f.scope === "series" ? "series" : "movies"}/${f.tmdbId}`;
          return (
            <Link
              key={`${f.scope}-${f.tmdbId}`}
              href={href}
              className="flex items-center gap-3 group"
            >
              <span
                className="w-5 text-center text-xs font-bold tabular-nums"
                style={{ color: "var(--text-tertiary)" }}
              >
                {i + 1}
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-sm truncate group-hover:underline"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {f.title || `#${f.tmdbId}`}
                  </span>
                  {f.rating != null && (
                    <span className="text-[11px] tabular-nums flex-shrink-0" style={{ color: "var(--accent-orange)" }}>
                      ★ {f.rating}
                    </span>
                  )}
                </div>
                <div
                  className="mt-1 h-1.5 rounded-full overflow-hidden"
                  style={{ background: "var(--surface)" }}
                >
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${f.shapingScore}%`, background: "var(--accent-green)" }}
                  />
                </div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
