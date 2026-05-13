"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicMood, MusicTrack } from "@/store/useMusicStore";
import MusicTrackCard from "@/components/MusicTrackCard";
import MasonryGallery from "@/components/MasonryGallery";

// ─── Mood Config ──────────────────────────────────────────────────────────────

const MOOD_CONFIG: Record<MusicMood, { label: string; icon: string; color: string }> = {
  sakin:   { label: "Sakin",    icon: "self_improvement", color: "text-blue-400/70" },
  enerjik: { label: "Enerjik",  icon: "bolt",             color: "text-yellow-400/70" },
  huzunlu: { label: "Hüzünlü", icon: "water_drop",       color: "text-indigo-400/70" },
  odak:    { label: "Odak",     icon: "target",           color: "text-[#111827]" },
  mutlu:   { label: "Mutlu",   icon: "sunny",            color: "text-orange-400/70" },
};

// ─── Ana Bileşen ──────────────────────────────────────────────────────────────

export default function MusicDiscoveryView() {
  const {
    tasteProfile,
    recommendationsByContext,
    isLoadingRecommendations,
    recommendationError,
    activeMood,
    setActiveMood,
    setRecommendations,
    setLoadingRecommendations,
    setRecommendationError,
    listenHistory,
    trackLibrary,
    invalidateRecommendations,
    resetProfile,
  } = useMusicStore();

  const currentRecommendations = recommendationsByContext.discover;
  const today = new Date().toISOString().split("T")[0];
  const cacheKey = `discover--${activeMood || "genel"}-${today}`;
  const cacheValid =
    currentRecommendations &&
    currentRecommendations.cacheKey === cacheKey &&
    !currentRecommendations.isExpired;

  // ── Öneri Çekme ──────────────────────────────────────────────────────────────

  const fetchRecommendations = async () => {
    if (isLoadingRecommendations) return;
    setLoadingRecommendations(true);
    setRecommendationError(null);

    const excludeIds = listenHistory
      .filter((e) => e.reaction === "disliked" || e.reaction === "skipped")
      .map((e) => e.trackId)
      .slice(0, 50);

    try {
      const enrichedHistory = listenHistory.slice(0, 30).map((e) => {
        const t = trackLibrary[e.trackId];
        return {
          trackId: e.trackId,
          trackTitle: t?.title,
          trackArtist: t?.artist,
          reaction: e.reaction,
        };
      });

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
          listenHistory: enrichedHistory,
          mood: activeMood || undefined,
          excludeTrackIds: excludeIds,
          context: "discover",
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Öneri alınamadı.");
      setRecommendations("discover", data.recommendation);
    } catch (err) {
      setRecommendationError(err instanceof Error ? err.message : "Bağlantı hatası.");
    } finally {
      setLoadingRecommendations(false);
    }
  };

  const handleMoodSelect = (mood: MusicMood) => {
    setActiveMood(activeMood === mood ? null : mood);
    invalidateRecommendations("discover");
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col bg-[#F8F9FA] min-h-full pb-32">

      {/* ─── Header ─── */}
      <div className="sticky top-0 bg-[#F8F9FA]/95 backdrop-blur-xl z-20 border-b border-[#E5E7EB]">
        <div className="flex justify-between items-end px-5 pt-7 pb-4">
          <div>
            <h2 className="font-sans text-[32px] text-[#111827] tracking-tight leading-none">
              Keşfet
            </h2>
            <p className="font-sans text-[10px] tracking-[0.2em] uppercase text-[#6B7280] mt-1">
              {tasteProfile.favoriteGenres.slice(0, 3).join(" · ") || "Müzik zevkine göre öneriler"}
            </p>
          </div>
          <button
            onClick={resetProfile}
            className="w-9 h-9 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] transition-colors"
            title="Profili sıfırla"
          >
            <span className="material-symbols-outlined text-[18px]">tune</span>
          </button>
        </div>
      </div>

      <div className="flex flex-col gap-6 px-5 pt-5">

        {/* ─── Ruh Hali ─── */}
        <section>
          <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] mb-3">
            Ruh Halin
          </p>
          <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
            {(Object.entries(MOOD_CONFIG) as [MusicMood, typeof MOOD_CONFIG[MusicMood]][]).map(([mood, config]) => (
              <motion.button
                key={mood}
                onClick={() => handleMoodSelect(mood)}
                whileTap={{ scale: 0.94 }}
                className={`flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-full border transition-all duration-200 ${
                  activeMood === mood
                    ? "bg-[#F1F5F9] border-[#111827]/30 shadow-[0_0_14px_rgba(17,24,39,0.06)]"
                    : "bg-transparent border-[#E5E7EB] hover:border-[#D1D5DB]"
                }`}
              >
                <span className={`material-symbols-outlined text-[16px] transition-colors duration-200 ${activeMood === mood ? config.color : "text-[#6B7280]"}`}>
                  {config.icon}
                </span>
                <span className={`font-sans text-[11px] font-medium tracking-wide transition-colors duration-200 ${activeMood === mood ? "text-[#111827]" : "text-[#6B7280]"}`}>
                  {config.label}
                </span>
              </motion.button>
            ))}
          </div>
        </section>

        {/* ─── Öneri Bölümü ─── */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280]">
              {activeMood ? `${MOOD_CONFIG[activeMood].label} Modu Önerileri` : "Bugünün Önerileri"}
            </p>
            <motion.button
              onClick={fetchRecommendations}
              disabled={isLoadingRecommendations}
              whileTap={{ scale: 0.92 }}
              className="flex items-center gap-1.5 text-[#6B7280] hover:text-[#111827] transition-colors disabled:opacity-40"
            >
              <motion.span
                className="material-symbols-outlined text-[18px]"
                animate={isLoadingRecommendations ? { rotate: 360 } : {}}
                transition={isLoadingRecommendations ? { repeat: Infinity, duration: 1, ease: "linear" } : {}}
              >
                {isLoadingRecommendations ? "progress_activity" : cacheValid ? "refresh" : "auto_awesome"}
              </motion.span>
              <span className="font-sans text-[10px] tracking-widest uppercase">
                {isLoadingRecommendations ? "Yükleniyor" : cacheValid ? "Yenile" : "Öner"}
              </span>
            </motion.button>
          </div>

          {/* Loading Animasyonu */}
          <AnimatePresence>
            {isLoadingRecommendations && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex flex-col gap-5"
              >
                <div className="bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl px-5 py-6 flex flex-col items-center gap-4">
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
                      {activeMood
                        ? `${MOOD_CONFIG[activeMood].label} ruh haline göre şarkılar seçiliyor`
                        : "Profil, geçmiş ve vibe'a göre şarkılar seçiliyor"}
                    </motion.p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.08 }}
                      className="rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E5E7EB]"
                    >
                      <div className="aspect-square bg-[#E5E7EB] animate-pulse" />
                      <div className="p-3 flex flex-col gap-2">
                        <div className="h-3 bg-[#E5E7EB] rounded animate-pulse w-4/5" />
                        <div className="h-2.5 bg-[#E5E7EB] rounded animate-pulse w-3/5" />
                      </div>
                      <div className="h-10 border-t border-[#E5E7EB] bg-[#E5E7EB]/50 animate-pulse" />
                    </motion.div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Hata */}
          {recommendationError && !isLoadingRecommendations && (
            <div className="py-6 px-4 bg-[#F1F5F9] border border-rose-500/20 rounded-2xl flex flex-col gap-3 items-center text-center">
              <span className="material-symbols-outlined text-rose-500/50 text-[32px]">error_outline</span>
              <p className="font-sans text-[13px] text-[#6B7280] leading-relaxed">{recommendationError}</p>
              <button
                onClick={fetchRecommendations}
                className="px-4 py-2 rounded-xl bg-[#111827] text-white font-sans text-[11px] tracking-widest uppercase hover:opacity-90 transition-opacity"
              >
                Tekrar Dene
              </button>
            </div>
          )}

          {/* Boş Durum */}
          {!currentRecommendations && !isLoadingRecommendations && !recommendationError && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="py-10 flex flex-col items-center gap-4 text-center"
            >
              <div className="w-16 h-16 rounded-full bg-[#F1F5F9] border border-[#E5E7EB] flex items-center justify-center">
                <span className="material-symbols-outlined text-[#6B7280] text-[28px]">auto_awesome</span>
              </div>
              <div>
                <p className="font-sans text-[18px] text-[#111827] mb-1">Seninle tanışmaya hazır.</p>
                <p className="font-sans text-[12px] text-[#6B7280] leading-relaxed max-w-[240px]">
                  Ruh halini seç ve zevk profiline özel şarkılar keşfet.
                </p>
              </div>
              <motion.button
                onClick={fetchRecommendations}
                disabled={isLoadingRecommendations}
                whileTap={{ scale: 0.96 }}
                whileHover={{ scale: 1.02 }}
                className="flex items-center gap-2 px-6 py-3 rounded-xl bg-[#111827] text-white font-sans text-[12px] tracking-[0.15em] uppercase font-semibold shadow-[0_4px_20px_rgba(17,24,39,0.15)] disabled:opacity-50 transition-shadow"
              >
                <motion.span
                  className="material-symbols-outlined text-[18px] icon-filled"
                  animate={isLoadingRecommendations ? { rotate: 360 } : {}}
                  transition={isLoadingRecommendations ? { repeat: Infinity, duration: 1, ease: "linear" } : {}}
                >
                  {isLoadingRecommendations ? "progress_activity" : "auto_awesome"}
                </motion.span>
                {isLoadingRecommendations ? "Yükleniyor…" : "Öneri Oluştur"}
              </motion.button>
            </motion.div>
          )}

          {/* Öneri Sonuçları */}
          {cacheValid && currentRecommendations && !isLoadingRecommendations && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
              <div className="px-4 py-3.5 bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl flex gap-3">
                <span className="material-symbols-outlined text-[#111827] text-[15px] icon-filled mt-0.5 flex-shrink-0">auto_awesome</span>
                <p className="font-sans text-[11px] text-[#6B7280] leading-relaxed">{currentRecommendations.reason}</p>
              </div>
              <div className="w-full">
                <MasonryGallery
                  items={currentRecommendations.tracks.map((track, index) => ({
                    id: track.id,
                    img: track.albumArtUrl || "",
                    height: index % 3 === 0 ? 320 : index % 2 === 0 ? 280 : 340,
                    title: track.title,
                    originalItem: track,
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
      </div>
    </div>
  );
}
