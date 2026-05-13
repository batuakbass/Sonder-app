"use client";

import { useEffect, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import { useSpotifyNowPlaying, type PlaybackError } from "@/hooks/useSpotifyNowPlaying";
import MusicTrackCard from "@/components/MusicTrackCard";
import MasonryGallery from "@/components/MasonryGallery";

type VibeWindow = "day" | "week" | "month" | "all";

const WINDOW_TABS: { key: VibeWindow; label: string }[] = [
  { key: "day", label: "24 Saat" },
  { key: "week", label: "7 Gün" },
  { key: "month", label: "4 Hafta" },
  { key: "all", label: "Tüm Zamanlar" },
];

interface VibeWindowResponse {
  window: VibeWindow;
  tracks: { title: string; artist: string; album: string }[];
  vibe: {
    summary: string;
    mood: string;
    genres: string[];
    vibe_tags: string[];
  } | null;
}

function playbackErrorLabel(err: PlaybackError): string | null {
  if (!err) return null;
  if (err === "no_device") return "Telefonunda veya bilgisayarında Spotify aç.";
  if (err === "premium_required") return "Bu kontrol Spotify Premium gerektiriyor.";
  if (err === "auth") return "Spotify bağlantısı koptu, tekrar bağlan.";
  return "Kontrol başarısız.";
}

export default function SpotifyPanelView() {
  const {
    recommendationsByContext,
    isLoadingRecommendations,
    recommendationError,
    setRecommendations,
    setLoadingRecommendations,
    setRecommendationError,
    listenHistory,
    trackLibrary,
  } = useMusicStore();
  const currentRecommendations = recommendationsByContext["spotify-panel"];

  const { spotifyConnected, connect } = useSpotifySession();
  const np = useSpotifyNowPlaying(spotifyConnected);

  const [activeWindow, setActiveWindow] = useState<VibeWindow>("month");
  const [windowData, setWindowData] = useState<VibeWindowResponse | null>(null);
  const [vibeLoading, setVibeLoading] = useState(false);
  const [vibeError, setVibeError] = useState<string | null>(null);

  const loadWindow = useCallback(async (w: VibeWindow) => {
    setVibeLoading(true);
    setVibeError(null);
    try {
      const res = await fetch(`/api/spotify/vibe-window?window=${w}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setVibeError(data.error === "no_tracks" ? "Bu zaman aralığında dinlenmiş şarkı yok." : "Vibe yüklenemedi.");
        setWindowData(null);
      } else {
        setWindowData(data);
      }
    } catch {
      setVibeError("Bağlantı hatası.");
    } finally {
      setVibeLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!spotifyConnected) return;
    loadWindow(activeWindow);
  }, [spotifyConnected, activeWindow, loadWindow]);

  const fetchRecommendations = async () => {
    if (isLoadingRecommendations || !windowData?.vibe) return;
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
            favoriteGenres: [],
            dislikedGenres: [],
            favoriteArtists: [],
            favoriteMoods: [],
          },
          listenHistory: enrichedHistory,
          excludeTrackIds: excludeIds,
          vibeWindow: activeWindow,
          context: "spotify-panel",
          nowPlaying: np.nowPlaying
            ? { title: np.nowPlaying.title, artist: np.nowPlaying.artist }
            : undefined,
          recentTracks: windowData.tracks.slice(0, 10),
          currentVibe: {
            summary: windowData.vibe.summary,
            mood: windowData.vibe.mood,
            topTracks: windowData.tracks.slice(0, 10).map((t) => ({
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
      setRecommendationError(err instanceof Error ? err.message : "Bağlantı hatası.");
    } finally {
      setLoadingRecommendations(false);
    }
  };

  if (!spotifyConnected) {
    return (
      <div className="flex flex-col items-center justify-center py-20 px-5 text-center h-full">
        <div className="w-16 h-16 rounded-full bg-[#1DB954]/10 flex items-center justify-center mb-4">
          <span className="material-symbols-outlined text-[#1DB954] text-[32px]">library_music</span>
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

  const progressPct =
    np.nowPlaying?.progressMs && np.nowPlaying?.durationMs
      ? Math.min(100, (np.nowPlaying.progressMs / np.nowPlaying.durationMs) * 100)
      : 0;

  const playbackErr = playbackErrorLabel(np.error);

  return (
    <div className="flex flex-col px-5 pt-5 pb-32 gap-5 h-full">
      {/* ─── Now Playing Kartı ─── */}
      <motion.div
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white border border-[#111827]/10 rounded-2xl overflow-hidden shadow-[0_2px_14px_rgba(17,24,39,0.04)]"
      >
        <div className="px-4 py-3 flex items-center gap-3">
          {np.nowPlaying?.albumArtUrl ? (
            <img
              src={np.nowPlaying.albumArtUrl}
              alt=""
              className="w-12 h-12 rounded-xl object-cover flex-shrink-0"
            />
          ) : (
            <div className="w-12 h-12 rounded-xl bg-[#F1F5F9] flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined text-[#6B7280] text-[20px]">music_note</span>
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`material-symbols-outlined text-[12px] icon-filled ${
                  np.isPlaying ? "text-[#1DB954]" : "text-[#6B7280]"
                }`}
              >
                {np.isPlaying ? "graphic_eq" : "pause"}
              </span>
              <p className="font-sans text-[9px] tracking-[0.18em] uppercase text-[#6B7280]">
                {np.nowPlaying ? (np.isPlaying ? "Şu an çalıyor" : "Duraklatıldı") : "Şu an çalmıyor"}
              </p>
            </div>
            <p className="font-sans text-[13px] text-[#111827] truncate mt-0.5">
              {np.nowPlaying ? np.nowPlaying.title : "—"}
            </p>
            <p className="font-sans text-[11px] text-[#6B7280] truncate">
              {np.nowPlaying ? np.nowPlaying.artist : "Telefonunda Spotify'ı aç"}
            </p>
          </div>
          {/* Kontroller */}
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              onClick={np.controls.previous}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#111827] hover:bg-[#F1F5F9] transition-colors"
              aria-label="Önceki"
            >
              <span className="material-symbols-outlined text-[20px] icon-filled">skip_previous</span>
            </button>
            <button
              onClick={np.isPlaying ? np.controls.pause : np.controls.play}
              className="w-10 h-10 rounded-full bg-[#111827] text-white flex items-center justify-center hover:bg-black transition-colors"
              aria-label={np.isPlaying ? "Duraklat" : "Oynat"}
            >
              <span className="material-symbols-outlined text-[20px] icon-filled">
                {np.isPlaying ? "pause" : "play_arrow"}
              </span>
            </button>
            <button
              onClick={np.controls.next}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#111827] hover:bg-[#F1F5F9] transition-colors"
              aria-label="Sonraki"
            >
              <span className="material-symbols-outlined text-[20px] icon-filled">skip_next</span>
            </button>
          </div>
        </div>
        {/* Progress bar */}
        {np.nowPlaying && (
          <div className="h-[3px] bg-[#F1F5F9] overflow-hidden">
            <motion.div
              className="h-full bg-[#1DB954]"
              style={{ width: `${progressPct}%` }}
              transition={{ duration: 0.3 }}
            />
          </div>
        )}
        {/* Playback error */}
        {playbackErr && (
          <div className="px-4 py-2 bg-amber-50 border-t border-amber-100">
            <p className="font-sans text-[10px] text-amber-800">{playbackErr}</p>
          </div>
        )}
      </motion.div>

      {/* ─── Vibe Window Sekmeleri ─── */}
      <div>
        <p className="font-sans text-[10px] tracking-[0.18em] uppercase text-[#6B7280] mb-2.5 px-1">
          Vibe Aralığı
        </p>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {WINDOW_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveWindow(tab.key)}
              className={`flex-shrink-0 px-3.5 py-1.5 rounded-full font-sans text-[11px] tracking-wide font-medium border transition-all duration-200 ${
                activeWindow === tab.key
                  ? "bg-[#111827] text-white border-[#111827]"
                  : "bg-transparent text-[#6B7280] border-[#E5E7EB] hover:border-[#D1D5DB]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Vibe Kartı ─── */}
      <AnimatePresence mode="wait">
        {vibeLoading ? (
          <motion.div
            key="vibe-loading"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-5 py-6 flex items-center justify-center gap-3"
          >
            <motion.span
              className="material-symbols-outlined text-[#6B7280] text-[18px]"
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1.4, ease: "linear" }}
            >
              progress_activity
            </motion.span>
            <p className="font-sans text-[11px] text-[#6B7280]">Vibe analiz ediliyor…</p>
          </motion.div>
        ) : vibeError ? (
          <motion.div
            key="vibe-error"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="bg-[#F1F5F9] border border-rose-500/20 rounded-2xl px-5 py-5 text-center"
          >
            <p className="font-sans text-[12px] text-[#6B7280] mb-3">{vibeError}</p>
            <button
              onClick={() => loadWindow(activeWindow)}
              className="px-4 py-1.5 rounded-xl bg-[#111827] text-white font-sans text-[10px] tracking-widest uppercase hover:opacity-90 transition-opacity"
            >
              Tekrar Dene
            </button>
          </motion.div>
        ) : windowData?.vibe ? (
          <motion.div
            key={`vibe-${activeWindow}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="bg-[#F1F5F9] border border-[#111827]/20 rounded-2xl px-4 py-4 flex flex-col gap-3 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 w-24 h-24 bg-[#111827]/[0.04] rounded-full -translate-y-8 translate-x-8 pointer-events-none" />
            <div className="flex items-center justify-between relative">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[#111827] text-[14px] icon-filled">graphic_eq</span>
                <span className="font-sans text-[9px] tracking-[0.18em] uppercase text-[#111827]/70">
                  {WINDOW_TABS.find((t) => t.key === activeWindow)?.label} Vibin
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#111827]/10 border border-[#111827]/20 font-sans text-[10px] text-[#111827]/80 tracking-wide">
                {windowData.vibe.mood}
              </span>
            </div>
            <p className="font-sans text-[12px] text-[#111827] leading-relaxed relative">
              {windowData.vibe.summary}
            </p>

            {/* Türler */}
            {windowData.vibe.genres.length > 0 && (
              <div className="flex flex-wrap gap-1.5 relative">
                {windowData.vibe.genres.map((g, i) => (
                  <span
                    key={`${g}-${i}`}
                    className="px-2 py-0.5 rounded-full bg-white/60 border border-[#111827]/10 font-sans text-[10px] text-[#111827]/70"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            {/* En çok dinlenen parçalar */}
            {windowData.tracks.length > 0 && (
              <div className="flex items-center gap-1.5 pt-2 border-t border-[#111827]/10 relative">
                <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-[#6B7280]/60 flex-shrink-0">
                  Öne çıkan
                </span>
                <div className="flex flex-wrap gap-1 flex-1 min-w-0">
                  {windowData.tracks.slice(0, 6).map((t, i) => (
                    <span
                      key={`${t.title}-${i}`}
                      className="font-sans text-[10px] text-[#6B7280] truncate"
                      title={`${t.title} — ${t.artist}`}
                    >
                      {t.artist}
                      {i < Math.min(5, windowData.tracks.length - 1) ? " ·" : ""}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <motion.button
              onClick={fetchRecommendations}
              disabled={isLoadingRecommendations}
              whileTap={{ scale: 0.95 }}
              whileHover={{ scale: 1.02 }}
              className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#111827]/10 border border-[#111827]/20 text-[#111827] font-sans text-[10px] tracking-[0.1em] uppercase font-medium hover:bg-[#111827]/20 transition-colors disabled:opacity-50 relative"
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
            </motion.button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {/* ─── Öneri Yükleniyor ─── */}
      <AnimatePresence>
        {isLoadingRecommendations && (
          <motion.div
            key="rec-loading"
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
                <p className="font-sans text-[16px] text-[#111827] mb-1">Vibe'ına göre seçiyorum…</p>
                <motion.p
                  className="font-sans text-[11px] text-[#6B7280] leading-relaxed"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                >
                  Spotify dinleme örüntüne uygun şarkılar bulunuyor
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

      {/* ─── Öneri Listesi ─── */}
      {recommendationError && !isLoadingRecommendations && (
        <div className="py-6 px-4 bg-[#F1F5F9] border border-rose-500/20 rounded-2xl flex flex-col gap-3 items-center text-center">
          <span className="material-symbols-outlined text-rose-500/50 text-[32px]">error_outline</span>
          <p className="font-sans text-[13px] text-[#6B7280] leading-relaxed">{recommendationError}</p>
          <button
            onClick={fetchRecommendations}
            className="px-4 py-2 rounded-xl bg-[#F1F5F9] text-[#111827] font-sans text-[11px] tracking-widest uppercase hover:bg-[#E5E7EB] transition-colors"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {currentRecommendations && !isLoadingRecommendations && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
          <div className="px-4 py-3.5 bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl flex gap-3">
            <span className="material-symbols-outlined text-[#111827] text-[15px] icon-filled mt-0.5 flex-shrink-0">auto_awesome</span>
            <p className="font-sans text-[11px] text-[#6B7280] leading-relaxed">
              {currentRecommendations.reason}
            </p>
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
              renderItem={(mItem) => (
                <MusicTrackCard track={mItem.originalItem as MusicTrack} context="spotify-panel" />
              )}
            />
          </div>
        </motion.div>
      )}
    </div>
  );
}
