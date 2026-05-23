"use client";

import { useState, useEffect, useRef } from "react";

interface AutocompleteMatch {
  canonical: string;
  sampleAliases: string[];
}

interface Props {
  scope: "movies" | "series";
  onSelect: (tag: string) => void;
  placeholder?: string;
  excludeTags?: string[];
}

export default function KeywordAutocomplete({
  scope,
  onSelect,
  placeholder = "Yeni kelime ekle...",
  excludeTags,
}: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AutocompleteMatch[]>([]);
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      setOpen(false);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/canonical-tags/autocomplete?q=${encodeURIComponent(query)}&scope=${scope}`
        );
        const data = await res.json();
        const filtered = (data.matches ?? []).filter(
          (m: AutocompleteMatch) => !excludeTags?.includes(m.canonical)
        );
        setResults(filtered);
        setOpen(filtered.length > 0);
      } catch {
        setResults([]);
        setOpen(false);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query, scope, excludeTags]);

  // Close on outside click
  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const handleSelect = (canonical: string) => {
    onSelect(canonical);
    setQuery("");
    setResults([]);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="flex items-center gap-2 border border-border rounded-xl bg-white px-3 py-2.5 focus-within:border-text-secondary transition-colors">
        <span className="material-symbols-outlined text-[16px] text-text-tertiary shrink-0">label</span>
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          placeholder={placeholder}
          className="flex-1 bg-transparent text-[12px] font-sans text-text-primary focus:outline-none placeholder:text-text-tertiary"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setResults([]);
              setOpen(false);
            }}
            className="shrink-0 text-text-tertiary hover:text-text-secondary transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        )}
      </div>

      {open && results.length > 0 && (
        <div
          className="absolute left-0 right-0 top-full mt-1 z-50 bg-white border border-border rounded-xl overflow-hidden"
          style={{ boxShadow: "0 4px 16px -4px oklch(0% 0 0 / 0.12)" }}
        >
          {results.map((match) => (
            <button
              key={match.canonical}
              type="button"
              onClick={() => handleSelect(match.canonical)}
              className="w-full flex flex-col gap-0.5 px-3 py-2.5 text-left hover:bg-bg transition-colors border-b border-border last:border-0"
            >
              <span className="text-[12px] font-sans font-medium text-text-primary">
                {match.canonical}
              </span>
              {match.sampleAliases.length > 0 && (
                <span className="text-[10px] font-sans text-text-tertiary line-clamp-1">
                  {match.sampleAliases.join(", ")}
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
