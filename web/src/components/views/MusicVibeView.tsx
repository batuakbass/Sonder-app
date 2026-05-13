"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import MusicTrackCard from "@/components/MusicTrackCard";
import MasonryGallery from "@/components/MasonryGallery";

export default function MusicVibeView() {
  const {
    currentVibe,
    setCurrentVibe,
    recommendationsByContext,
    isLoadingRecommendations,
    recommendationError,
    setRecommendations,
    setLoadingRecommendations,
    setRecommendationError,
    listenHistory,
  } = useMusicStore();
  const currentRecommendations = recommendationsByContext["spotify-panel"];

  const { spotifyConnected, connect } = useSpotifySession();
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

  const fetchRecommendations = async () => {
    if (isLoadingRecommendations || !currentVibe) return;

    setLoadingRecommendations(true);
    setRecommendationError(null);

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
            favoriteGenres: [],
            dislikedGenres: [],
            favoriteArtists: [],
            favoriteMoods: [],
          },
          listenHistory: listenHistory.slice(0, 20),
          excludeTrackIds: excludeIds,
          currentVibe: {
            summary: currentVibe.summary,
            mood: currentVibe.mood,
            topTracks: currentVibe.topTracks.slice(0, 10).map((t) => ({
              title: t.title,
              artist: t.artist,
            })),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Öneri alınamadı.");
      setRecommendations("spotify-panel", data.recommendation);
    } catch (err) {
      setRecommendationError(
        err instanceof Error ? err.message : "Bağlantı hatası."
      );
    }
  };

  if (!spotifyConnected) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-5 text-center h-full">
        <div className="w-16 h-16 rounded-full bg-[#1DB954]/10 flex items-center justify-center mb-4">
          <span className="material-symbols-outlined text-[#1DB954] text-[32px]">
            library_music
          </span>
        </div>
        <h3 className="font-sans text-[20px] text-[#111827] mb-2 font-medium">
          Spotify Bağlantısı Gerekli
        </h3>
        <p className="font-sans text-[13px] text-[#6B7280] max-w-[280px] mb-6">
          Sana özel vibe analizi ve öneriler için Spotify hesabını bağlamalısın.
        </p>
        <button
          onClick={connect}
          className="px-6 py-2.5 rounded-xl bg-[#1DB954] text-white font-sans text-[12px] tracking-widest uppercase font-semibold hover:bg-[#1ed760] transition-colors"
        >
          Spotify ile Bağlan
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col px-5 pt-5 pb-32 gap-6 h-full">
      {/* ─── Current Vibe Kartı ─── */}
      <AnimatePresence>
        {vibeLoading ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-5 py-4 flex items-center gap-3"
          >
            <motion.div
              className="w-8 h-8 rounded-lg bg-[#111827]/10 flex items-center justify-center"
              animate={{ opacity: [0.5, 1, 0.5] }}
              transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
            >
              <span className="material-symbols-outlined text-[#111827] text-[16px] icon-filled">graphic_eq</span>
            </motion.div>
            <p className="font-sans text-[11px] text-[#6B7280]">Spotify verisi analiz ediliyor…</p>
          </motion.div>
        ) : currentVibe ? (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#F1F5F9] border border-[#111827]/20 rounded-2xl px-4 py-4 flex flex-col gap-3 relative overflow-hidden"
          >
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
              {isLoadingRecommendations ? "Öneriler yükleniyor…" : "Bu Vibe'a Göre Öner"}
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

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
              <p className="font-sans text-[16px] text-[#111827] mb-1">Vibe analiz ediliyor…</p>
              <motion.p
                className="font-sans text-[11px] text-[#6B7280] leading-relaxed"
                animate={{ opacity: [0.5, 1, 0.5] }}
                transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
              >
                Son dinlediklerine göre şarkılar seçiliyor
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

      {/* Öneri Listesi */}
      {currentRecommendations && !isLoadingRecommendations && (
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
    </div>
  );
}
