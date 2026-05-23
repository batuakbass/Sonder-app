"use client";

import { useState, useEffect } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import DnaRadarChart from "@/components/DnaRadarChart";
import MusicTrackCard from "@/components/MusicTrackCard";
import MiniAudioPlayer from "@/components/MiniAudioPlayer";

interface Props { collectionId: string; }

export default function MusicCollectionDetail({ collectionId }: Props) {
  const {
    collections, trackLibrary, setActiveCollectionId,
    addTrackToCollection, removeTrackFromCollection,
    updateTrackDNA, recomputeCollectionDNA,
    deleteCollection, setActiveTrack,
  } = useMusicStore();

  const collection = collections.find((c) => c.id === collectionId);
  const [activeTab, setActiveTab] = useState<"tracks" | "find">("tracks");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<MusicTrack[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isMatching, setIsMatching] = useState(false);
  const [matchResults, setMatchResults] = useState<MusicTrack[]>([]);
  const [matchReason, setMatchReason] = useState("");
  const [matchArtists, setMatchArtists] = useState<string[]>([]);
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matchCountdown, setMatchCountdown] = useState<number | null>(null);
  const [analyzingId, setAnalyzingId] = useState<string | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [showDelete, setShowDelete] = useState(false);

  useEffect(() => {
    if (matchCountdown === null || matchCountdown <= 0) {
      if (matchCountdown === 0) {
         setMatchCountdown(null);
         handleMatchDNA();
      }
      return;
    }
    const timer = setTimeout(() => setMatchCountdown(c => c !== null ? c - 1 : null), 1000);
    return () => clearTimeout(timer);
  }, [matchCountdown]);

  if (!collection) return null;

  const tracks = collection.trackIds
    .map((id) => trackLibrary[id])
    .filter(Boolean) as MusicTrack[];

  const analyzeDNA = async (track: MusicTrack) => {
    setAnalyzingId(track.id);
    setAnalyzeError(null);
    try {
      const res = await fetch("/api/music/analyze-dna", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: track.title, artist: track.artist, album: track.album, spotifyId: track.spotifyId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      updateTrackDNA(track.id, data.dna);
      recomputeCollectionDNA(collectionId);
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : "DNA analizi başarısız.";
      setAnalyzeError(errMessage);
    }
    finally { setAnalyzingId(null); }
  };

  const handleSearch = async (q: string) => {
    setSearchQuery(q);
    if (q.length < 2) { setSearchResults([]); return; }
    setIsSearching(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}&type=track&limit=8`);
      const data = await res.json();
      setSearchResults(data.tracks || []);
    } catch { setSearchResults([]); }
    finally { setIsSearching(false); }
  };

  const handleAddTrack = (track: MusicTrack) => {
    addTrackToCollection(collectionId, track);
    setSearchQuery("");
    setSearchResults([]);
    analyzeDNA(track);
  };

  const handleMatchDNA = async () => {
    if (!collection.dna) return;
    setIsMatching(true);
    setMatchError(null);
    setMatchResults([]);
    setMatchArtists([]);
    try {
      const res = await fetch("/api/music/match-dna", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dna: collection.dna,
          collectionName: collection.name,
          excludeTrackIds: collection.trackIds,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setMatchResults(data.tracks || []);
      setMatchReason(data.reason || "");
      setMatchArtists(data.suggestedArtists || []);
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : "Eşleştirme başarısız.";
      setMatchError(errMessage);
      
      const match = errMessage.match(/(\d+) saniye/);
      if (match) {
        setMatchCountdown(parseInt(match[1], 10));
      }
    } finally { setIsMatching(false); }
  };

  const handleDelete = () => {
    deleteCollection(collectionId);
    setActiveCollectionId(null);
  };

  const dnaAnalyzedCount = tracks.filter((t) => t.dna).length;

  return (
    <div className="flex flex-col min-h-full bg-bg pb-32">
      {/* Header */}
      <div className="sticky top-0 bg-bg/95 backdrop-blur-xl z-20 border-b border-border">
        <div className="flex items-center gap-3 px-5 pt-6 pb-4">
          <button
            onClick={() => setActiveCollectionId(null)}
            className="w-9 h-9 flex items-center justify-center rounded-xl border border-border text-text-secondary hover:text-text-primary transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">arrow_back</span>
          </button>
          <div className="flex-1 min-w-0">
            <h2 className="font-sans text-[22px] text-text-primary truncate">{collection.name}</h2>
            <p className="font-sans text-[10px] tracking-widest uppercase text-text-secondary">
              {tracks.length} parça · {dnaAnalyzedCount} DNA analiz edildi
            </p>
          </div>
          <button onClick={() => setShowDelete(true)} className="text-text-secondary hover:text-rose-500/70 transition-colors">
            <span className="material-symbols-outlined text-[20px]">delete_outline</span>
          </button>
        </div>

        {/* Tab seçici */}
        <div className="flex px-5 pb-0 gap-1">
          {(["tracks", "find"] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`flex-1 py-2.5 rounded-t-xl font-sans text-[10px] tracking-[0.15em] uppercase transition-all ${
                activeTab === tab
                  ? "text-text-primary bg-surface-raised border-t border-x border-border"
                  : "text-text-secondary hover:text-text-primary"
              }`}
            >
              {tab === "tracks" ? "Parçalar" : "DNA ile Bul"}
            </button>
          ))}
        </div>
      </div>

      <AnimatePresence mode="wait">
        {/* ── Parçalar Sekmesi ── */}
        {activeTab === "tracks" && (
          <m.div
            key="tracks"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex flex-col px-5 pt-5 gap-5"
          >
            {/* DNA Radar */}
            {collection.dna && (
              <div className="bg-surface-raised border border-border rounded-2xl p-5 flex flex-col items-center gap-4">
                <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary self-start">
                  Koleksiyon DNA Parmak İzi
                </p>
                <DnaRadarChart dna={collection.dna} size={220} showLabels animated />
                <div className="flex flex-wrap gap-1.5 justify-center">
                  {collection.dna.atmosphere.map((tag) => (
                    <span key={tag} className="px-2 py-1 rounded-lg bg-text-primary/10 border border-text-primary/15 font-sans text-[10px] text-text-primary">
                      {tag}
                    </span>
                  ))}
                  {collection.dna.instruments.map((tag) => (
                    <span key={tag} className="px-2 py-1 rounded-lg bg-surface-raised border border-[#D1D5DB] font-sans text-[10px] text-text-secondary">
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Parça Arama & Ekle */}
            <div className="relative">
              <div className="flex items-center gap-3 bg-surface-raised border border-border rounded-xl px-4 py-3 focus-within:border-text-primary/30 transition-colors">
                <span className="material-symbols-outlined text-text-secondary text-[18px]">search</span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                  placeholder="Şarkı ekle... (örn: Chet Baker - Almost Blue)"
                  className="flex-1 bg-transparent font-sans text-[13px] text-text-primary placeholder:text-text-secondary/50 focus:outline-none"
                />
                {isSearching && <span className="material-symbols-outlined text-text-secondary text-[16px] animate-spin">progress_activity</span>}
              </div>

              <AnimatePresence>
                {searchResults.length > 0 && (
                  <m.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="absolute top-full left-0 right-0 mt-1 bg-surface-raised border border-border rounded-xl overflow-hidden z-30 shadow-[0_16px_40px_rgba(0,0,0,0.5)]"
                  >
                    {searchResults.map((track) => {
                      const alreadyIn = collection.trackIds.includes(track.id);
                      return (
                        <button
                          key={track.id}
                          onClick={() => !alreadyIn && handleAddTrack(track)}
                          disabled={alreadyIn}
                          className={`w-full flex items-center gap-3 px-4 py-3 border-b border-border last:border-0 text-left transition-colors ${alreadyIn ? "opacity-40 cursor-not-allowed" : "hover:bg-surface-raised"}`}
                        >
                          <div className="w-9 h-9 rounded-lg overflow-hidden flex-shrink-0 bg-surface-raised">
                            {track.albumArtUrl
                              ? <img src={track.albumArtUrl} alt={track.title} className="w-full h-full object-cover" />
                              : <span className="w-full h-full flex items-center justify-center material-symbols-outlined text-text-secondary text-[16px]">music_note</span>
                            }
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="font-sans text-[13px] text-text-primary truncate">{track.title}</p>
                            <p className="font-sans text-[11px] text-text-secondary truncate">{track.artist}</p>
                          </div>
                          <span className="material-symbols-outlined text-[18px] text-text-primary opacity-60">
                            {alreadyIn ? "check" : "add_circle"}
                          </span>
                        </button>
                      );
                    })}
                  </m.div>
                )}
              </AnimatePresence>
            </div>

            {/* DNA Analiz Yükleme Banneri */}
            <AnimatePresence>
              {analyzingId && (
                <m.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="bg-surface-raised border border-text-primary/20 rounded-2xl px-5 py-4 flex flex-col items-center gap-3"
                >
                  <m.div
                    className="w-12 h-12 rounded-full bg-text-primary/10 border border-text-primary/20 flex items-center justify-center"
                    animate={{ scale: [1, 1.07, 1], opacity: [0.7, 1, 0.7] }}
                    transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                  >
                    <m.span
                      className="material-symbols-outlined text-text-primary text-[22px] icon-filled"
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 2.5, ease: "linear" }}
                    >
                      fingerprint
                    </m.span>
                  </m.div>
                  <div className="text-center">
                    <p className="font-sans text-[15px] text-text-primary">DNA analiz ediliyor…</p>
                    <m.p
                      className="font-sans text-[10px] text-text-secondary mt-1"
                      animate={{ opacity: [0.5, 1, 0.5] }}
                      transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
                    >
                      Şarkının müzikal parmak izi çıkarılıyor
                    </m.p>
                  </div>
                  {/* Skeleton satırı */}
                  <div className="w-full flex flex-col gap-2 mt-1">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-surface-raised animate-pulse flex-shrink-0" />
                        <div className="flex flex-col gap-1.5 flex-1">
                          <div className="h-3 bg-surface-raised rounded animate-pulse" style={{ width: `${65 + i * 8}%` }} />
                          <div className="h-2 bg-surface-raised rounded animate-pulse w-2/5" />
                        </div>
                      </div>
                    ))}
                  </div>
                </m.div>
              )}
            </AnimatePresence>

            {analyzeError && (
              <div className="px-4 py-3 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3">
                <span className="material-symbols-outlined text-rose-500/60 text-[18px]">error_outline</span>
                <p className="font-sans text-[12px] text-rose-400/80">{analyzeError}</p>
              </div>
            )}

            {/* Parça Listesi */}
            {tracks.length === 0 ? (
              <div className="py-10 text-center">
                <span className="material-symbols-outlined text-text-tertiary text-[40px] block mb-3">queue_music</span>
                <p className="font-sans text-[13px] text-text-secondary">Henüz parça eklenmedi.</p>
                <p className="font-sans text-[11px] text-text-tertiary mt-1">Yukarıdan şarkı arayıp ekleyebilirsin.</p>
              </div>
            ) : (
              <div className="flex flex-col">
                {tracks.map((track) => (
                  <m.div key={track.id} layout className="flex items-center gap-3 py-3.5 border-b border-border">
                    <div className="w-10 h-10 rounded-lg overflow-hidden flex-shrink-0 bg-surface-raised border border-border">
                      {track.albumArtUrl
                        ? <img src={track.albumArtUrl} alt={track.title} className="w-full h-full object-cover" />
                        : <span className="w-full h-full flex items-center justify-center material-symbols-outlined text-text-secondary text-[16px]">music_note</span>
                      }
                    </div>
                    <div className="flex flex-col flex-1 min-w-0">
                      <span className="font-sans text-[14px] text-text-primary truncate">{track.title}</span>
                      <span className="font-sans text-[11px] text-text-secondary truncate">{track.artist}</span>
                      {track.dna ? (
                        <span className="font-sans text-[9px] text-text-tertiary tracking-wide mt-0.5">
                          DNA · {track.dna.atmosphere.slice(0, 2).join(" · ")}
                        </span>
                      ) : analyzingId === track.id ? (
                        <span className="flex items-center gap-1 mt-0.5">
                          <m.span
                            className="material-symbols-outlined text-[11px] text-text-primary/60"
                            animate={{ rotate: 360 }}
                            transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                          >refresh</m.span>
                          <span className="font-sans text-[9px] text-text-primary/60">DNA analiz ediliyor…</span>
                        </span>
                      ) : (
                        <button
                          onClick={() => analyzeDNA(track)}
                          className="text-left font-sans text-[9px] text-text-primary/50 hover:text-text-primary mt-0.5 transition-colors"
                        >
                          DNA analiz et
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      {track.previewUrl && (
                        <button
                          onClick={() => setActiveTrack(track)}
                          className="w-8 h-8 flex items-center justify-center rounded-lg text-text-secondary hover:text-text-primary transition-colors"
                        >
                          <span className="material-symbols-outlined text-[18px] icon-filled">play_arrow</span>
                        </button>
                      )}
                      <button
                        onClick={() => removeTrackFromCollection(collectionId, track.id)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg text-text-secondary hover:text-rose-500/70 transition-colors"
                      >
                        <span className="material-symbols-outlined text-[16px]">remove_circle_outline</span>
                      </button>
                    </div>
                  </m.div>
                ))}
              </div>
            )}
          </m.div>
        )}

        {/* ── DNA ile Bul Sekmesi ── */}
        {activeTab === "find" && (
          <m.div
            key="find"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex flex-col px-5 pt-5 gap-5"
          >
            {!collection.dna ? (
              <div className="py-10 text-center flex flex-col items-center gap-3">
                <span className="material-symbols-outlined text-text-tertiary text-[40px]">radar</span>
                <p className="font-sans text-[18px] text-text-primary">DNA henüz hazır değil</p>
                <p className="font-sans text-[12px] text-text-secondary max-w-[220px] leading-relaxed">
                  Koleksiyona en az 1 şarkı ekle ve DNA analizini tamamla.
                </p>
              </div>
            ) : (
              <>
                <div className="bg-surface-raised border border-text-primary/15 rounded-2xl p-4 flex items-center gap-4">
                  <DnaRadarChart dna={collection.dna} size={80} showLabels={false} animated={false} />
                  <div>
                    <p className="font-sans text-[10px] tracking-widest uppercase text-text-secondary mb-1">Koleksiyon DNA</p>
                    <p className="font-sans text-[12px] text-text-primary/80 leading-relaxed">
                      Bu DNA profiline benzer şarkılar aranacak.
                    </p>
                  </div>
                </div>

                <button
                  onClick={handleMatchDNA}
                  disabled={isMatching || matchCountdown !== null}
                  className="flex items-center justify-center gap-2 py-3.5 rounded-xl bg-text-primary/10 border border-text-primary/20 text-text-primary font-sans text-[12px] tracking-widest uppercase hover:bg-text-primary/15 transition-colors disabled:opacity-50"
                >
                  <m.span
                    className="material-symbols-outlined text-[18px] icon-filled"
                    animate={isMatching ? { rotate: 360 } : {}}
                    transition={isMatching ? { repeat: Infinity, duration: 1, ease: "linear" } : {}}
                  >
                    {isMatching ? "progress_activity" : (matchCountdown !== null ? "timer" : "auto_awesome")}
                  </m.span>
                  {isMatching ? "Eşleştiriliyor..." : (matchCountdown !== null ? `Bekleniyor (${matchCountdown}s)` : "DNA ile Şarkı Bul")}
                </button>

                {matchError && matchCountdown === null && (
                  <div className="px-4 py-3 bg-rose-500/10 border border-rose-500/20 rounded-xl flex items-center gap-3">
                    <span className="material-symbols-outlined text-rose-500/60 text-[18px]">error_outline</span>
                    <p className="font-sans text-[12px] text-rose-400/80">{matchError}</p>
                  </div>
                )}
                
                {matchCountdown !== null && (
                  <div className="px-4 py-3 bg-text-primary/10 border border-text-primary/20 rounded-xl flex items-center justify-between">
                    <p className="font-sans text-[11px] tracking-wide text-text-primary/80">Yapay zeka analiz için dinleniyor. Süre bitince otomatik denenecek.</p>
                    <span className="font-sans text-[18px] text-text-primary">{matchCountdown}</span>
                  </div>
                )}

                {/* Yükleniyor — Zengin Bekleme Ekranı */}
                <AnimatePresence>
                  {isMatching && (
                    <m.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="flex flex-col gap-5"
                    >
                      {/* AI Status Kartı */}
                      <div className="bg-surface-raised border border-text-primary/15 rounded-2xl px-5 py-5 flex flex-col items-center gap-4">
                        <m.div
                          className="w-14 h-14 rounded-full bg-text-primary/10 border border-text-primary/20 flex items-center justify-center"
                          animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }}
                          transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
                        >
                          <m.span
                            className="material-symbols-outlined text-text-primary text-[24px] icon-filled"
                            animate={{ rotate: 360 }}
                            transition={{ repeat: Infinity, duration: 3, ease: "linear" }}
                          >
                            fingerprint
                          </m.span>
                        </m.div>
                        <div className="text-center">
                          <p className="font-sans text-[16px] text-text-primary mb-1">DNA eşleştiriliyor…</p>
                          <m.p
                            className="font-sans text-[11px] text-text-secondary leading-relaxed"
                            animate={{ opacity: [0.5, 1, 0.5] }}
                            transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                          >
                            Koleksiyonun müzikal parmak izine göre sanatçılar aranıyor
                          </m.p>
                        </div>
                      </div>

                      {/* Skeleton Grid */}
                      <div className="grid grid-cols-2 gap-3">
                        {[1, 2, 3, 4, 5, 6].map((i) => (
                          <m.div
                            key={i}
                            initial={{ opacity: 0, y: 12 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: i * 0.1 }}
                            className="rounded-2xl overflow-hidden bg-surface-raised border border-border"
                          >
                            <div className="aspect-square bg-surface-raised animate-pulse" />
                            <div className="p-3 flex flex-col gap-2">
                              <div className="h-3 bg-surface-raised rounded animate-pulse w-4/5" />
                              <div className="h-2.5 bg-surface-raised rounded animate-pulse w-3/5" />
                            </div>
                            <div className="h-10 border-t border-border bg-surface-raised/50 animate-pulse" />
                          </m.div>
                        ))}
                      </div>
                    </m.div>
                  )}
                </AnimatePresence>

                {matchResults.length > 0 && (
                  <div className="bg-surface-raised border border-text-primary/15 rounded-2xl px-4 py-4 flex flex-col gap-3">
                    {/* AI Gerekçesi */}
                    <div className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-text-primary text-[14px] mt-0.5 icon-filled flex-shrink-0">auto_awesome</span>
                      <p className="font-sans text-[11px] text-text-primary/80 leading-relaxed">
                        {matchReason || "DNA profiline göre seçildi."}
                      </p>
                    </div>
                    {/* Gemini'nin önerdiği sanatçılar */}
                    {matchArtists.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <p className="font-sans text-[9px] tracking-[0.15em] uppercase text-text-secondary">
                          Yapay zekanın önerdiği sanatçılar
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {matchArtists.map((artist) => (
                            <span
                              key={artist}
                              className="px-2 py-0.5 rounded-lg bg-text-primary/8 border border-text-primary/15 font-sans text-[10px] text-text-primary/70"
                            >
                              {artist}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <AnimatePresence>
                    {matchResults.map((track, i) => (
                      <m.div
                        key={track.id}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.07 }}
                      >
                        <div className="aspect-square w-full">
                          <MusicTrackCard
                            track={track}
                            context="collection"
                            showReason={undefined}
                          />
                        </div>
                        {!collection.trackIds.includes(track.id) && (
                          <button
                            onClick={() => handleAddTrack(track)}
                            className="mt-2 w-full py-2 rounded-xl bg-surface-raised border border-border font-sans text-[10px] tracking-widest uppercase text-text-secondary hover:text-text-primary hover:border-text-primary/30 transition-all"
                          >
                            Koleksiyona Ekle
                          </button>
                        )}
                      </m.div>
                    ))}
                  </AnimatePresence>
                </div>
              </>
            )}
          </m.div>
        )}
      </AnimatePresence>

      {/* Silme onayı */}
      <AnimatePresence>
        {showDelete && (
          <>
            <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setShowDelete(false)} className="fixed inset-0 bg-bg/70 z-40" />
            <m.div
              initial={{ y: "100%" }} animate={{ y: 0 }} exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
              className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[414px] z-50 bg-surface-raised border-t border-border rounded-t-3xl px-5 pt-6 pb-10"
            >
              <div className="w-10 h-1 bg-surface-raised rounded-full mx-auto mb-6" />
              <p className="font-sans text-[20px] text-text-primary text-center mb-2">Koleksiyonu Sil</p>
              <p className="font-sans text-[13px] text-text-secondary text-center mb-6">
                "{collection.name}" silinecek. Bu işlem geri alınamaz.
              </p>
              <div className="flex gap-3">
                <button onClick={() => setShowDelete(false)}
                  className="flex-1 py-3.5 rounded-xl bg-surface-raised text-text-primary font-sans text-[12px] tracking-widest uppercase">
                  Vazgeç
                </button>
                <button onClick={handleDelete}
                  className="flex-1 py-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 font-sans text-[12px] tracking-widest uppercase">
                  Sil
                </button>
              </div>
            </m.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
