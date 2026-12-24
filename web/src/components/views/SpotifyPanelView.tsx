"use client";

import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import { useSpotifyNowPlaying, type PlaybackError } from "@/hooks/useSpotifyNowPlaying";
import MusicTrackCard from "@/components/MusicTrackCard";
import MasonryGallery from "@/components/MasonryGallery";
import AddToPlaylistSheet from "@/components/AddToPlaylistSheet";
import {
  ScalesMixer,
  Disc,
  TrackInfo,
  ProgressBar,
  useTransitionSound,
  type Track,
  type Layer,
} from "@/components/ui/music-player-widget";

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
    musicCollection,
    addToCollection,
    removeFromCollection,
  } = useMusicStore();
  const currentRecommendations = recommendationsByContext["spotify-panel"];

  const { spotifyConnected, connect } = useSpotifySession();
  const np = useSpotifyNowPlaying(spotifyConnected);

  // --- Currently Playing Actions ---
  const [showNowPlayingPlaylistSheet, setShowNowPlayingPlaylistSheet] = useState(false);

  const isNowPlayingLiked = useMemo(() => {
    if (!np.nowPlaying) return false;
    return musicCollection.some(
      (t) =>
        (t.spotifyId && t.spotifyId === np.nowPlaying?.id) ||
        (t.title.toLowerCase() === np.nowPlaying?.title.toLowerCase() &&
          t.artist.toLowerCase() === np.nowPlaying?.artist.toLowerCase())
    );
  }, [np.nowPlaying, musicCollection]);

  const handleLikeNowPlaying = async () => {
    if (!np.nowPlaying) return;

    const existing = musicCollection.find(
      (t) =>
        (t.spotifyId && t.spotifyId === np.nowPlaying?.id) ||
        (t.title.toLowerCase() === np.nowPlaying?.title.toLowerCase() &&
          t.artist.toLowerCase() === np.nowPlaying?.artist.toLowerCase())
    );

    if (existing) {
      removeFromCollection(existing.id);
    } else {
      const newTrack: MusicTrack = {
        id: `spotify-${np.nowPlaying.id}`,
        spotifyId: np.nowPlaying.id,
        title: np.nowPlaying.title,
        artist: np.nowPlaying.artist,
        albumArtUrl: np.nowPlaying.albumArtUrl || undefined,
        source: "spotify",
      };
      addToCollection(newTrack);

      // Spotify bağlı olduğundan, Spotify kitaplığına da eklemeyi dene
      try {
        await fetch("/api/spotify/save-track", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ spotifyId: np.nowPlaying.id }),
        });
      } catch { /* sessiz */ }
    }
  };

  // --- Premium Player States & Config ---
  const [isZoomed, setIsZoomed] = useState(false);
  const [direction, setDirection] = useState<"next" | "prev" | null>(null);
  const playTransitionSound = useTransitionSound();
  const lastTrackId = useRef<string | null>(null);
  const layerIdRef = useRef(1);

  const defaultTrack = useMemo<Track>(() => ({
    title: "Şarkı Seçilmedi",
    artist: "Spotify'da bir şarkı oynatın",
    cover: "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&q=80&w=600",
    src: "",
  }), []);

  const activeTrack = useMemo<Track>(() => {
    if (np.nowPlaying) {
      return {
        title: np.nowPlaying.title,
        artist: np.nowPlaying.artist,
        cover: np.nowPlaying.albumArtUrl || "https://images.unsplash.com/photo-1614613535308-eb5fbd3d2c17?auto=format&fit=crop&q=80&w=600",
        src: "",
      };
    }
    return defaultTrack;
  }, [np.nowPlaying, defaultTrack]);

  const [layers, setLayers] = useState<Layer[]>(() => [
    { id: 0, track: activeTrack, dir: null },
  ]);

  useEffect(() => {
    const trackId = np.nowPlaying?.id || "default";
    if (trackId === lastTrackId.current) return;

    if (lastTrackId.current !== null) {
      // Play oscillator bass transition sweep sound
      playTransitionSound(0.5);
    }
    lastTrackId.current = trackId;
    const id = layerIdRef.current++;

    setLayers((prev) => [
      ...prev,
      { id, track: activeTrack, dir: direction },
    ]);

    const t = setTimeout(() => {
      setLayers((prev) => prev.filter((l) => l.id === id));
      setDirection(null);
    }, 760);

    return () => clearTimeout(t);
  }, [activeTrack, direction, playTransitionSound, np.nowPlaying?.id]);

  // Smooth local progress bar ticking
  const [localProgress, setLocalProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    if (np.nowPlaying) {
      setLocalProgress((np.nowPlaying.progressMs || 0) / 1000);
      setDuration((np.nowPlaying.durationMs || 0) / 1000);
    } else {
      setLocalProgress(0);
      setDuration(0);
    }
  }, [np.nowPlaying?.id, np.nowPlaying?.progressMs, np.nowPlaying?.durationMs]);

  useEffect(() => {
    if (!np.isPlaying) return;
    const interval = setInterval(() => {
      setLocalProgress((p) => Math.min(duration, p + 1));
    }, 1000);
    return () => clearInterval(interval);
  }, [np.isPlaying, duration]);

  const handleNext = async () => {
    setDirection("next");
    await np.controls.next();
  };

  const handlePrev = async () => {
    setDirection("prev");
    await np.controls.previous();
  };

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
        setVibeError(
          data.error === "no_tracks"
            ? "Bu zaman aralığında dinlenmiş şarkı yok."
            : data.error === "login_required"
              ? "Vibe analizi için giriş yapmalısın."
              : "Vibe yüklenemedi."
        );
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
        <h3 className="font-sans text-[20px] text-text-primary mb-2 font-medium">
          Spotify Bağlantısı Gerekli
        </h3>
        <p className="font-sans text-[13px] text-text-secondary max-w-[280px] mb-6">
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

  const playbackErr = playbackErrorLabel(np.error);

  return (
    <div className="flex flex-col px-5 pt-5 pb-32 gap-5 h-full">
      {/* ─── Premium Spotify Player Kartı ─── */}
      <div 
        className="flex justify-center w-full"
        onClick={(e) => {
          if (!(e.target as HTMLElement).closest('.mask'))
            setIsZoomed(false);
        }}
      >
        <m.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          className={`card ${np.isPlaying ? 'is-playing' : ''} ${isZoomed ? 'is-zoomed' : ''}`}
        >
          <Disc
            layers={layers}
            isPlaying={np.isPlaying}
            isZoomed={isZoomed}
            trackKey={np.nowPlaying?.id || "default"}
            direction={direction}
            onZoomToggle={() => setIsZoomed((z) => !z)}
          />
          <div className="info">
            <ScalesMixer isPlaying={np.isPlaying} />
            <TrackInfo layers={layers} />
            <ProgressBar
              currentTime={localProgress}
              duration={duration}
              onSeek={() => {}}
            />
            {/* Spotify-connected Controls */}
            <div className="controls">
              <button 
                className="ctrl" 
                onClick={handlePrev} 
                aria-label="Previous"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M19 5L8 12l11 7zM5 5h2v14H5z" />
                </svg>
              </button>
              <button
                className="ctrl ctrl-play"
                onClick={np.isPlaying ? np.controls.pause : np.controls.play}
                aria-label={np.isPlaying ? 'Pause' : 'Play'}
              >
                {np.isPlaying ? (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                    <path d="M6 5h3v14H6zM15 5h3v14h-3z" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
                    <path d="M7 5v14l11-7z" />
                  </svg>
                )}
              </button>
              <button 
                className="ctrl" 
                onClick={handleNext} 
                aria-label="Next"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
                  <path d="M5 5l11 7L5 19zM17 5h2v14h-2z" />
                </svg>
              </button>
            </div>
          </div>
          {np.nowPlaying && (
            <div className="w-full flex justify-between items-center pt-3 border-t border-black/5 dark:border-white/10 mt-1">
              <button
                onClick={() => setShowNowPlayingPlaylistSheet(true)}
                className="flex items-center gap-1.5 text-[11px] text-text-secondary hover:text-text-primary dark:hover:text-white transition-colors"
              >
                <span className="material-symbols-outlined text-[16px]">playlist_add</span>
                Koleksiyona Ekle
              </button>
              <button
                onClick={handleLikeNowPlaying}
                className="flex items-center gap-1.5 text-[11px] text-text-secondary hover:text-text-primary dark:hover:text-white transition-colors"
              >
                <span className={`material-symbols-outlined text-[16px] ${isNowPlayingLiked ? "text-rose-500 icon-filled" : ""}`}>
                  favorite
                </span>
                {isNowPlayingLiked ? "Beğenildi" : "Beğen"}
              </button>
            </div>
          )}
          {playbackErr && (
            <div className="w-full mt-2 text-center text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/20 dark:text-amber-400 py-1.5 rounded-lg border border-amber-200/30">
              {playbackErr}
            </div>
          )}
        </m.div>
      </div>

      {/* ─── Vibe Window Sekmeleri ─── */}
      <div>
        <p className="font-sans text-[10px] tracking-[0.18em] uppercase text-text-secondary mb-2.5 px-1">
          Vibe Aralığı
        </p>
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {WINDOW_TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveWindow(tab.key)}
              className={`flex-shrink-0 px-3.5 py-1.5 rounded-full font-sans text-[11px] tracking-wide font-medium border transition-all duration-200 ${
                activeWindow === tab.key
                  ? "bg-text-primary text-white border-text-primary"
                  : "bg-transparent text-text-secondary border-border hover:border-[#D1D5DB]"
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
          <m.div
            key="vibe-loading"
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="bg-surface-raised border border-border rounded-2xl px-5 py-6 flex items-center justify-center gap-3"
          >
            <m.span
              className="material-symbols-outlined text-text-secondary text-[18px]"
              animate={{ rotate: 360 }}
              transition={{ repeat: Infinity, duration: 1.4, ease: "linear" }}
            >
              progress_activity
            </m.span>
            <p className="font-sans text-[11px] text-text-secondary">Vibe analiz ediliyor…</p>
          </m.div>
        ) : vibeError ? (
          <m.div
            key="vibe-error"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="bg-surface-raised border border-rose-500/20 rounded-2xl px-5 py-5 text-center"
          >
            <p className="font-sans text-[12px] text-text-secondary mb-3">{vibeError}</p>
            <button
              onClick={() => loadWindow(activeWindow)}
              className="px-4 py-1.5 rounded-xl bg-text-primary text-white font-sans text-[10px] tracking-widest uppercase hover:opacity-90 transition-opacity"
            >
              Tekrar Dene
            </button>
          </m.div>
        ) : windowData?.vibe ? (
          <m.div
            key={`vibe-${activeWindow}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="bg-surface-raised border border-text-primary/20 rounded-2xl px-4 py-4 flex flex-col gap-3 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 w-24 h-24 bg-text-primary/[0.04] rounded-full -translate-y-8 translate-x-8 pointer-events-none" />
            <div className="flex items-center justify-between relative">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-text-primary text-[14px] icon-filled">graphic_eq</span>
                <span className="font-sans text-[9px] tracking-[0.18em] uppercase text-text-primary/70">
                  {WINDOW_TABS.find((t) => t.key === activeWindow)?.label} Vibin
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-text-primary/10 border border-text-primary/20 font-sans text-[10px] text-text-primary/80 tracking-wide">
                {windowData.vibe.mood}
              </span>
            </div>
            <p className="font-sans text-[12px] text-text-primary leading-relaxed relative">
              {windowData.vibe.summary}
            </p>

            {/* Türler */}
            {windowData.vibe.genres.length > 0 && (
              <div className="flex flex-wrap gap-1.5 relative">
                {windowData.vibe.genres.map((g, i) => (
                  <span
                    key={`${g}-${i}`}
                    className="px-2 py-0.5 rounded-full bg-white/60 border border-text-primary/10 font-sans text-[10px] text-text-primary/70"
                  >
                    {g}
                  </span>
                ))}
              </div>
            )}

            {/* En çok dinlenen parçalar */}
            {windowData.tracks.length > 0 && (
              <div className="flex items-center gap-1.5 pt-2 border-t border-text-primary/10 relative">
                <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-secondary/60 flex-shrink-0">
                  Öne çıkan
                </span>
                <div className="flex flex-wrap gap-1 flex-1 min-w-0">
                  {windowData.tracks.slice(0, 6).map((t, i) => (
                    <span
                      key={`${t.title}-${i}`}
                      className="font-sans text-[10px] text-text-secondary truncate"
                      title={`${t.title} — ${t.artist}`}
                    >
                      {t.artist}
                      {i < Math.min(5, windowData.tracks.length - 1) ? " ·" : ""}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <m.button
              onClick={fetchRecommendations}
              disabled={isLoadingRecommendations}
              whileTap={{ scale: 0.95 }}
              whileHover={{ scale: 1.02 }}
              className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-text-primary/10 border border-text-primary/20 text-text-primary font-sans text-[10px] tracking-[0.1em] uppercase font-medium hover:bg-text-primary/20 transition-colors disabled:opacity-50 relative"
            >
              {isLoadingRecommendations ? (
                <m.span
                  className="material-symbols-outlined text-[13px] icon-filled"
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                >
                  progress_activity
                </m.span>
              ) : (
                <span className="material-symbols-outlined text-[13px] icon-filled">auto_awesome</span>
              )}
              {isLoadingRecommendations ? "Öneriler yükleniyor…" : "Bu Vibe'a Göre Öner"}
            </m.button>
          </m.div>
        ) : null}
      </AnimatePresence>

      {/* ─── Öneri Yükleniyor ─── */}
      <AnimatePresence>
        {isLoadingRecommendations && (
          <m.div
            key="rec-loading"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-col gap-5"
          >
            <div className="bg-surface-raised border border-text-primary/15 rounded-2xl px-5 py-6 flex flex-col items-center gap-4">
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
                  auto_awesome
                </m.span>
              </m.div>
              <div className="text-center">
                <p className="font-sans text-[16px] text-text-primary mb-1">Vibe'ına göre seçiyorum…</p>
                <m.p
                  className="font-sans text-[11px] text-text-secondary leading-relaxed"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                >
                  Spotify dinleme örüntüne uygun şarkılar bulunuyor
                </m.p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <m.div
                  key={i}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.08 }}
                  className="rounded-2xl overflow-hidden bg-surface-raised border border-border"
                >
                  <div className="aspect-square bg-border animate-pulse" />
                  <div className="p-3 flex flex-col gap-2">
                    <div className="h-3 bg-border rounded animate-pulse w-4/5" />
                    <div className="h-2.5 bg-border rounded animate-pulse w-3/5" />
                  </div>
                  <div className="h-10 border-t border-border bg-border/50 animate-pulse" />
                </m.div>
              ))}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* ─── Öneri Listesi ─── */}
      {recommendationError && !isLoadingRecommendations && (
        <div className="py-6 px-4 bg-surface-raised border border-rose-500/20 rounded-2xl flex flex-col gap-3 items-center text-center">
          <span className="material-symbols-outlined text-rose-500/50 text-[32px]">error_outline</span>
          <p className="font-sans text-[13px] text-text-secondary leading-relaxed">{recommendationError}</p>
          <button
            onClick={fetchRecommendations}
            className="px-4 py-2 rounded-xl bg-surface-raised text-text-primary font-sans text-[11px] tracking-widest uppercase hover:bg-border transition-colors"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {currentRecommendations && !isLoadingRecommendations && (
        <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
          <div className="px-4 py-3.5 bg-surface-raised border border-text-primary/15 rounded-2xl flex gap-3">
            <span className="material-symbols-outlined text-text-primary text-[15px] icon-filled mt-0.5 flex-shrink-0">auto_awesome</span>
            <p className="font-sans text-[11px] text-text-secondary leading-relaxed">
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
        </m.div>
      )}
      {np.nowPlaying && (
        <AddToPlaylistSheet
          open={showNowPlayingPlaylistSheet}
          onClose={() => setShowNowPlayingPlaylistSheet(false)}
          track={{
            title: np.nowPlaying.title,
            artist: np.nowPlaying.artist,
            spotifyId: np.nowPlaying.id,
          }}
          trackLabel={`${np.nowPlaying.title} — ${np.nowPlaying.artist}`}
        />
      )}
    </div>
  );
}
