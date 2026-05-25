"use client";

/* eslint-disable react-hooks/set-state-in-effect */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

export interface SearchResult {
  kind: "movie" | "series" | "person";
  tmdbId: number;
  title: string;
  subtitle?: string;
  posterUrl: string | null;
  year?: number;
  dept?: string;
  href: string;
  relevance: number;
}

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

interface Props {
  variant?: "desktop" | "mobile";
  /** Mobile sayfada autoFocus, dropdown yok — sonuçlar dışarıdaki listede gösterilir. */
  onResults?: (results: SearchResult[], query: string, loading: boolean) => void;
  autoFocus?: boolean;
  placeholder?: string;
}

export default function SearchOmnibox({
  variant = "desktop",
  onResults,
  autoFocus = false,
  placeholder = "Film, dizi, kişi ara…",
}: Props) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const reqIdRef = useRef(0);

  // Debounced fetch
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setLoading(false);
      onResults?.([], "", false);
      return;
    }
    setLoading(true);
    onResults?.(results, q, true);
    const id = ++reqIdRef.current;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search/unified?q=${encodeURIComponent(q)}&limit=12`,
          { cache: "no-store" },
        );
        if (!res.ok) {
          if (id === reqIdRef.current) {
            setResults([]);
            setLoading(false);
            onResults?.([], q, false);
          }
          return;
        }
        const data = (await res.json()) as { results: SearchResult[] };
        if (id !== reqIdRef.current) return;
        setResults(data.results);
        setLoading(false);
        setActiveIndex(-1);
        onResults?.(data.results, q, false);
      } catch {
        if (id === reqIdRef.current) {
          setResults([]);
          setLoading(false);
          onResults?.([], q, false);
        }
      }
    }, 250);
    return () => clearTimeout(t);
    // results purposely excluded to avoid re-trigger loop
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  // Outside click close (desktop)
  useEffect(() => {
    if (variant !== "desktop") return;
    function onClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setFocused(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [variant]);

  // Cmd/Ctrl+K to focus desktop search
  useEffect(() => {
    if (variant !== "desktop") return;
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [variant]);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const navigateTo = useCallback(
    (item: SearchResult) => {
      setOpen(false);
      setQuery("");
      setResults([]);
      router.push(item.href);
    },
    [router],
  );

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      (e.target as HTMLInputElement).blur();
      return;
    }
    if (variant === "mobile") return;
    if (!results.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
      setOpen(true);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
      setOpen(true);
    } else if (e.key === "Enter") {
      const idx = activeIndex >= 0 ? activeIndex : 0;
      const item = results[idx];
      if (item) {
        e.preventDefault();
        navigateTo(item);
      }
    }
  };

  const isDesktop = variant === "desktop";
  const showDropdown = isDesktop && open && (loading || results.length > 0 || query.trim().length > 0);

  return (
    <div
      ref={wrapRef}
      className={isDesktop ? "relative" : "relative w-full"}
      style={{ width: isDesktop ? (focused ? 380 : 280) : undefined, transition: "width 200ms ease" }}
    >
      <div
        className="flex items-center gap-2 rounded-xl px-3"
        style={{
          height: isDesktop ? 36 : 44,
          backgroundColor: "var(--surface-raised)",
          border: `1px solid ${focused ? "var(--text-secondary)" : "var(--border)"}`,
          transition: "border-color 200ms ease",
        }}
      >
        <span
          className="material-symbols-outlined text-[18px]"
          style={{ color: "var(--text-tertiary)" }}
        >
          search
        </span>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => {
            setFocused(true);
            setOpen(true);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="flex-1 bg-transparent outline-none font-sans text-[13px]"
          style={{ color: "var(--text-primary)" }}
          aria-label="Arama"
        />
        {query && (
          <button
            onClick={() => {
              setQuery("");
              setResults([]);
              inputRef.current?.focus();
            }}
            className="flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-surface-hover"
            aria-label="Temizle"
          >
            <span
              className="material-symbols-outlined text-[14px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              close
            </span>
          </button>
        )}
        {isDesktop && !query && (
          <span
            className="hidden lg:inline-flex items-center rounded-md px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              color: "var(--text-tertiary)",
              backgroundColor: "var(--bg)",
              border: "1px solid var(--border-subtle)",
            }}
          >
            ⌘K
          </span>
        )}
      </div>

      {showDropdown && (
        <div
          className="absolute right-0 top-[calc(100%+8px)] z-50 w-[440px] max-w-[90vw] overflow-hidden rounded-xl"
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border-subtle)",
            boxShadow: "var(--shadow-modal)",
          }}
        >
          {loading && (
            <div
              className="px-4 py-3 font-sans text-[12px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              Aranıyor…
            </div>
          )}

          {!loading && results.length === 0 && query.trim().length >= 2 && (
            <div
              className="px-4 py-6 text-center font-sans text-[12px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              Sonuç bulunamadı.
            </div>
          )}

          {!loading && results.length > 0 && (
            <ul className="max-h-[480px] overflow-y-auto py-1.5">
              {results.map((r, i) => (
                <ResultRow
                  key={`${r.kind}-${r.tmdbId}`}
                  item={r}
                  active={i === activeIndex}
                  onMouseEnter={() => setActiveIndex(i)}
                  onClick={() => navigateTo(r)}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function ResultRow({
  item,
  active,
  onMouseEnter,
  onClick,
}: {
  item: SearchResult;
  active: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
}) {
  const badge = KIND_BADGE[item.kind];
  const label = deptLabel(item.kind, item.dept);
  return (
    <li>
      <button
        onMouseEnter={onMouseEnter}
        onClick={onClick}
        className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors"
        style={{ backgroundColor: active ? "var(--surface-raised)" : "transparent" }}
      >
        <div
          className="relative shrink-0 overflow-hidden rounded-md"
          style={{
            width: 40,
            height: 56,
            backgroundColor: "var(--surface-raised)",
          }}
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
              <span className="material-symbols-outlined text-[18px]">
                {item.kind === "person" ? "person" : "movie"}
              </span>
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p
              className="truncate font-sans text-[13px] font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {item.title}
            </p>
            <span
              className="shrink-0 rounded px-1.5 py-0.5 font-sans text-[8px] font-bold tracking-[0.10em]"
              style={{ backgroundColor: badge.bg, color: badge.fg }}
            >
              {label}
            </span>
          </div>
          {item.subtitle && (
            <p
              className="mt-0.5 truncate font-sans text-[11px]"
              style={{ color: "var(--text-tertiary)" }}
            >
              {item.subtitle}
            </p>
          )}
        </div>
      </button>
    </li>
  );
}
