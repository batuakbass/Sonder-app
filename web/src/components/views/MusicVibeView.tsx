"use client";

import { useState, useEffect } from "react";
import { m, AnimatePresence } from "framer-motion";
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

  return (
    <div className="flex flex-col px-5 pt-5 pb-32 gap-6 h-full">
      {/* ─── Current Vibe Kartı ─── */}
      <AnimatePresence>
        {vibeLoading ? (
          <m.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="bg-surface-raised border border-border rounded-2xl px-5 py-4 flex items-center gap-3"
          >
            <m.div
              className="w-8 h-8 rounded-lg bg-text-primary/10 flex items-center justify-center"
              animate={{ opacity: [0.5, 1, 0.5] }}
              transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
            >
              <span className="material-symbols-outlined text-text-primary text-[16px] icon-filled">graphic_eq</span>
            </m.div>
            <p className="font-sans text-[11px] text-text-secondary">Spotify verisi analiz ediliyor…</p>
          </m.div>
        ) : currentVibe ? (
          <m.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-surface-raised border border-text-primary/20 rounded-2xl px-4 py-4 flex flex-col gap-3 relative overflow-hidden"
          >
            <div className="absolute top-0 right-0 w-24 h-24 bg-text-primary/[0.04] rounded-full -translate-y-8 translate-x-8 pointer-events-none" />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-text-primary text-[14px] icon-filled">graphic_eq</span>
                <span className="font-sans text-[9px] tracking-[0.18em] uppercase text-text-primary/70">
                  Güncel Vibin
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-text-primary/10 border border-text-primary/20 font-sans text-[10px] text-text-primary/80 tracking-wide">
                {currentVibe.mood}
              </span>
            </div>
            <p className="font-sans text-[12px] text-text-primary leading-relaxed">
              {currentVibe.summary}
            </p>
            {/* Şu an çalıyor */}
            {nowPlaying && (
              <div className="flex items-center gap-2 py-2 border-t border-text-primary/10">
                {nowPlaying.albumArtUrl && (
                  <img src={nowPlaying.albumArtUrl} alt="" className="w-7 h-7 rounded-md object-cover flex-shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-sans text-[10px] text-text-secondary truncate">
                    <span className="text-[#1DB954]">▶</span> {nowPlaying.title} — {nowPlaying.artist}
                  </p>
                </div>
              </div>
            )}

            {/* Son dinlenenler */}
            {recentTracks.length > 0 && (
              <div className="flex items-center gap-1.5 pt-1 border-t border-text-primary/10">
                <span className="font-sans text-[9px] tracking-[0.12em] uppercase text-text-secondary/60 flex-shrink-0">Son</span>
                {recentTracks.map((t, i) => (
                  <a key={`recent-${t.id}-${i}`} href={t.spotifyUrl} target="_blank" rel="noopener noreferrer" title={`${t.title} — ${t.artist}`}>
                    {t.albumArtUrl
                      ? <img src={t.albumArtUrl} alt={t.title} className="w-7 h-7 rounded-md object-cover hover:opacity-80 transition-opacity" />
                      : <div className="w-7 h-7 rounded-md bg-surface-raised flex items-center justify-center"><span className="material-symbols-outlined text-[12px] text-text-secondary">music_note</span></div>
                    }
                  </a>
                ))}
              </div>
            )}

            <button
              onClick={fetchRecommendations}
              disabled={isLoadingRecommendations}
              className="self-start flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-text-primary/10 border border-text-primary/20 text-text-primary font-sans text-[10px] tracking-[0.1em] uppercase font-medium hover:bg-text-primary/20 transition-colors disabled:opacity-50"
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
            </button>
          </m.div>
        ) : null}
      </AnimatePresence>

      {/* Yükleniyor — Zengin Bekleme Ekranı */}
      {isLoadingRecommendations && (
        <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-5">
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
                auto_awesome
              </m.span>
            </m.div>
            <div className="text-center">
              <p className="font-sans text-[16px] text-text-primary mb-1">Vibe analiz ediliyor…</p>
              <m.p
                className="font-sans text-[11px] text-text-secondary leading-relaxed"
                animate={{ opacity: [0.5, 1, 0.5] }}
                transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
              >
                Son dinlediklerine göre şarkılar seçiliyor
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

      {/* Hata */}
      {recommendationError && !isLoadingRecommendations && (
        <div className="py-6 px-4 bg-surface-raised border border-rose-500/20 rounded-2xl flex flex-col gap-3 items-center text-center">
          <span className="material-symbols-outlined text-rose-500/50 text-[32px]">
            error_outline
          </span>
          <p className="font-sans text-[13px] text-text-secondary leading-relaxed">
            {recommendationError}
          </p>
          <button
            onClick={fetchRecommendations}
            className="px-4 py-2 rounded-xl bg-surface-raised text-text-primary font-sans text-[11px] tracking-widest uppercase hover:bg-border transition-colors"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Öneri Listesi */}
      {currentRecommendations && !isLoadingRecommendations && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="flex flex-col gap-4"
        >
          {/* Gemini'nin açıklaması */}
          <div className="px-4 py-3.5 bg-surface-raised border border-text-primary/15 rounded-2xl flex gap-3">
            <span className="material-symbols-outlined text-text-primary text-[15px] icon-filled mt-0.5 flex-shrink-0">auto_awesome</span>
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
        </m.div>
      )}
    </div>
  );
}
