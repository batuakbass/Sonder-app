"use client";

import { useState } from "react";
import { m, AnimatePresence, useMotionValue, useTransform, PanInfo } from "framer-motion";
import { useBookStore, BookItem, DiscoverBookItem } from "@/store/useBookStore";
import BookDnaRadarChart from "@/components/BookDnaRadarChart";
import MasonryGallery from "@/components/MasonryGallery";

const GOOGLE_BOOKS_BASE = "https://www.googleapis.com/books/v1";
const BOOKS_API_KEY = process.env.NEXT_PUBLIC_GOOGLE_BOOKS_API_KEY || "";

function metricComment(value: number, low: string, mid: string, high: string) {
  if (value <= 3) return low;
  if (value <= 6) return mid;
  return high;
}

function scoreColor(value: number) {
  if (value <= 3) return "text-rose-500";
  if (value <= 6) return "text-amber-600";
  return "text-emerald-600";
}

// ─── DNA Detay Paneli ─────────────────────────────────────────────────────────
function DnaInsightPanel({ item }: { item: BookItem }) {
  if (!item.dna) return null;

  const pacing = Number(item.dna.pacing) || 0;
  const mood = Number(item.dna.mood) || 0;
  const complexity = Number(item.dna.complexity) || 0;
  const prose = Number(item.dna.prose) || 0;
  const themes = item.dna.themes || [];
  const genres = item.dna.genres || [];
  const atmosphere = item.dna.atmosphere || [];

  const comments = [
    metricComment(pacing,
      "Okuma temposu ağır; kitap yavaş ve sindirerek ilerliyor.",
      "Okuma temposu dengeli; akış ne çok hızlı ne çok yavaş.",
      "Okuma temposu yüksek; kitap sizi sürüklüyor."
    ),
    metricComment(mood,
      "Duygusal ton ağır/karanlık; kitap okuyucuyu bunaltıcı bir atmosfere çekiyor.",
      "Duygusal ton dengeli; karanlık ve aydınlık anlar iç içe.",
      "Duygusal ton aydınlık/umutlu; kitap pozitif bir enerji taşıyor."
    ),
    metricComment(complexity,
      "Anlatı sade; takip etmesi kolay, doğrusal bir yapıda.",
      "Anlatıda orta düzey katmanlar ve alt metinler var.",
      "Anlatı çok katmanlı; derin tema ve sembolik içerik yoğun."
    ),
    metricComment(prose,
      "Nesir stili düz ve işlevsel; yalın bir anlatı dili.",
      "Nesir stili dengeli; zaman zaman edebi imgeler içeriyor.",
      "Nesir stili edebi/şiirsel; yazı üslubu başlı başına bir değer."
    ),
  ];

  return (
    <div className="mt-1 rounded-xl border border-border bg-bg p-2.5 flex flex-col gap-2">
      <p className="font-sans text-[9px] tracking-[0.14em] uppercase text-text-secondary">DNA Detay</p>

      <div className="grid grid-cols-2 gap-1.5">
        {[
          { label: "Tempo", value: pacing },
          { label: "Ruh Hali", value: mood },
          { label: "Karmaşıklık", value: complexity },
          { label: "Nesir", value: prose },
        ].map((metric) => (
          <div key={metric.label} className="rounded-lg border border-border bg-bg px-2 py-1.5">
            <p className="font-sans text-[8px] text-text-secondary">{metric.label}</p>
            <p className={`font-sans text-[12px] leading-tight ${scoreColor(metric.value)}`}>{metric.value}/10</p>
          </div>
        ))}
      </div>

      <div className="text-[8px] text-text-primary leading-relaxed space-y-1">
        {comments.map((c, i) => <p key={i}>{c}</p>)}
      </div>

      <div className="flex flex-wrap gap-1">
        {themes.map((tag) => (
          <span key={`t-${tag}`} className="px-1.5 py-0.5 rounded-full border border-border/20 text-[8px] text-text-tertiary/80">
            tema: {tag}
          </span>
        ))}
        {genres.map((tag) => (
          <span key={`g-${tag}`} className="px-1.5 py-0.5 rounded-full border border-border/30 text-[8px] text-text-secondary/80">
            tür: {tag}
          </span>
        ))}
        {atmosphere.map((tag) => (
          <span key={`a-${tag}`} className="px-1.5 py-0.5 rounded-full border border-border text-[8px] text-text-tertiary/80">
            atmos: {tag}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Google Books Arama Paneli ────────────────────────────────────────────────
function SearchPanel({ onClose }: { onClose: () => void }) {
  const { addBook } = useBookStore();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const q = encodeURIComponent(query);
      const url = BOOKS_API_KEY
        ? `${GOOGLE_BOOKS_BASE}/volumes?q=${q}&maxResults=10&key=${BOOKS_API_KEY}`
        : `${GOOGLE_BOOKS_BASE}/volumes?q=${q}&maxResults=10`;
      const res = await fetch(url);
      if (!res.ok) {
        if (res.status === 429) {
          throw new Error("Google Books günlük arama limiti doldu. Lütfen yarına kadar bekleyin.");
        }
        throw new Error("API hatası");
      }
      const data = await res.json();
      setResults(data.items || []);
    } catch (err: any) {
      setError(err.message || "Arama yapılamadı. İnternet bağlantınızı kontrol edin.");
    } finally {
      setLoading(false);
    }
  };

  const handleAdd = (volume: any) => {
    const info = volume.volumeInfo || {};
    const links = info.imageLinks || {};
    const coverUrl = (links.thumbnail || links.smallThumbnail || "")
      .replace("http://", "https://")
      .replace("zoom=1", "zoom=2");

    addBook({
      googleBooksId: volume.id,
      title: info.title || "Bilinmeyen",
      author: info.authors?.[0] || "Bilinmeyen Yazar",
      coverUrl,
      year: info.publishedDate?.split("-")[0] || "",
      overview: info.description?.slice(0, 300) || "",
      status: "backlog",
    });
    setQuery("");
    setResults([]);
    onClose();
  };

  return (
    <m.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      className="flex flex-col gap-3 bg-surface border border-border rounded-2xl p-4 shadow-float"
    >
      <form onSubmit={handleSearch} className="flex gap-2">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Kitap adı veya yazar (İngilizce daha iyi sonuç verir)"
          autoFocus
          className="flex-1 bg-bg border border-border rounded-xl px-3 py-2.5 text-[13px] font-sans text-text-primary focus:outline-none placeholder:text-text-secondary/50"
        />
        <button
          type="submit"
          disabled={loading || !query.trim()}
          className="bg-text-primary text-white px-4 rounded-xl text-[20px] disabled:opacity-50 flex items-center justify-center"
        >
          <span className="material-symbols-outlined">search</span>
        </button>
        <button type="button" onClick={onClose} className="text-text-secondary p-2">
          <span className="material-symbols-outlined text-[20px]">close</span>
        </button>
      </form>

      {error && (
        <p className="text-rose-400 text-[11px] px-1">{error}</p>
      )}

      <div className="max-h-72 overflow-y-auto flex flex-col gap-2 mt-1">
        {loading && (
          <div className="text-text-secondary text-center text-xs py-4">Google Books aranıyor...</div>
        )}
        {!loading && results.map((vol: any) => {
          const info = vol.volumeInfo || {};
          const links = info.imageLinks || {};
          const thumb = (links.smallThumbnail || "").replace("http://", "https://");
          return (
            <div
              key={vol.id}
              onClick={() => handleAdd(vol)}
              className="flex items-center gap-3 p-2 hover:bg-bg rounded-xl cursor-pointer border border-transparent hover:border-border transition-colors"
            >
              {thumb ? (
                <img
                  src={thumb}
                  alt={info.title}
                  className="w-10 h-14 object-cover rounded-md bg-surface-raised"
                />
              ) : (
                <div className="w-10 h-14 rounded-md bg-surface-raised flex items-center justify-center">
                  <span className="material-symbols-outlined text-[14px] text-text-secondary">menu_book</span>
                </div>
              )}
              <div className="flex flex-col flex-1 min-w-0">
                <span className="font-sans text-[13px] text-text-primary line-clamp-1">{info.title}</span>
                <span className="font-sans text-[10px] text-text-secondary line-clamp-1">
                  {info.authors?.join(", ")} · {info.publishedDate?.split("-")[0]}
                </span>
              </div>
              <span className="material-symbols-outlined text-text-primary/60 text-[18px] shrink-0">add_circle</span>
            </div>
          );
        })}
        {!loading && results.length === 0 && query && !error && (
          <div className="text-center text-xs text-text-secondary py-2">Sonuç bulunamadı.</div>
        )}
      </div>
    </m.div>
  );
}

// ─── Kitap Kartı (Arşiv) ──────────────────────────────────────────────────────
function BookCard({ item }: { item: BookItem }) {
  // Perf (2026-05-31): tekil action selector'ları — kart başka kitabın durumu
  // değişince yeniden render olmaz (MovieCard/SeriesCard ile aynı düzeltme).
  const updateBookStatus = useBookStore((s) => s.updateBookStatus);
  const rateBook = useBookStore((s) => s.rateBook);
  const removeBook = useBookStore((s) => s.removeBook);
  const analyzeBookDNA = useBookStore((s) => s.analyzeBookDNA);
  const [expanded, setExpanded] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  const handleAnalyze = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setAnalyzing(true);
    setAnalyzeError(null);
    const result = await analyzeBookDNA(item.id, item.googleBooksId, item.title, item.author);
    setAnalyzing(false);
    if (!result.success) setAnalyzeError(result.error || "Hata");
  };

  return (
    <div
      className="relative aspect-[2/3] rounded-lg overflow-hidden border border-border bg-surface cursor-pointer group"
      onClick={() => setExpanded((v) => !v)}
    >
      {item.coverUrl ? (
        <img
          src={item.coverUrl}
          alt={item.title}
          className="w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity"
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center gap-1">
          <span className="material-symbols-outlined text-[24px] text-text-tertiary">menu_book</span>
          <span className="font-sans text-[9px] text-text-secondary line-clamp-3">{item.title}</span>
        </div>
      )}

      {item.status === "completed" && item.rating && (
        <div className="absolute top-1.5 right-1.5 bg-bg/80 backdrop-blur px-1.5 py-0.5 rounded text-[10px] text-text-primary border border-text-primary/30">
          ★{item.rating}
        </div>
      )}

      {item.dna && !expanded && (
        <div className="absolute top-1.5 left-1.5 bg-bg/80 backdrop-blur px-1.5 py-0.5 rounded text-[9px] text-text-tertiary border border-border/20">
          DNA
        </div>
      )}

      <AnimatePresence>
        {expanded && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-[#F8F9FA]/93 backdrop-blur-sm p-3 flex flex-col justify-start gap-3 z-10 overflow-y-auto [&::-webkit-scrollbar]:hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col gap-1">
              <span className="font-sans text-[12px] text-text-primary leading-tight line-clamp-2">
                {item.title}
              </span>
              <span className="font-sans text-[9px] text-text-secondary">{item.author} · {item.year}</span>

              {item.dna && (
                <>
                  <div className="mt-1 flex justify-center">
                    <BookDnaRadarChart dna={item.dna} size={90} showLabels={false} animated={false} />
                  </div>
                  <DnaInsightPanel item={item} />
                </>
              )}

              {analyzeError && (
                <span className="text-[8px] text-rose-400 mt-1">{analyzeError}</span>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              {!item.dna && (
                <button
                  onClick={handleAnalyze}
                  disabled={analyzing}
                  className="w-full py-1.5 border border-border/30 rounded text-[9px] text-text-tertiary uppercase tracking-wider disabled:opacity-50"
                >
                  {analyzing ? "Analiz ediliyor..." : "DNA Analizi"}
                </button>
              )}

              {item.status === "backlog" && (
                <button
                  onClick={(e) => { e.stopPropagation(); updateBookStatus(item.id, "in_progress"); setExpanded(false); }}
                  className="w-full py-1.5 bg-surface-raised rounded text-[10px] text-text-primary uppercase tracking-wider"
                >
                  Okunuyor
                </button>
              )}
              {item.status !== "completed" && (
                <button
                  onClick={(e) => { e.stopPropagation(); updateBookStatus(item.id, "completed"); setExpanded(false); }}
                  className="w-full py-1.5 bg-text-primary text-white rounded text-[10px] uppercase tracking-wider font-semibold"
                >
                  Okundu ✓
                </button>
              )}

              {item.status === "completed" && (
                <div className="flex justify-between items-center bg-surface p-1 rounded border border-border">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      onClick={(e) => { e.stopPropagation(); rateBook(item.id, star); setExpanded(false); }}
                      className={`text-[12px] ${(item.rating || 0) >= star ? "text-text-primary" : "text-text-tertiary"}`}
                    >
                      ★
                    </button>
                  ))}
                </div>
              )}

              <button
                onClick={(e) => { e.stopPropagation(); removeBook(item.id); }}
                className="w-full py-1 text-rose-500/60 text-[9px] uppercase mt-0.5"
              >
                Kaldır
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {!expanded && (
        <div className="absolute bottom-0 left-0 w-full p-2 bg-gradient-to-t from-[#111827]/80 to-transparent pointer-events-none">
          <div className="font-sans text-[9px] text-text-primary truncate">{item.title}</div>
        </div>
      )}
    </div>
  );
}

// ─── Okunanlar & Profil Sekmesi ───────────────────────────────────────────────
function ReadTab({ onBack }: { onBack: () => void }) {
  const { bookLibrary, userBookDNA } = useBookStore();

  const completed = bookLibrary
    .filter((b) => b.status === "completed")
    .sort((a, b) => (b.rating || 0) - (a.rating || 0));

  const renderGrid = (list: BookItem[], emptyMsg: string) => {
    if (list.length === 0) {
      return <div className="text-text-secondary text-xs py-4 px-1">{emptyMsg}</div>;
    }
    return (
      <div className="grid grid-cols-3 gap-3">
        {list.map((item) => (
          <BookCard key={item.id} item={item} />
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <button
        onClick={onBack}
        className="flex items-center gap-1 text-text-secondary hover:text-text-primary transition-colors w-fit"
      >
        <span className="material-symbols-outlined text-[16px]">arrow_back</span>
        <span className="font-sans text-[10px] uppercase tracking-widest">Arşive Dön</span>
      </button>

      {userBookDNA ? (
        <div className="flex flex-col items-center gap-3 py-6 border border-border rounded-2xl bg-surface relative overflow-hidden">
          <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-[#9CA3AF]/40 to-transparent" />
          <span className="font-sans text-[10px] tracking-[0.2em] uppercase text-text-tertiary">
            Kişisel Okuma Profili
          </span>
          <p className="text-[9px] text-text-secondary max-w-[240px] text-center leading-relaxed">
            Okuduğunuz {completed.length} kitabın ortalama analizlerinden oluşturulan edebi DNA&apos;nız.
          </p>
          <div className="mt-2">
            <BookDnaRadarChart dna={userBookDNA} size={240} />
          </div>
          <div className="flex flex-wrap justify-center gap-1.5 px-4 mt-2">
            {[...(userBookDNA.themes || []), ...(userBookDNA.genres || [])].map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 rounded-full border border-border/20 bg-text-primary/5 text-text-tertiary text-[9px] font-sans"
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <div className="text-center py-8 border border-border rounded-2xl bg-surface">
          <p className="text-text-secondary text-[11px] px-6">
            Kişisel okuma profilinizin (DNA) oluşması için en az bir kitaba 4 veya 5 yıldız vermeli ve o kitabı analiz etmelisiniz.
          </p>
        </div>
      )}

      <section>
        <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary border-b border-border pb-2 mb-4 flex justify-between">
          <span>Okunanlar ({completed.length})</span>
          <span className="text-text-tertiary">Sıra: Puan</span>
        </h3>
        {renderGrid(completed, "Henüz okuduğunuz bir kitap yok.")}
      </section>
    </div>
  );
}

// ─── Arşiv Sekmesi ───────────────────────────────────────────────────────────
function ArchiveTab({ onGoToRead }: { onGoToRead: () => void }) {
  const { bookLibrary } = useBookStore();
  const [showSearch, setShowSearch] = useState(false);
  const [filter, setFilter] = useState<"all" | "in_progress" | "backlog">("all");

  const backlog = bookLibrary.filter((b) => b.status === "backlog");
  const inProgress = bookLibrary.filter((b) => b.status === "in_progress");
  const completed = bookLibrary
    .filter((b) => b.status === "completed")
    .sort((a, b) => (b.rating || 0) - (a.rating || 0));
  const dnaCount = bookLibrary.filter((b) => b.dna).length;

  const filteredItems =
    filter === "all" ? [...inProgress, ...backlog] : filter === "in_progress" ? inProgress : backlog;

  const renderGrid = (list: BookItem[]) => {
    if (list.length === 0) {
      return (
        <div className="flex flex-col items-center gap-3 py-10">
          <div className="w-12 h-12 rounded-2xl bg-surface-raised flex items-center justify-center">
            <span className="material-symbols-outlined text-[22px] text-text-tertiary">menu_book</span>
          </div>
          <p className="text-text-tertiary text-[12px]">Bu bölümde henüz kitap yok.</p>
        </div>
      );
    }
    return (
      <div className="grid grid-cols-3 gap-3">
        {list.map((item) => (
          <BookCard key={item.id} item={item} />
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Stats strip */}
      <div className="grid grid-cols-3 gap-2">
        <button
          onClick={onGoToRead}
          className="flex flex-col items-center gap-0.5 py-3.5 bg-surface rounded-2xl hover:bg-bg transition-colors"
          style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.08)" }}
        >
          <span className="font-sans text-[20px] font-semibold text-text-primary">{completed.length}</span>
          <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-tertiary">Okundu</span>
        </button>
        <div
          className="flex flex-col items-center gap-0.5 py-3.5 bg-surface rounded-2xl"
          style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.08)" }}
        >
          <span className="font-sans text-[20px] font-semibold text-text-primary">{inProgress.length + backlog.length}</span>
          <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-tertiary">Listede</span>
        </div>
        <div
          className="flex flex-col items-center gap-0.5 py-3.5 bg-surface rounded-2xl"
          style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.08)" }}
        >
          <span className="font-sans text-[20px] font-semibold text-text-primary">{dnaCount}</span>
          <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-tertiary">DNA</span>
        </div>
      </div>

      {/* Son Okunanlar — horizontal scroll */}
      {completed.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-tertiary">Son Okunanlar</h2>
            <button
              onClick={onGoToRead}
              className="flex items-center gap-0.5 text-[10px] font-sans text-text-secondary hover:text-text-primary transition-colors"
            >
              Tümü <span className="material-symbols-outlined text-[13px]">arrow_forward_ios</span>
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 -mx-4 px-4 [&::-webkit-scrollbar]:hidden">
            {completed.slice(0, 10).map((item) => (
              <div key={item.id} className="flex-shrink-0 w-[72px] flex flex-col gap-1">
                <div
                  className="relative w-[72px] h-[108px] rounded-xl overflow-hidden bg-surface-raised"
                  style={{ boxShadow: "0 4px 14px -4px oklch(0% 0 0 / 0.15)" }}
                >
                  {item.coverUrl ? (
                    <img src={item.coverUrl} alt={item.title} className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center p-2 text-center text-text-tertiary text-[9px]">
                      {item.title}
                    </div>
                  )}
                  {item.rating && (
                    <div className="absolute bottom-1 right-1 bg-black/55 backdrop-blur-sm px-1 py-0.5 rounded-md text-[8px] text-white font-semibold">
                      ★ {item.rating}
                    </div>
                  )}
                  {item.dna && (
                    <div className="absolute top-1 left-1 px-1 py-0.5 bg-black/40 backdrop-blur-sm rounded-md">
                      <span className="text-[7px] text-white/90 tracking-wider font-medium">DNA</span>
                    </div>
                  )}
                </div>
                <p className="font-sans text-[9px] text-text-primary font-medium line-clamp-1 leading-tight">{item.title}</p>
                <p className="font-sans text-[8px] text-text-tertiary line-clamp-1">{item.author}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search bar */}
      <div className="relative z-20">
        <AnimatePresence mode="wait">
          {!showSearch ? (
            <m.button
              key="open"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowSearch(true)}
              className="w-full py-3 rounded-2xl bg-surface flex items-center gap-3 px-4 text-text-tertiary hover:text-text-secondary transition-colors"
              style={{ boxShadow: "0 2px 12px -4px oklch(0% 0 0 / 0.07)" }}
            >
              <span className="material-symbols-outlined text-[18px]">search</span>
              <span className="font-sans text-[13px]">Kitap ara ve kütüphaneye ekle...</span>
            </m.button>
          ) : (
            <SearchPanel key="panel" onClose={() => setShowSearch(false)} />
          )}
        </AnimatePresence>
      </div>

      {/* Koleksiyon: filter chips + grid */}
      {bookLibrary.length > 0 ? (
        <section>
          <div className="flex gap-2 mb-4 overflow-x-auto [&::-webkit-scrollbar]:hidden">
            {(
              [
                { key: "all" as const, label: "Tümü", count: inProgress.length + backlog.length },
                { key: "in_progress" as const, label: "Okunuyor", count: inProgress.length },
                { key: "backlog" as const, label: "Bekliyor", count: backlog.length },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                onClick={() => setFilter(chip.key)}
                className={`flex-shrink-0 flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-[11px] font-sans transition-all ${
                  filter === chip.key ? "bg-text-primary text-white" : "bg-surface text-text-secondary border border-border"
                }`}
                style={filter !== chip.key ? { boxShadow: "0 1px 4px oklch(0% 0 0 / 0.05)" } : {}}
              >
                {chip.label}
                <span className={`text-[10px] ${filter === chip.key ? "text-white/50" : "text-text-tertiary"}`}>
                  {chip.count}
                </span>
              </button>
            ))}
          </div>
          {renderGrid(filteredItems)}
        </section>
      ) : (
        !showSearch && (
          <div className="flex flex-col items-center gap-4 py-16 text-center">
            <div className="w-16 h-16 rounded-3xl bg-surface-raised flex items-center justify-center">
              <span className="material-symbols-outlined text-[30px] text-text-tertiary">menu_book</span>
            </div>
            <div>
              <p className="font-sans text-[15px] font-semibold text-text-primary mb-1">Kütüphaneniz boş</p>
              <p className="font-sans text-[12px] text-text-tertiary max-w-[200px] leading-relaxed mx-auto">
                Yukarıdan arama yaparak kitap ekleyin ve koleksiyonunuzu oluşturun.
              </p>
            </div>
          </div>
        )
      )}
    </div>
  );
}

// ─── Keşfet: Grid Kart ────────────────────────────────────────────────────────
function DiscoverGridCard({ item }: { item: DiscoverBookItem }) {
  const { addFromDiscover, removeFromDiscoverQueue } = useBookStore();
  const [showReason, setShowReason] = useState(false);

  return (
    <div
      className="relative h-full w-full rounded-2xl overflow-hidden bg-surface-raised cursor-pointer group border border-white/20"
      style={{ boxShadow: "0 10px 30px -10px rgba(0,0,0,0.1)" }}
      onClick={() => setShowReason((v) => !v)}
    >
      <div className="absolute inset-0">
        {item.coverUrl ? (
          <img
            src={item.coverUrl}
            alt={item.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-2 text-center gap-1 bg-surface-raised">
            <span className="material-symbols-outlined text-[24px] text-text-tertiary">menu_book</span>
            <span className="font-sans text-[9px] text-text-tertiary line-clamp-3">{item.title}</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-80 group-hover:opacity-90 transition-opacity duration-500" />
      </div>

      <AnimatePresence>
        {showReason && (
          <m.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="absolute inset-0 bg-black/60 backdrop-blur-xl p-4 flex flex-col justify-between z-10 border-t border-white/20"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <p className="font-sans text-[14px] font-bold text-white leading-tight line-clamp-2 mb-1">
                {item.title}
              </p>
              <span className="font-sans text-[10px] text-white/70">{item.author} · {item.year}</span>
              <p className="font-sans text-[10px] text-white/80 mt-3 leading-relaxed line-clamp-5">
                {item.reason}
              </p>
            </div>
            <div className="flex flex-col gap-2 mt-auto pt-4 border-t border-white/10">
              <button
                onClick={(e) => { e.stopPropagation(); addFromDiscover(item); setShowReason(false); }}
                className="w-full py-2 bg-white hover:bg-white/90 text-black rounded-xl text-[10px] uppercase tracking-wider font-bold shadow-lg transition-colors"
              >
                Listeme Ekle
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); removeFromDiscoverQueue(item.googleBooksId); }}
                className="w-full py-2 border border-white/30 hover:bg-white/10 text-white rounded-xl text-[10px] uppercase tracking-wider font-medium transition-colors"
              >
                Geç
              </button>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {!showReason && (
        <div className="absolute bottom-0 left-0 w-full p-4 flex flex-col justify-end">
          <h3 className="font-sans text-[13px] font-bold text-white leading-tight line-clamp-2 shadow-sm">
            {item.title}
          </h3>
          <p className="text-[10px] text-white/70 font-medium mt-0.5">{item.author}</p>
        </div>
      )}
    </div>
  );
}

// ─── Keşfet: Swipe Kart ───────────────────────────────────────────────────────
function SwipeCard({
  item,
  onAccept,
  onReject,
}: {
  item: DiscoverBookItem;
  onAccept: () => void;
  onReject: () => void;
}) {
  const x = useMotionValue(0);
  const rotate = useTransform(x, [-160, 160], [-20, 20]);
  const acceptOpacity = useTransform(x, [20, 100], [0, 1]);
  const rejectOpacity = useTransform(x, [-100, -20], [1, 0]);

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 100) onAccept();
    else if (info.offset.x < -100) onReject();
  };

  return (
    <m.div
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      style={{ x, rotate, aspectRatio: "2/3", touchAction: "pan-y" }}
      onDragEnd={handleDragEnd}
      className="relative w-full max-w-[min(92vw,360px)] mx-auto rounded-2xl overflow-hidden border border-border bg-white shadow-float cursor-grab active:cursor-grabbing select-none"
    >
      {item.coverUrl ? (
        <img
          src={item.coverUrl}
          alt={item.title}
          className="w-full h-full object-cover"
          draggable={false}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center gap-3 text-text-secondary p-6 text-center">
          <span className="material-symbols-outlined text-[48px]">menu_book</span>
          <span className="font-sans text-lg">{item.title}</span>
        </div>
      )}

      <m.div
        style={{ opacity: acceptOpacity }}
        className="absolute top-6 left-6 border-2 border-emerald-400 rounded-lg px-3 py-1 rotate-[-15deg]"
      >
        <span className="font-sans text-emerald-400 text-lg font-bold">EKLE</span>
      </m.div>

      <m.div
        style={{ opacity: rejectOpacity }}
        className="absolute top-6 right-6 border-2 border-rose-400 rounded-lg px-3 py-1 rotate-[15deg]"
      >
        <span className="font-sans text-rose-400 text-lg font-bold">GEÇ</span>
      </m.div>

      <div className="absolute bottom-0 left-0 w-full p-5 bg-gradient-to-t from-[#111827]/80 via-[#111827]/40 to-transparent">
        <h3 className="font-sans text-[18px] text-text-primary leading-tight">{item.title}</h3>
        <p className="font-sans text-[10px] text-text-secondary mt-0.5">{item.author} · {item.year}</p>
        <p className="font-sans text-[11px] text-text-tertiary/80 mt-2 leading-relaxed line-clamp-3">
          {item.reason}
        </p>
      </div>
    </m.div>
  );
}

// ─── Keşfet Sekmesi ──────────────────────────────────────────────────────────
function DiscoverTab() {
  const { bookLibrary, userBookDNA, discoverQueue, setDiscoverQueue, addFromDiscover, removeFromDiscoverQueue } =
    useBookStore();
  const [viewMode, setViewMode] = useState<"grid" | "swipe">("grid");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const excludeIds = bookLibrary.map((b) => b.googleBooksId);

  const favoriteBooks = bookLibrary
    .filter((b) => b.status === "completed" && (b.rating || 0) >= 4)
    .sort((a, b) => (b.rating || 0) - (a.rating || 0))
    .slice(0, 5)
    .map((b) => `${b.title} — ${b.author}`);

  const handleDiscover = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/books/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userDNA: userBookDNA,
          favoriteBooks,
          excludeGoogleBooksIds: excludeIds,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error || "Keşif başarısız oldu.");
        return;
      }
      const data = await res.json();
      setDiscoverQueue(data.recommendations || []);
    } catch {
      setError("Bağlantı hatası. İnternet bağlantınızı kontrol edin.");
    } finally {
      setLoading(false);
    }
  };

  const currentSwipeItem = discoverQueue[0];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <button
          onClick={handleDiscover}
          disabled={loading}
          className="flex items-center gap-2 py-2.5 px-4 bg-white border border-border rounded-xl text-[11px] font-sans text-text-primary uppercase tracking-wider disabled:opacity-50 hover:border-[#111827]/30 transition-colors"
        >
          {loading ? (
            <>
              <span className="material-symbols-outlined text-[16px] animate-spin">sync</span>
              Keşfediliyor...
            </>
          ) : (
            <>
              <span className="material-symbols-outlined text-[16px]">auto_awesome</span>
              {discoverQueue.length > 0 ? "Yenile" : "Keşfet"}
            </>
          )}
        </button>

        {discoverQueue.length > 0 && (
          <div className="flex items-center gap-1 p-1 bg-white border border-border rounded-xl">
            <button
              onClick={() => setViewMode("grid")}
              className={`p-1.5 rounded-lg transition-colors ${viewMode === "grid" ? "bg-surface-raised text-text-primary" : "text-text-secondary"}`}
            >
              <span className="material-symbols-outlined text-[18px]">grid_view</span>
            </button>
            <button
              onClick={() => setViewMode("swipe")}
              className={`p-1.5 rounded-lg transition-colors ${viewMode === "swipe" ? "bg-surface-raised text-text-primary" : "text-text-secondary"}`}
            >
              <span className="material-symbols-outlined text-[18px]">swipe</span>
            </button>
          </div>
        )}
      </div>

      {/* Loading Animasyonu */}
      <AnimatePresence>
        {loading && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-5"
          >
            <div className="bg-surface-raised border border-[#111827]/15 rounded-2xl px-5 py-6 flex flex-col items-center gap-4">
              <m.div
                className="w-14 h-14 rounded-full bg-text-primary/10 border border-[#111827]/20 flex items-center justify-center"
                animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }}
                transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
              >
                <m.span
                  className="material-symbols-outlined text-text-primary text-[24px]"
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 3, ease: "linear" }}
                >
                  auto_awesome
                </m.span>
              </m.div>
              <div className="text-center">
                <p className="font-sans text-[16px] text-text-primary mb-1">DNA'nı analiz ediyorum…</p>
                <m.p
                  className="font-sans text-[11px] text-text-secondary leading-relaxed"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                >
                  {userBookDNA ? "Okuma zevkine göre kişisel kitaplar seçiliyor" : "Edebiyat dünyasından seçimler yapılıyor"}
                </m.p>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <m.div
                  key={i}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.06 }}
                  className="rounded-xl overflow-hidden bg-surface-raised border border-border"
                >
                  <div className="aspect-[2/3] bg-[#E5E7EB] animate-pulse" />
                  <div className="p-2 flex flex-col gap-1.5">
                    <div className="h-2.5 bg-[#E5E7EB] rounded animate-pulse w-4/5" />
                    <div className="h-2 bg-[#E5E7EB] rounded animate-pulse w-3/5" />
                  </div>
                </m.div>
              ))}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {error && (
        <div className="border border-rose-500/20 bg-rose-500/5 rounded-xl px-4 py-3 text-rose-400 text-[12px] font-sans">
          {error}
        </div>
      )}

      {!loading && discoverQueue.length === 0 && !error && (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
          <span className="material-symbols-outlined text-[48px] text-text-tertiary">library_books</span>
          <div className="text-center">
            <p className="font-sans text-[16px] text-text-primary/60 mb-1">Keşif Motorunu Başlatın</p>
            <p className="font-sans text-[12px] text-text-secondary max-w-[260px] leading-relaxed">
              {userBookDNA
                ? "Okuma DNA'nıza göre kişiselleştirilmiş kitap önerileri hazırlanacak."
                : "Okuduklarınızı puanlayarak DNA profilinizi oluşturabilirsiniz."}
            </p>
          </div>
        </div>
      )}

      <AnimatePresence mode="wait">
        {discoverQueue.length > 0 && viewMode === "grid" && (
          <m.div
            key="grid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="w-full"
          >
            <MasonryGallery
              items={discoverQueue.map((item, index) => ({
                id: item.googleBooksId.toString(),
                img: item.coverUrl || "",
                height: index % 3 === 0 ? 350 : (index % 2 === 0 ? 400 : 250),
                title: item.title,
                originalItem: item
              }))}
              animateFrom="bottom"
              blurToFocus={true}
              stagger={0.08}
              scaleOnHover={false}
              colorShiftOnHover={false}
              renderItem={(mItem) => <DiscoverGridCard item={mItem.originalItem as DiscoverBookItem} />}
            />
          </m.div>
        )}

        {discoverQueue.length > 0 && viewMode === "swipe" && (
          <m.div
            key="swipe"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col items-center gap-6"
          >
            {currentSwipeItem ? (
              <>
                <div className="w-full">
                  <AnimatePresence mode="wait">
                    <m.div
                      key={currentSwipeItem.googleBooksId}
                      initial={{ opacity: 0, scale: 0.92 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.88, y: -20 }}
                      transition={{ duration: 0.22 }}
                    >
                      <SwipeCard
                        item={currentSwipeItem}
                        onAccept={() => addFromDiscover(currentSwipeItem)}
                        onReject={() => removeFromDiscoverQueue(currentSwipeItem.googleBooksId)}
                      />
                    </m.div>
                  </AnimatePresence>
                </div>

                <div className="flex items-center gap-6">
                  <button
                    onClick={() => removeFromDiscoverQueue(currentSwipeItem.googleBooksId)}
                    className="w-14 h-14 rounded-full border-2 border-rose-500/40 flex items-center justify-center text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[24px]">close</span>
                  </button>
                  <button
                    onClick={() => addFromDiscover(currentSwipeItem)}
                    className="w-16 h-16 rounded-full border-2 border-emerald-500/40 flex items-center justify-center text-emerald-400 hover:bg-emerald-500/10 transition-colors"
                  >
                    <span className="material-symbols-outlined text-[28px]">add</span>
                  </button>
                </div>

                <p className="font-sans text-[10px] text-text-secondary">
                  {discoverQueue.length} kitap kaldı
                </p>
              </>
            ) : (
              <div className="flex flex-col items-center py-16 gap-3">
                <span className="material-symbols-outlined text-[40px] text-text-tertiary">done_all</span>
                <p className="font-sans text-[12px] text-text-secondary">Tüm öneriler değerlendirildi.</p>
                <button
                  onClick={handleDiscover}
                  className="text-text-primary text-[12px] font-sans underline underline-offset-2 mt-1"
                >
                  Yeniden keşfet
                </button>
              </div>
            )}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Ana Bileşen ──────────────────────────────────────────────────────────────
export default function CuratorBooksView() {
  const [activeTab, setActiveTab] = useState<"archive" | "discover" | "read">("archive");
  const { bookLibrary } = useBookStore();

  return (
    <div className="flex flex-col px-2 sm:px-5 py-6 gap-6 pb-32">
      <div className="flex items-center gap-1 p-1 bg-white border border-border rounded-2xl">
        <button
          onClick={() => setActiveTab("archive")}
          className={`flex-1 py-2.5 rounded-xl text-[12px] font-sans uppercase tracking-widest transition-colors ${
            activeTab === "archive" || activeTab === "read"
              ? "bg-surface-raised text-text-primary"
              : "text-text-secondary hover:text-text-primary/60"
          }`}
        >
          Arşiv
          {bookLibrary.length > 0 && (
            <span className="ml-1.5 text-[9px] text-text-secondary">({bookLibrary.filter((b) => b.status !== "completed").length})</span>
          )}
        </button>
        <button
          onClick={() => setActiveTab("discover")}
          className={`flex-1 py-2.5 rounded-xl text-[12px] font-sans uppercase tracking-widest transition-colors ${
            activeTab === "discover"
              ? "bg-surface-raised text-text-primary"
              : "text-text-secondary hover:text-text-primary/60"
          }`}
        >
          Keşfet
        </button>
      </div>

      <AnimatePresence mode="wait">
        {activeTab === "archive" ? (
          <m.div
            key="archive"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.2 }}
          >
            <ArchiveTab onGoToRead={() => setActiveTab("read")} />
          </m.div>
        ) : activeTab === "read" ? (
          <m.div
            key="read"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <ReadTab onBack={() => setActiveTab("archive")} />
          </m.div>
        ) : (
          <m.div
            key="discover"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
          >
            <DiscoverTab />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
