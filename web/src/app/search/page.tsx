"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { SearchResult } from "@/components/SearchOmnibox";

const RECENT_KEY = "sondera.search.recent.v1";
const RECENT_LIMIT = 8;

const POPULAR_HINTS = [
  "Christopher Nolan",
  "Inception",
  "Breaking Bad",
  "Tarantino",
  "Studio Ghibli",
  "Drama",
];

const KIND_BADGE: Record<SearchResult["kind"], { label: string; bg: string; fg: string }> = {
  movie:  { label: "FİLM",   bg: "rgba(255,153,51,0.18)",  fg: "var(--accent-orange)" },
  series: { label: "DİZİ",   bg: "rgba(64,188,244,0.18)",  fg: "var(--accent-blue)"   },
  person: { label: "KİŞİ",   bg: "rgba(0,192,48,0.18)",    fg: "var(--accent-green)"  },
};

function deptLabel(kind: SearchResult["kind"], dept?: string): string {
  if (kind !== "person" || !dept) return KIND_BADGE[kind].label;
  if (dept === "Directing") return "YÖN";
  if (dept === "Acting") return "OYUNCU";
  if (dept === "Writing") return "YAZAR";
  if (dept === "Production") return "YAPIM";
  return "KİŞİ";
}

export default function SearchPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const reqIdRef = useRef(0);

  // Load recent on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          setRecent(parsed.filter((x): x is string => typeof x === "string").slice(0, RECENT_LIMIT));
        }
      }
    } catch {
      // ignore
    }
    inputRef.current?.focus();
  }, []);

  // Debounced search
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const id = ++reqIdRef.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search/unified?q=${encodeURIComponent(q)}&limit=20`,
          { cache: "no-store" },
        );
        if (!res.ok) {
          if (id === reqIdRef.current) {
            setResults([]);
            setLoading(false);
          }
          return;
        }
        const data = (await res.json()) as { results: SearchResult[] };
        if (id !== reqIdRef.current) return;
        setResults(data.results);
        setLoading(false);
      } catch {
        if (id === reqIdRef.current) {
          setResults([]);
          setLoading(false);
        }
      }
    }, 280);
    return () => clearTimeout(t);
  }, [query]);

  const pushRecent = useCallback((q: string) => {
    if (!q.trim()) return;
    setRecent((prev) => {
      const dedup = [q, ...prev.filter((x) => x !== q)].slice(0, RECENT_LIMIT);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(dedup));
      } catch {
        // ignore
      }
      return dedup;
    });
  }, []);

  const clearRecent = useCallback(() => {
    setRecent([]);
    try {
      localStorage.removeItem(RECENT_KEY);
    } catch {
      // ignore
    }
  }, []);

  const handleSelect = useCallback(
    (item: SearchResult) => {
      pushRecent(query.trim());
      router.push(item.href);
    },
    [pushRecent, query, router],
  );

  const showEmptyState = query.trim().length === 0;
  const showNoResults = !showEmptyState && !loading && results.length === 0;

  return (
    <div
      className="min-h-screen page-enter"
      style={{ backgroundColor: "var(--bg)" }}
    >
      <div className="app-container py-4">
        {/* Sticky input */}
        <div
          className="sticky top-0 z-10 -mx-4 px-4 md:-mx-6 md:px-6 lg:-mx-8 lg:px-8 pb-3"
          style={{ backgroundColor: "var(--bg)" }}
        >
          <div
            className="flex items-center gap-2 rounded-2xl px-3"
            style={{
              height: 48,
              backgroundColor: "var(--surface-raised)",
              border: "1px solid var(--border)",
            }}
          >
            <span
              className="material-symbols-outlined text-[20px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              search
            </span>
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Film, dizi, kişi ara…"
              className="flex-1 bg-transparent outline-none font-sans text-[14px]"
              style={{ color: "var(--text-primary)" }}
            />
            {query && (
              <button
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-surface-hover"
                aria-label="Temizle"
              >
                <span
                  className="material-symbols-outlined text-[16px]"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  close
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Empty state — recent + popular */}
        {showEmptyState && (
          <div className="mt-4 space-y-6">
            {recent.length > 0 && (
              <section>
                <div className="mb-2 flex items-center justify-between">
                  <h3
                    className="font-sans text-[10px] tracking-[0.15em] uppercase"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    Son Aramalar
                  </h3>
                  <button
                    onClick={clearRecent}
                    className="font-sans text-[11px]"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    Temizle
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {recent.map((q) => (
                    <button
                      key={q}
                      onClick={() => setQuery(q)}
                      className="rounded-full px-3 py-1.5 font-sans text-[12px] transition-colors"
                      style={{
                        backgroundColor: "var(--surface-raised)",
                        color: "var(--text-primary)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section>
              <h3
                className="mb-2 font-sans text-[10px] tracking-[0.15em] uppercase"
                style={{ color: "var(--text-tertiary)" }}
              >
                Popüler
              </h3>
              <div className="flex flex-wrap gap-2">
                {POPULAR_HINTS.map((q) => (
                  <button
                    key={q}
                    onClick={() => setQuery(q)}
                    className="rounded-full px-3 py-1.5 font-sans text-[12px] transition-colors"
                    style={{
                      backgroundColor: "transparent",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>

            <p
              className="mt-8 text-center font-sans text-[11px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              Film, dizi, oyuncu veya yönetmen ara.
            </p>
          </div>
        )}

        {/* Loading */}
        {loading && (
          <div
            className="mt-6 text-center font-sans text-[13px]"
            style={{ color: "var(--text-tertiary)" }}
          >
            Aranıyor…
          </div>
        )}

        {/* No results */}
        {showNoResults && (
          <div
            className="mt-12 text-center"
            style={{ color: "var(--text-tertiary)" }}
          >
            <p className="font-sans text-[13px]">
              &quot;{query}&quot; için sonuç bulunamadı.
            </p>
          </div>
        )}

        {/* Results list */}
        {!loading && results.length > 0 && (
          <ul className="mt-3 divide-y" style={{ borderColor: "var(--border-subtle)" }}>
            {results.map((r) => (
              <SearchResultRow key={`${r.kind}-${r.tmdbId}`} item={r} onClick={() => handleSelect(r)} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SearchResultRow({
  item,
  onClick,
}: {
  item: SearchResult;
  onClick: () => void;
}) {
  const badge = KIND_BADGE[item.kind];
  const label = deptLabel(item.kind, item.dept);
  return (
    <li>
      <button
        onClick={onClick}
        className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-surface-raised"
      >
        <div
          className="relative shrink-0 overflow-hidden rounded-lg"
          style={{ width: 56, height: 80, backgroundColor: "var(--surface-raised)" }}
        >
          {item.posterUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.posterUrl}
              alt=""
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center"
              style={{ color: "var(--text-tertiary)" }}
            >
              <span className="material-symbols-outlined text-[22px]">
                {item.kind === "person" ? "person" : "movie"}
              </span>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p
              className="truncate font-sans text-[14px] font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {item.title}
            </p>
            <span
              className="shrink-0 rounded px-1.5 py-0.5 font-sans text-[9px] font-bold tracking-[0.10em]"
              style={{ backgroundColor: badge.bg, color: badge.fg }}
            >
              {label}
            </span>
          </div>
          {item.subtitle && (
            <p
              className="mt-1 truncate font-sans text-[12px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              {item.subtitle}
            </p>
          )}
        </div>
        <span
          className="material-symbols-outlined shrink-0 text-[18px]"
          style={{ color: "var(--text-tertiary)" }}
        >
          chevron_right
        </span>
      </button>
    </li>
  );
}
