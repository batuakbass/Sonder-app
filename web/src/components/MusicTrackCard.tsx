"use client";

import { useState, useEffect, useRef } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import MiniAudioPlayer from "@/components/MiniAudioPlayer";
import AddToPlaylistSheet from "@/components/AddToPlaylistSheet";
// Lightweight invisible audio element that plays the preview when this track
// is the globally active one. Used by the in-card quick play button so the
// 30-second preview starts without opening the actions panel.
function TrackPreviewAudio({ src }: { src: string }) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const { isPlaying, setIsPlaying } = useMusicStore();

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.play().catch(() => setIsPlaying(false));
    } else {
      audio.pause();
    }
  }, [isPlaying, setIsPlaying]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    const onEnded = () => setIsPlaying(false);
    audio.addEventListener("ended", onEnded);
    return () => audio.removeEventListener("ended", onEnded);
  }, [setIsPlaying]);

  return <audio ref={audioRef} src={src} preload="auto" />;
}

function SpotifyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  );
}

interface MusicTrackCardProps {
  track: MusicTrack;
  context: "discovery" | "mood" | "focus" | "search" | "collection" | "spotify-panel";
  showReason?: string;
  variant?: "compact" | "full";
}

export default function MusicTrackCard({
  track,
  context,
  showReason,
  variant = "full",
}: MusicTrackCardProps) {
  const {
    addToCollection,
    removeFromCollection,
    isInCollection,
    addListenEvent,
    activeTrack,
    setActiveTrack,
    isPlaying,
    setIsPlaying,
  } = useMusicStore();

  const isThisTrackActive = activeTrack?.id === track.id;
  const isThisTrackPlaying = isThisTrackActive && isPlaying;

  const handleQuickPlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!track.previewUrl) return;
    if (!isThisTrackActive) {
      setActiveTrack(track);
      setIsPlaying(true);
    } else {
      setIsPlaying(!isPlaying);
    }
  };

  const { spotifyConnected } = useSpotifySession();
  const [reaction, setReaction] = useState<"loved" | "disliked" | null>(null);
  const [showActions, setShowActions] = useState(false);
  const [savedToSpotify, setSavedToSpotify] = useState(false);
  const [showPlaylistSheet, setShowPlaylistSheet] = useState(false);
  const inCollection = isInCollection(track.id);
  const showPlaylistAction = true; // Tüm bağlamlarda koleksiyona/playlist'e eklemeye izin ver

  // Spotify ID & URL arka planda arama / çözümleme durumları
  const [resolvedSpotifyId, setResolvedSpotifyId] = useState<string | null>(track.spotifyId || null);
  const [resolvedSpotifyUrl, setResolvedSpotifyUrl] = useState<string | null>(track.spotifyUrl || null);

  useEffect(() => {
    if (showActions && !resolvedSpotifyId && spotifyConnected) {
      const resolve = async () => {
        try {
          const res = await fetch(
            `/api/spotify/resolve-track?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(track.artist)}`
          );
          if (res.ok) {
            const data = await res.json();
            if (data.spotifyId) {
              setResolvedSpotifyId(data.spotifyId);
              setResolvedSpotifyUrl(data.spotifyUrl);
            }
          }
        } catch { /* sessiz */ }
      };
      resolve();
    }
  }, [showActions, resolvedSpotifyId, track.title, track.artist, spotifyConnected]);

  const handleSaveToSpotifyLikes = async () => {
    if (!track.spotifyId || savedToSpotify) return;
    try {
      const res = await fetch("/api/spotify/save-track", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spotifyId: track.spotifyId }),
      });
      if (res.ok) setSavedToSpotify(true);
    } catch { /* sessiz */ }
  };

  const handleLove = async () => {
    if (inCollection) {
      removeFromCollection(track.id);
      setReaction(null);
      addListenEvent({ trackId: track.id, reaction: "disliked", context });
    } else {
      addToCollection(track);
      setReaction("loved");
      addListenEvent({ trackId: track.id, reaction: "loved", context });

      // Spotify bağlıysa Spotify kitaplığına da kaydet
      const idToSave = resolvedSpotifyId || track.spotifyId;
      if (spotifyConnected) {
        try {
          const res = await fetch("/api/spotify/save-track", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              spotifyId: idToSave,
              title: track.title,
              artist: track.artist,
            }),
          });
          if (res.ok) setSavedToSpotify(true);
        } catch { /* sessiz */ }
      }
    }
  };

  const handleDislike = () => {
    setReaction("disliked");
    if (inCollection) removeFromCollection(track.id);
    addListenEvent({ trackId: track.id, reaction: "disliked", context });
  };

  const handleSkip = () => {
    addListenEvent({ trackId: track.id, reaction: "skipped", context });
  };

  // ── Compact variant — koleksiyon listesi için ──
  if (variant === "compact") {
    return (
      <m.div
        layout
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, x: -16 }}
        transition={{ type: "spring", stiffness: 300, damping: 28 }}
        className="flex items-center gap-3.5 py-3 px-2 rounded-[16px] hover:bg-black/[0.03] transition-colors group cursor-pointer"
      >
        {/* Albüm Kapağı */}
        <div className="w-14 h-14 rounded-[12px] overflow-hidden flex-shrink-0 bg-black/[0.04] relative">
          {track.albumArtUrl ? (
            <img
              src={track.albumArtUrl}
              alt={track.album || track.title}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <span className="material-symbols-outlined text-black/30 text-[24px]">music_note</span>
            </div>
          )}
          <div className="absolute inset-0 border border-black/[0.06] rounded-[12px] pointer-events-none" />
        </div>

        {/* Bilgi */}
        <div className="flex flex-col flex-1 min-w-0 justify-center">
          <span className="font-sans text-[15px] text-text-primary truncate leading-tight font-semibold tracking-tight">
            {track.title}
          </span>
          <span className="font-sans text-[13px] text-text-tertiary truncate mt-0.5 tracking-tight font-medium">
            {track.artist}
          </span>
        </div>

        {/* Aksiyon: Koleksiyondan çıkar */}
        <button
          onClick={(e) => { e.stopPropagation(); handleLove(); }}
          className="w-10 h-10 flex items-center justify-center rounded-full text-text-tertiary hover:bg-black/[0.05] hover:text-text-primary transition-colors mr-1"
        >
          <span className={`material-symbols-outlined text-[20px] ${inCollection ? "icon-filled text-[#1d1d1f]" : ""}`}>favorite</span>
        </button>
      </m.div>
    );
  }

  // ── Full variant — keşif kartı (compact square + slide-up expand) ──
  return (
    <div className="flex flex-col w-full">
    <div
      className="relative w-full aspect-square rounded-2xl overflow-hidden bg-surface cursor-pointer group"
      style={{ boxShadow: "0 4px 20px -4px rgba(0,0,0,0.18)" }}
      onClick={() => setShowActions((prev) => !prev)}
    >
      {/* Album Art (full bleed) */}
      <div className="absolute inset-0 bg-surface-raised">
        {track.albumArtUrl ? (
          <img
            src={track.albumArtUrl}
            alt={track.album || track.title}
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-[1.04]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-surface-raised">
            <span className="material-symbols-outlined text-text-tertiary text-[48px]">album</span>
          </div>
        )}
      </div>

      {/* Dim overlay when not expanded — subtle gradient at bottom */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/40 via-transparent to-transparent pointer-events-none" />

      {/* Koleksiyonda rozeti — top-right */}
      <AnimatePresence>
        {inCollection && !showActions && (
          <m.div
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-surface/70 backdrop-blur-xl flex items-center justify-center border border-border z-10 pointer-events-none"
          >
            <span className="material-symbols-outlined icon-filled text-text-primary text-[14px]">favorite</span>
          </m.div>
        )}
      </AnimatePresence>

      {/* Default: center play/pause button — direct 30s preview */}
      <AnimatePresence>
        {!showActions && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none"
          >
            <button
              onClick={handleQuickPlay}
              disabled={!track.previewUrl}
              title={
                !track.previewUrl
                  ? "Önizleme yok"
                  : isThisTrackPlaying
                    ? "Duraklat"
                    : "30s önizleme"
              }
              className={`pointer-events-auto w-11 h-11 rounded-full backdrop-blur-md border flex items-center justify-center transition-all duration-200 active:scale-95
                ${isThisTrackPlaying
                  ? "bg-text-primary/95 border-text-primary text-white opacity-100 shadow-[0_4px_18px_rgba(0,0,0,0.35)]"
                  : "bg-surface/70 border-border/60 text-text-primary opacity-0 group-hover:opacity-100"
                }
                ${!track.previewUrl ? "cursor-not-allowed" : ""}
              `}
            >
              {isThisTrackPlaying ? (
                <m.div
                  key="pause"
                  initial={{ scale: 0.7, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="flex items-center gap-[3px]"
                >
                  {[0, 1, 2].map((i) => (
                    <m.div
                      key={i}
                      className="w-[2.5px] bg-white rounded-full"
                      animate={{ height: ["6px", "14px", "6px"] }}
                      transition={{
                        duration: 0.6,
                        repeat: Infinity,
                        delay: i * 0.15,
                        ease: "easeInOut",
                      }}
                    />
                  ))}
                </m.div>
              ) : (
                <span className="material-symbols-outlined icon-filled text-[22px]">
                  play_arrow
                </span>
              )}
            </button>
          </m.div>
        )}
      </AnimatePresence>

      {/* Hidden audio element — drives playback when this track is active
          and the expanded actions panel (which has its own player) isn't open */}
      {isThisTrackActive && !showActions && track.previewUrl && (
        <TrackPreviewAudio src={track.previewUrl} />
      )}

      {/* Expanded: slide-up info + actions panel */}
      <AnimatePresence>
        {showActions && (
          <m.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 400, damping: 36 }}
            className="absolute inset-0 bg-surface/95 backdrop-blur-2xl z-20 flex flex-col p-3 gap-2.5 overflow-y-auto overscroll-contain"
            onClick={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
          >
            {/* Track info */}
            <div className="pr-7">
              <p className="font-sans text-[13px] font-semibold text-text-primary tracking-tight leading-tight line-clamp-1">
                {track.title}
              </p>
              <p className="font-sans text-[11px] text-text-secondary mt-0.5 truncate tracking-tight">
                {track.artist}
              </p>
            </div>

            {/* Close button */}
            <button
              onClick={(e) => { e.stopPropagation(); setShowActions(false); }}
              className="absolute top-2.5 right-2.5 w-6 h-6 flex items-center justify-center rounded-full bg-surface-raised border border-border text-text-secondary hover:text-text-primary transition-colors"
            >
              <span className="material-symbols-outlined text-[13px]">close</span>
            </button>

            {/* Audio preview */}
            <div onClick={(e) => e.stopPropagation()}>
              <MiniAudioPlayer track={track} />
            </div>

            {/* Action row */}
            <div className="flex gap-1.5">
              <button
                onClick={handleDislike}
                className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl bg-surface-raised border border-border text-text-secondary hover:text-text-primary transition-colors text-[11px] font-semibold ${
                  reaction === "disliked" ? "border-rose-500/30 text-rose-500" : ""
                }`}
              >
                <span className={`material-symbols-outlined text-[15px] ${reaction === "disliked" ? "icon-filled" : ""}`}>thumb_down</span>
                Geç
              </button>

              <button
                onClick={handleLove}
                className={`flex-1 flex items-center justify-center gap-1 py-2 rounded-xl transition-all text-[11px] font-bold ${
                  inCollection
                    ? "bg-text-primary text-white border border-transparent"
                    : "bg-text-primary text-white border border-transparent hover:opacity-90"
                }`}
              >
                <span className={`material-symbols-outlined text-[15px] ${inCollection ? "icon-filled" : ""}`}>favorite</span>
                {inCollection ? "Kayıtlı" : "Beğen"}
              </button>

              {showPlaylistAction && (
                <button
                  onClick={(e) => { e.stopPropagation(); setShowPlaylistSheet(true); }}
                  className="w-9 h-9 flex items-center justify-center rounded-xl bg-surface-raised border border-border text-text-secondary hover:text-text-primary transition-colors flex-shrink-0"
                  title="Koleksiyona Ekle"
                >
                  <span className="material-symbols-outlined text-[16px]">playlist_add</span>
                </button>
              )}
            </div>

            {/* Spotify open link */}
            {(resolvedSpotifyUrl || track.spotifyUrl || track.title) && (
              <a
                href={
                  resolvedSpotifyId
                    ? `https://open.spotify.com/track/${resolvedSpotifyId}`
                    : track.spotifyUrl ||
                      `https://open.spotify.com/search/${encodeURIComponent(`${track.artist} ${track.title}`)}`
                }
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => addListenEvent({ trackId: track.id, reaction: "saved", context })}
                className="w-full flex items-center justify-center gap-1.5 py-2 bg-surface-raised border border-border rounded-xl transition-colors text-[11px] font-semibold text-text-secondary hover:text-text-primary"
              >
                <SpotifyIcon className="w-4 h-4 text-[#1DB954]" />
                Spotify'da Aç
              </a>
            )}
          </m.div>
        )}
      </AnimatePresence>

      {showPlaylistAction && (
        <AddToPlaylistSheet
          open={showPlaylistSheet}
          onClose={() => setShowPlaylistSheet(false)}
          track={{
            title: track.title,
            artist: track.artist,
            spotifyId: resolvedSpotifyId || track.spotifyId
          }}
          trackLabel={`${track.title} — ${track.artist}`}
        />
      )}
    </div>

      {/* Poster altı: şarkı + sanatçı — beğenmeden önce okunabilirlik için */}
      <div className="w-full min-w-0 pt-2 px-0.5">
        <div
          className="font-sans text-[12.5px] font-semibold text-text-primary tracking-tight leading-snug whitespace-nowrap overflow-hidden text-ellipsis"
          title={track.title}
        >
          {track.title}
        </div>
        <div
          className="font-sans text-[10.5px] text-text-secondary tracking-[0.02em] leading-snug whitespace-nowrap overflow-hidden text-ellipsis mt-[3px]"
          title={track.artist}
        >
          {track.artist}
        </div>
      </div>
    </div>
  );
}
