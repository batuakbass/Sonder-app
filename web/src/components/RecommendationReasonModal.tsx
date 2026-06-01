"use client";
import { useState, useEffect } from "react";

export interface ReasonModalItem {
  tmdbId?: number | string;
  title: string;
  poster?: string;
  year?: number | string;
  reason?: string;
  scoreBreakdown?: {
    embedding: number;
    person: number;
    crossDomain: number;
    cf: number;
    external: number;
    ai: number;
    novelty: number;
    qualityMultiplier: number;
    /** W19: Dönem uyum skoru (0-1). Opsiyonel. */
    decadeMatch?: number;
    /** W19: Platform uyum skoru (0 veya 1). Opsiyonel. */
    streamingMatch?: number;
    /** Faz 2: favori centroid katkısı. */
    favoritesMatch?: number;
  };
  /** Faz 2: kullanıcı-dostu uygunluk yüzdesi (0-100). */
  compatibility?: number;
  imdbRating?: number;
  metascore?: number;
  tmdbVoteAverage?: number;
  wikipediaSummary?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  item: ReasonModalItem | null;
  type: "movie" | "series";
}

export default function RecommendationReasonModal({ open, onClose, item, type }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [wikipediaOpen, setWikipediaOpen] = useState(false);
  const [wikiText, setWikiText] = useState<string | null>(item?.wikipediaSummary ?? null);
  const [wikiLoading, setWikiLoading] = useState(false);

  useEffect(() => {
    if (!open) { setExpanded(false); setWikipediaOpen(false); }
  }, [open]);

  useEffect(() => {
    setWikiText(item?.wikipediaSummary ?? null);
  }, [item]);

  if (!open || !item) return null;

  const sb = item.scoreBreakdown;
  // Top 3 score component'leri (qualityMultiplier hariç)
  const components = sb
    ? [
        { key: "embedding", label: "Embedding similarity", value: sb.embedding },
        { key: "person", label: "Yonetmen/oyuncu signature", value: sb.person },
        { key: "crossDomain", label: "Cross-domain bag", value: sb.crossDomain },
        { key: "cf", label: "Collaborative filtering", value: sb.cf },
        { key: "external", label: "Dis kaynak skoru", value: sb.external },
        { key: "ai", label: "AI curation", value: sb.ai },
        { key: "novelty", label: "Novelty bonus", value: sb.novelty },
        { key: "favoritesMatch", label: "Favori DNA yakınlığı", value: sb.favoritesMatch ?? 0 },
      ]
    : [];
  const top3 = [...components].sort((a, b) => b.value - a.value).slice(0, 3);

  const sources = [
    item.imdbRating != null ? `IMDb ${item.imdbRating}` : null,
    item.metascore != null ? `Metascore ${item.metascore}` : null,
    item.tmdbVoteAverage != null ? `TMDB ${item.tmdbVoteAverage}` : null,
  ].filter(Boolean).join(", ");

  async function loadWikipedia() {
    if (wikiText) { setWikipediaOpen(!wikipediaOpen); return; }
    setWikipediaOpen(true);
    setWikiLoading(true);
    try {
      const res = await fetch(`/api/wikipedia/summary?title=${encodeURIComponent(item!.title)}`);
      if (res.ok) {
        const data = await res.json();
        setWikiText(data.summary ?? null);
      } else {
        setWikiText(null);
      }
    } catch {
      setWikiText(null);
    } finally {
      setWikiLoading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-neutral-900/95 border border-white/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex gap-4 p-5 border-b border-white/10">
          {item.poster && (
            <img src={item.poster} alt={item.title} className="w-20 h-28 object-cover rounded-lg flex-shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-semibold text-white">{item.title}</h2>
            {item.year && <p className="text-xs text-white/60 mt-0.5">{item.year}</p>}
            {typeof item.compatibility === "number" && (
              <div className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 bg-white/10 border border-white/15">
                <span className="text-base font-bold tabular-nums text-emerald-400">%{item.compatibility}</span>
                <span className="text-[10px] uppercase tracking-wide text-white/70">Sana Uygunluk</span>
              </div>
            )}
            {item.reason && <p className="text-sm text-white/80 mt-2 line-clamp-3">{item.reason}</p>}
          </div>
          <button
            onClick={onClose}
            className="text-white/60 hover:text-white h-8 w-8 flex items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Kapat"
          >
            <span className="material-symbols-outlined text-base">close</span>
          </button>
        </div>

        {/* Top 3 score components OR empty state */}
        <div className="p-5 space-y-3">
          {sb ? (
            <>
              <h3 className="text-xs uppercase tracking-wider text-white/50 mb-2">En Onemli 3 Sebep</h3>
              {top3.map((c) => (
                <div key={c.key} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-white/80">{c.label}</span>
                    <span className="text-white/60">%{Math.round(c.value * 100)}</span>
                  </div>
                  <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400" style={{ width: `${c.value * 100}%` }} />
                  </div>
                </div>
              ))}
              {sources && (
                <p className="text-xs text-white/50 mt-3">Kaynaklar: {sources}</p>
              )}
            </>
          ) : (
            <div className="text-center py-8 text-white/50">
              <p className="text-sm">Skor detayi su an mevcut degil</p>
            </div>
          )}
        </div>

        {/* Expand: full 7 breakdown */}
        {sb && (
          <div className="px-5 pb-5">
            <button
              onClick={() => setExpanded(!expanded)}
              className="w-full text-xs text-white/70 hover:text-white py-2 border border-white/10 rounded-lg hover:bg-white/5 transition"
              aria-label={expanded ? "Detayli skor breakdown'u gizle" : "Detayli skor breakdown'u goster"}
            >
              {expanded ? "Detayli skor breakdown'u gizle" : "Detayli skor breakdown'u goster"}
            </button>
            {expanded && (
              <div className="mt-3 space-y-2">
                {components.map((c) => (
                  <div key={c.key} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-white/80">{c.label}</span>
                      <span className="text-white/60">%{Math.round(c.value * 100)}</span>
                    </div>
                    <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div className="h-full bg-white/40" style={{ width: `${c.value * 100}%` }} />
                    </div>
                  </div>
                ))}
                {/* W19: Dönem uyumu — opsiyonel */}
                {sb.decadeMatch !== undefined && (
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs items-center">
                      <span className="text-white/80">Dönem uyumu</span>
                      <span className="text-white/60 flex items-center gap-1">
                        %{Math.round(sb.decadeMatch * 100)}
                        {sb.decadeMatch >= 0.6 && (
                          <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded-full">Sevdiğin dönemden</span>
                        )}
                      </span>
                    </div>
                    <div className="h-1.5 bg-white/5 rounded-full overflow-hidden">
                      <div className="h-full bg-amber-400/60" style={{ width: `${sb.decadeMatch * 100}%` }} />
                    </div>
                  </div>
                )}
                {/* W19: Platform uyumu — opsiyonel */}
                {sb.streamingMatch !== undefined && (
                  <div className="flex justify-between text-xs items-center py-1">
                    <span className="text-white/80">Platform uyumu</span>
                    <span className={sb.streamingMatch === 1 ? "text-emerald-400 flex items-center gap-1" : "text-white/40"}>
                      {sb.streamingMatch === 1 ? (
                        <>
                          <span className="material-symbols-outlined text-[12px]">check_circle</span>
                          Platformunda var
                        </>
                      ) : "Platformunda yok"}
                    </span>
                  </div>
                )}
                <div className="mt-3 pt-3 border-t border-white/10 flex justify-between text-sm">
                  <span className="text-white/70">Quality multiplier</span>
                  <span className={sb.qualityMultiplier >= 1 ? "text-emerald-400" : "text-rose-400"}>
                    {sb.qualityMultiplier.toFixed(2)}x
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Wikipedia */}
        <div className="px-5 pb-5">
          <button
            onClick={loadWikipedia}
            className="w-full text-xs text-white/70 hover:text-white py-2 border border-white/10 rounded-lg hover:bg-white/5 transition"
            aria-label={wikipediaOpen ? "Wikipedia ozetini gizle" : "Wikipedia ozetini goster"}
          >
            {wikipediaOpen ? "Wikipedia ozetini gizle" : "Wikipedia ozeti"}
          </button>
          {wikipediaOpen && (
            <div className="mt-3 text-sm text-white/80 leading-relaxed">
              {wikiLoading ? (
                <p className="text-white/50">Yukleniyor...</p>
              ) : wikiText ? (
                <p className="whitespace-pre-line">{wikiText}</p>
              ) : (
                <p className="text-white/50">Wikipedia ozeti bulunamadi.</p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
