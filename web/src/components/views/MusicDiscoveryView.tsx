"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicMood, MusicTrack } from "@/store/useMusicStore";
import MusicTrackCard from "@/components/MusicTrackCard";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import MasonryGallery from "@/components/MasonryGallery";

const MOOD_CONFIG: Record<MusicMood, { label: string; icon: string; color: string }> = {
  sakin: { label: "Sakin", icon: "self_improvement", color: "text-blue-400/70" },
  enerjik: { label: "Enerjik", icon: "bolt", color: "text-yellow-400/70" },
  huzunlu: { label: "Hüzünlü", icon: "water_drop", color: "text-indigo-400/70" },
  odak: { label: "Odak", icon: "target", color: "text-[#111827]" },
  mutlu: { label: "Mutlu", icon: "sunny", color: "text-orange-400/70" },
};

type DiscoveryTab = "discover" | "collection";

export default function MusicDiscoveryView() {
  const {
    tasteProfile,
    musicCollection,
    currentRecommendations,
    isLoadingRecommendations,
    recommendationError,
    activeMood,
    setActiveMood,
    setRecommendations,
    setLoadingRecommendations,
    setRecommendationError,
    listenHistory,
    invalidateRecommendations,
    resetProfile,
    currentVibe,
    setCurrentVibe,
  } = useMusicStore();

  const { spotifyConnected, spotifyUser, checking, connect, disconnect } = useSpotifySession();

  const [activeTab, setActiveTab] = useState<DiscoveryTab>("discover");
  const [collectionSearch, setCollectionSearch] = useState("");
  const [vibeLoading, setVibeLoading] = useState(false);
  const [nowPlaying, setNowPlaying] = useState<{ title: string; artist: string; albumArtUrl?: string } | null>(null);
  const [recentTracks, setRecentTracks] = useState<{ id: string; albumArtUrl?: string; title: string; artist: string; spotifyUrl?: string }[]>([]);

  // Spotify bağlıysa currently playing + recently played çek
  useEffect(() => {
    if (!spotifyConnected) return;
    fetch("/api/spotify/currently-playing")
      .then((r) => r.json())
      .then((d) => { if (d.playing && d.track) setNowPlaying(d.track); })
      .catch(() => {});
    fetch("/api/spotify/recently-played")
      .then((r) => r.json())
      .then((d) => { if (d.tracks?.length) setRecentTracks(d.tracks); })
      .catch(() => {});
  }, [spotifyConnected]);

  // Spotify bağlıysa vibe'ı otomatik çek (günde bir kez)
  useEffect(() => {
    if (!spotifyConnected) return;
    const today = new Date().toISOString().split("T")[0];
    if (currentVibe && currentVibe.analyzedAt.startsWith(today)) return;

    setVibeLoading(true);
    fetch("/api/spotify/top-tracks")
      .then((r) => r.json())
      .then((data) => {
        if (data.vibe) {
          setCurrentVibe({
            summary: data.vibe.summary,
            mood: data.vibe.mood,
            topTracks: data.tracks || [],
            analyzedAt: new Date().toISOString(),
          });
        }
      })
      .catch(() => {})
      .finally(() => setVibeLoading(false));
  }, [spotifyConnected, currentVibe, setCurrentVibe]);

  // Bugün öneri cache'i geçerli mi?
  const today = new Date().toISOString().split("T")[0];
  const cacheKey = `${today}-${activeMood || "genel"}`;
  const cacheValid =
    currentRecommendations &&
    currentRecommendations.cacheKey === cacheKey &&
    !currentRecommendations.isExpired;

  const fetchRecommendations = async () => {
    if (isLoadingRecommendations) return;

    setLoadingRecommendations(true);
    setRecommendationError(null);

    // Daha önce önerilen parçaları hariç tut
    const excludeIds = listenHistory
      .filter((e) => e.reaction === "disliked" || e.reaction === "skipped")
      .map((e) => e.trackId)
      .slice(0, 50);

    try {
      const res = await fetch("/api/music/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tasteProfile: {
            favoriteGenres: tasteProfile.favoriteGenres,
            dislikedGenres: tasteProfile.dislikedGenres,
            favoriteArtists: tasteProfile.favoriteArtists.map((a) => ({ name: a.name })),
            favoriteMoods: tasteProfile.favoriteMoods,
          },
          listenHistory: listenHistory.slice(0, 20),
          mood: activeMood || undefined,
          excludeTrackIds: excludeIds,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Öneri alınamadı.");
      setRecommendations(data.recommendation);
    } catch (err) {
      setRecommendationError(
        err instanceof Error ? err.message : "Bağlantı hatası."
      );
    }
  };

  const handleMoodSelect = (mood: MusicMood) => {
    const newMood = activeMood === mood ? null : mood;
    setActiveMood(newMood);
    invalidateRecommendations();
  };

  const filteredCollection = musicCollection.filter((t) => {
    if (!collectionSearch) return true;
    const q = collectionSearch.toLowerCase();
    return (
      t.title.toLowerCase().includes(q) ||
      t.artist.toLowerCase().includes(q)
    );
  });

  // Profil istatistikleri
  const lovedCount = listenHistory.filter((e) => e.reaction === "loved").length;
  const skippedCount = listenHistory.filter((e) => e.reaction === "skipped").length;

  return (
    <div className="flex flex-col bg-[#F8F9FA] min-h-full pb-32">
      {/* Üst Header */}
      <div className="sticky top-0 bg-[#F8F9FA]/95 backdrop-blur-xl z-20 border-b border-[#E5E7EB]">
        <div className="flex justify-between items-end px-5 pt-7 pb-4">
          <div>
            <h2 className="font-sans text-[32px] text-[#111827] tracking-tight leading-none">
              Müzik
            </h2>
            <p className="font-sans text-[10px] tracking-[0.2em] uppercase text-[#6B7280] mt-1">
              {tasteProfile.favoriteGenres.slice(0, 3).join(" · ")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* Spotify bağlantı durumu */}
            {!checking && spotifyConnected && spotifyUser && (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F1F5F9] border border-[#E5E7EB]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] flex-shrink-0" />
                  <span className="font-sans text-[10px] text-[#6B7280] max-w-[80px] truncate">
                    {spotifyUser.name}
                  </span>
                </div>
                <button
                  onClick={disconnect}
                  className="w-8 h-8 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-rose-400/70 transition-colors"
                  title="Bağlantıyı kes"
                >
                  <span className="material-symbols-outlined text-[15px]">link_off</span>
                </button>
              </div>
            )}
            {/* Profil sıfırlama */}
            <button
              onClick={resetProfile}
              className="w-9 h-9 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">tune</span>
            </button>
          </div>
        </div>

        {/* Sekme Seçici */}
        <div className="flex px-5 pb-0 gap-1">
          {(["discover", "collection"] as DiscoveryTab[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`
                flex-1 py-2.5 rounded-t-xl font-sans text-[10px] tracking-[0.15em] uppercase font-medium transition-all duration-200
                ${activeTab === tab
                  ? "text-[#111827] bg-[#F1F5F9] border-t border-x border-[#E5E7EB]"
                  : "text-[#6B7280] hover:text-[#111827]"
                }
              `}
            >
              {tab === "discover" ? "Keşfet" : `Koleksiyon (${musicCollection.length})`}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Spotify Banner ─── */}
      <AnimatePresence>
        {!checking && !spotifyConnected && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="mx-5 mt-4 flex items-center gap-3 bg-gradient-to-r from-[#141824] to-[#F1F5F9] border border-[#111827]/15 rounded-2xl px-4 py-3.5 overflow-hidden relative"
          >
            <div className="absolute inset-0 bg-gradient-to-r from-secondary/[0.04] to-transparent pointer-events-none" />
            <div className="w-9 h-9 rounded-xl bg-[#111827]/10 flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined text-[#111827] text-[18px] icon-filled">
                music_note
              </span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-sans text-[12px] text-[#111827] font-medium">
                Spotify&apos;ı bağla
              </p>
              <p className="font-sans text-[10px] text-[#6B7280] truncate mt-0.5">
                Gerçek dinleme verine göre vibe analizi
              </p>
            </div>
            <button
              onClick={connect}
              className="flex-shrink-0 px-3.5 py-2 rounded-xl bg-[#111827]/12 border border-[#111827]/25 text-[#111827] font-sans text-[10px] tracking-[0.1em] uppercase font-semibold hover:bg-[#111827]/20 transition-colors"
            >
              Bağlan
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Current Vibe Kartı ─── */}
      <AnimatePresence>
        {spotifyConnected && (currentVibe || vibeLoading) && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.3 }}
            className="mx-5 mt-3"
          >
            {vibeLoading ? (
              <div className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-5 py-4 flex items-center gap-3">
                <motion.div
                  className="w-8 h-8 rounded-lg bg-[#111827]/10 flex items-center justify-center"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                >
                  <span className="material-symbols-outlined text-[#111827] text-[16px] icon-filled">graphic_eq</span>
                </motion.div>
                <p className="font-sans text-[11px] text-[#6B7280]">Spotify verisi analiz ediliyor…</p>
              </div>
            ) : currentVibe ? (
              <div className="bg-[#F1F5F9] border border-[#111827]/20 rounded-2xl px-4 py-4 flex flex-col gap-3 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-24 h-24 bg-[#111827]/[0.04] rounded-full -translate-y-8 translate-x-8 pointer-events-none" />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[#111827] text-[14px] icon-filled">graphic_eq</span>
                    <span className="font-sans text-[9px] tracking-[0.18em] uppercase text-[#111827]/70">
                      Güncel Vibin
                    </span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-[#111827]/10 border border-[#111827]/20 font-sans text-[10px] text-[#111827]/80 tracking-wide">
                    {currentVibe.mood}
                  </span>
                </div>
                <p className="font-sans text-[12px] text-[#111827] leading-relaxed">
                  {currentVibe.summary}
                </p>
                {/* Şu an çalıyor */}
                {nowPlaying && (
                  <div className="flex items-center gap-2 py-2 border-t border-[#111827]/10">
                    {nowPlaying.albumArtUrl && (
                      <img src={nowPlaying.albumArtUrl} alt="" className="w-7 h-7 rounded-md object-cover flex-shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <p className="font-sans text-[10px] text-[#6B7280] truncate">
                        <span className="text-[#1DB954]">▶</span> {nowPlaying.title} — {nowPlaying.artist}
                      </p>
                    </div>
                  </div>
                )}

                {/* Son dinlenenler */}
                {recentTracks.length > 0 && (
                  <div className="flex items-center gap-1.5 pt-1 border-t border-[#111827]/10">
                    <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-[#6B7280]/60 flex-shrink-0">Son</span>
                    {recentTracks.map((t, i) => (
                      <a key={`recent-${t.id}-${i}`} href={t.spotifyUrl} target="_blank" rel="noopener noreferrer" title={`${t.title} — ${t.artist}`}>
                        {t.albumArtUrl
                          ? <img src={t.albumArtUrl} alt={t.title} className="w-7 h-7 rounded-md object-cover hover:opacity-80 transition-opacity" />
                          : <div className="w-7 h-7 rounded-md bg-[#F1F5F9] flex items-center justify-center"><span className="material-symbols-outlined text-[12px] text-[#6B7280]">music_note</span></div>
                        }
                      </a>
                    ))}
                  </div>
                )}

                <button
                  onClick={fetchRecommendations}
                  disabled={isLoadingRecommendations}
                  className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111827]/10 border border-[#111827]/20 text-[#111827] font-sans text-[10px] tracking-[0.1em] uppercase font-medium hover:bg-[#111827]/20 transition-colors disabled:opacity-50"
                >
                  {isLoadingRecommendations ? (
                    <motion.span
                      className="material-symbols-outlined text-[13px] icon-filled"
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                    >
                      progress_activity
                    </motion.span>
                  ) : (
                    <span className="material-symbols-outlined text-[13px] icon-filled">auto_awesome</span>
                  )}
                  {isLoadingRecommendations ? "Öneriler yükleniyor…" : "Bu Vibe\u0027a Göre Öner"}
                </button>
              </div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence mode="wait">
        {/* ─── Keşfet Sekmesi ─── */}
        {activeTab === "discover" && (
          <motion.div
            key="discover"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col gap-6 px-5 pt-5"
          >
            {/* Ruh Hali Seçici */}
            <section>
              <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] mb-3">
                Ruh Halin
              </p>
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {(Object.entries(MOOD_CONFIG) as [MusicMood, typeof MOOD_CONFIG[MusicMood]][]).map(
                  ([mood, config]) => (
                    <motion.button
                      key={mood}
                      onClick={() => handleMoodSelect(mood)}
                      whileTap={{ scale: 0.94 }}
                      className={`
                        flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-full border transition-all duration-200
                        ${activeMood === mood
                          ? "bg-[#F1F5F9] border-[#111827]/30 shadow-[0_0_14px_rgba(212,184,134,0.1)]"
                          : "bg-transparent border-[#E5E7EB] hover:border-[#D1D5DB]"
                        }
                      `}
                    >
                      <span className={`material-symbols-outlined text-[16px] transition-colors duration-200 ${activeMood === mood ? config.color : "text-[#6B7280]"}`}>
                        {config.icon}
                      </span>
                      <span className={`font-sans text-[11px] font-medium tracking-wide transition-colors duration-200 ${activeMood === mood ? "text-[#111827]" : "text-[#6B7280]"}`}>
                        {config.label}
                      </span>
                    </motion.button>
                  )
                )}
              </div>
            </section>

            {/* İstatistikler */}
            {lovedCount > 0 && (
              <div className="flex gap-2">
                <div className="flex-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3 flex flex-col gap-0.5">
                  <span className="font-sans text-[22px] text-[#111827] leading-none">{lovedCount}</span>
                  <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-[#6B7280]">Beğenildi</span>
                </div>
                <div className="flex-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3 flex flex-col gap-0.5">
                  <span className="font-sans text-[22px] text-[#111827] leading-none">{musicCollection.length}</span>
                  <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-[#6B7280]">Koleksiyon</span>
                </div>
                <div className="flex-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3 flex flex-col gap-0.5">
                  <span className="font-sans text-[22px] text-[#111827]/30 leading-none">{skippedCount}</span>
                  <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-[#6B7280]">Atlandı</span>
                </div>
              </div>
            )}

            {/* Öneri Alanı */}
            <section>
              <div className="flex items-center justify-between mb-4">
                <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280]">
                  {activeMood
                    ? `${MOOD_CONFIG[activeMood].label} Modu Önerileri`
                    : "Bugünün Önerileri"
                  }
                </p>
                <button
                  onClick={fetchRecommendations}
                  disabled={isLoadingRecommendations}
                  className="flex items-center gap-1.5 text-[#6B7280] hover:text-[#111827] transition-colors disabled:opacity-50"
                >
                  <motion.span
                    className="material-symbols-outlined text-[18px]"
                    animate={isLoadingRecommendations ? { rotate: 360 } : {}}
                    transition={isLoadingRecommendations ? { repeat: Infinity, duration: 1, ease: "linear" } : {}}
                  >
                    {cacheValid ? "refresh" : "auto_awesome"}
                  </motion.span>
                  <span className="font-sans text-[10px] tracking-widest uppercase">
                    {cacheValid ? "Yenile" : "Öner"}
                  </span>
                </button>
              </div>

              {/* Yükleniyor — Zengin Bekleme Ekranı */}
              {isLoadingRecommendations && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-5">
                  {/* AI Status Kartı */}
                  <div className="bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl px-5 py-5 flex flex-col items-center gap-4">
                    <motion.div
                      className="w-14 h-14 rounded-full bg-[#111827]/10 border border-[#111827]/20 flex items-center justify-center"
                      animate={{ scale: [1, 1.08, 1], opacity: [0.7, 1, 0.7] }}
                      transition={{ repeat: Infinity, duration: 2, ease: "easeInOut" }}
                    >
                      <motion.span
                        className="material-symbols-outlined text-[#111827] text-[24px] icon-filled"
                        animate={{ rotate: 360 }}
                        transition={{ repeat: Infinity, duration: 3, ease: "linear" }}
                      >
                        auto_awesome
                      </motion.span>
                    </motion.div>
                    <div className="text-center">
                      <p className="font-sans text-[16px] text-[#111827] mb-1">Zevkini analiz ediyorum…</p>
                      <motion.p
                        className="font-sans text-[11px] text-[#6B7280] leading-relaxed"
                        animate={{ opacity: [0.5, 1, 0.5] }}
                        transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                      >
                        Profil, ruh hali ve geçmişine göre şarkılar seçiliyor
                      </motion.p>
                    </div>
                  </div>

                  {/* Skeleton Grid */}
                  <div className="grid grid-cols-2 gap-3">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <motion.div
                        key={i}
                        initial={{ opacity: 0, y: 12 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.1 }}
                        className="rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E5E7EB]"
                      >
                        <div className="aspect-square bg-[#F1F5F9] animate-pulse" />
                        <div className="p-3 flex flex-col gap-2">
                          <div className="h-3 bg-[#F1F5F9] rounded animate-pulse w-4/5" />
                          <div className="h-2.5 bg-[#F1F5F9] rounded animate-pulse w-3/5" />
                        </div>
                        <div className="h-10 border-t border-[#E5E7EB] bg-[#F1F5F9]/50 animate-pulse" />
                      </motion.div>
                    ))}
                  </div>
                </motion.div>
              )}

              {/* Hata */}
              {recommendationError && !isLoadingRecommendations && (
                <div className="py-6 px-4 bg-[#F1F5F9] border border-rose-500/20 rounded-2xl flex flex-col gap-3 items-center text-center">
                  <span className="material-symbols-outlined text-rose-500/50 text-[32px]">
                    error_outline
                  </span>
                  <p className="font-sans text-[13px] text-[#6B7280] leading-relaxed">
                    {recommendationError}
                  </p>
                  <button
                    onClick={fetchRecommendations}
                    className="px-4 py-2 rounded-xl bg-[#F1F5F9] text-[#111827] font-sans text-[11px] tracking-widest uppercase hover:bg-[#E5E7EB] transition-colors"
                  >
                    Tekrar Dene
                  </button>
                </div>
              )}

              {/* Boş state — henüz öneri istenmediyse */}
              {!currentRecommendations && !isLoadingRecommendations && !recommendationError && (
                <motion.div
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="py-10 flex flex-col items-center gap-4 text-center"
                >
                  <div className="w-16 h-16 rounded-full bg-[#F1F5F9] border border-[#E5E7EB] flex items-center justify-center">
                    <span className="material-symbols-outlined text-[#6B7280] text-[28px]">
                      auto_awesome
                    </span>
                  </div>
                  <div>
                    <p className="font-sans text-[18px] text-[#111827] mb-1">
                      Seninle tanışmaya hazır.
                    </p>
                    <p className="font-sans text-[12px] text-[#6B7280] leading-relaxed max-w-[240px]">
                      Zevk profilini analiz edip sana özel şarkılar buluyorum.
                    </p>
                  </div>
                  <button
                    onClick={fetchRecommendations}
                    className="flex items-center gap-2 px-6 py-3 rounded-xl bg-[#111827] text-white font-sans text-[12px] tracking-[0.15em] uppercase font-semibold shadow-[0_4px_20px_rgba(17,24,39,0.15)] hover:scale-[1.02] active:scale-[0.98] transition-all"
                  >
                    <span className="material-symbols-outlined text-[18px] icon-filled">
                      auto_awesome
                    </span>
                    Öneri Oluştur
                  </button>
                </motion.div>
              )}

              {/* Öneri Listesi */}
              {cacheValid && currentRecommendations && !isLoadingRecommendations && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="flex flex-col gap-4"
                >
                  {/* Gemini'nin açıklaması */}
                  <div className="px-4 py-3.5 bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl flex gap-3">
                    <span className="material-symbols-outlined text-[#111827] text-[15px] icon-filled mt-0.5 flex-shrink-0">auto_awesome</span>
                    <p className="font-sans text-[11px] text-[#C4B08A] leading-relaxed">
                      {currentRecommendations.reason}
                    </p>
                  </div>

                  {/* Masonry Grid */}
                  <div className="w-full">
                    <MasonryGallery
                      items={currentRecommendations.tracks.map((track, index) => ({
                        id: track.id,
                        img: track.albumArtUrl || "",
                        height: index % 3 === 0 ? 320 : (index % 2 === 0 ? 280 : 340),
                        title: track.title,
                        originalItem: track
                      }))}
                      animateFrom="bottom"
                      blurToFocus={true}
                      stagger={0.08}
                      scaleOnHover={false}
                      colorShiftOnHover={false}
                      renderItem={(mItem) => <MusicTrackCard track={mItem.originalItem as MusicTrack} context="discovery" />}
                    />
                  </div>
                </motion.div>
              )}
            </section>
          </motion.div>
        )}

        {/* ─── Koleksiyon Sekmesi ─── */}
        {activeTab === "collection" && (
          <motion.div
            key="collection"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col px-5 pt-5 gap-4"
          >
            {/* Arama */}
            <div className="flex items-center gap-3 bg-[#F1F5F9] border border-[#E5E7EB] rounded-xl px-4 py-3 focus-within:border-[#111827]/30 transition-colors">
              <span className="material-symbols-outlined text-[#6B7280] text-[18px]">search</span>
              <input
                type="text"
                value={collectionSearch}
                onChange={(e) => setCollectionSearch(e.target.value)}
                placeholder="Koleksiyonunda ara..."
                className="flex-1 bg-transparent font-sans text-[13px] text-[#111827] placeholder:text-[#6B7280]/50 focus:outline-none"
              />
              {collectionSearch && (
                <button onClick={() => setCollectionSearch("")} className="text-[#6B7280]">
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              )}
            </div>

            {/* Liste */}
            {filteredCollection.length === 0 ? (
              <div className="py-12 flex flex-col items-center gap-3 text-center">
                <span className="material-symbols-outlined text-[#D1D5DB] text-[44px]">
                  library_music
                </span>
                <p className="font-sans text-[18px] text-[#111827]">
                  {collectionSearch ? "Eşleşme yok." : "Koleksiyon boş."}
                </p>
                <p className="font-sans text-[12px] text-[#6B7280]">
                  {collectionSearch
                    ? "Farklı bir şey dene."
                    : "Keşfet sekmesinden beğendiğin şarkıları ekle."
                  }
                </p>
              </div>
            ) : (
              <div className="flex flex-col">
                <AnimatePresence>
                  {filteredCollection.map((track: MusicTrack) => (
                    <MusicTrackCard
                      key={track.id}
                      track={track}
                      context="discovery"
                      variant="compact"
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
