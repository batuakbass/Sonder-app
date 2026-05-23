"use client";

import { useState, useEffect } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";
import MiniAudioPlayer from "@/components/MiniAudioPlayer";
import AddToPlaylistSheet from "@/components/AddToPlaylistSheet";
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
  } = useMusicStore();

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

  // ── Full variant — keşif kartı ──
  return (
    <div
      className="relative h-full w-full rounded-[24px] overflow-hidden bg-[#f5f5f7] cursor-pointer group isolation-auto"
      style={{ boxShadow: "0 8px 30px -8px rgba(0,0,0,0.12)" }}
      onClick={() => !showActions && setShowActions(true)}
    >
      {/* Background Image */}
      <div className="absolute inset-0 bg-surface-raised">
        {track.albumArtUrl ? (
          <img
            src={track.albumArtUrl}
            alt={track.album || track.title}
            className="w-full h-full object-cover transition-transform duration-[1.2s] cubic-bezier(0.16, 1, 0.3, 1) group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-surface-raised">
            <span className="material-symbols-outlined text-black/10 text-[80px]">album</span>
          </div>
        )}
      </div>

      {/* Koleksiyonda rozeti */}
      <AnimatePresence>
        {inCollection && (
          <m.div
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/70 backdrop-blur-2xl saturate-150 flex items-center justify-center shadow-[0_2px_10px_rgba(0,0,0,0.08)] border border-white/40 z-10 pointer-events-none"
          >
            <span className="material-symbols-outlined icon-filled text-text-primary text-[18px]">favorite</span>
          </m.div>
        )}
      </AnimatePresence>

      {/* Default Content (Not expanded) */}
      <AnimatePresence>
        {!showActions && (
          <m.div 
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="absolute bottom-0 left-0 w-full p-3.5 flex flex-col justify-end z-10"
          >
            <div className="bg-white/70 backdrop-blur-[32px] saturate-200 border border-white/50 shadow-[0_8px_30px_rgb(0,0,0,0.08)] rounded-[20px] p-4 flex flex-col pointer-events-auto relative overflow-hidden">
              <div className="absolute inset-0 bg-gradient-to-b from-white/40 to-transparent pointer-events-none" />
              <div className="relative z-10">
                <p className="font-sans text-[16px] font-semibold text-text-primary tracking-tight leading-tight line-clamp-1">
                  {track.title}
                </p>
                <p className="font-sans text-[13px] text-text-tertiary mt-1 font-medium truncate tracking-tight">
                  {track.artist}
                  {track.album && <span className="opacity-70"> · {track.album}</span>}
                </p>
                {showReason && (
                  <p className="font-sans text-[12px] text-text-tertiary mt-2.5 leading-relaxed line-clamp-2">
                    {showReason}
                  </p>
                )}
                <div className="mt-3.5" onClick={(e) => e.stopPropagation()}>
                  <MiniAudioPlayer track={track} />
                </div>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Expanded Actions Overlay */}
      <AnimatePresence>
        {showActions && (
          <m.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 400, damping: 30 }}
            className="absolute inset-0 bg-white/75 backdrop-blur-[40px] saturate-200 p-6 flex flex-col z-20 overflow-y-auto no-scrollbar"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
               onClick={(e) => { e.stopPropagation(); setShowActions(false); }}
               className="absolute top-5 right-5 w-8 h-8 flex items-center justify-center rounded-full bg-black/5 hover:bg-black/10 text-text-primary transition-colors"
            >
                <span className="material-symbols-outlined text-[14px]">close</span>
            </button>

            <div className="pt-2 pr-10">
              <p className="font-sans text-[20px] font-bold text-text-primary tracking-tight leading-tight line-clamp-2">
                {track.title}
              </p>
              <p className="font-sans text-[15px] text-text-tertiary mt-1.5 font-medium truncate tracking-tight">
                {track.artist}
              </p>
              <div className="mt-6 pointer-events-auto">
                <MiniAudioPlayer track={track} />
              </div>
            </div>

            <div className="flex flex-col gap-3 mt-auto pt-6 border-t border-black/5">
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
                  className="w-full flex items-center justify-center gap-2 py-3.5 bg-[#1DB954]/10 hover:bg-[#1DB954]/20 text-text-primary rounded-2xl transition-colors font-semibold text-[14px] tracking-tight"
                >
                  <SpotifyIcon className="w-5 h-5 text-[#1DB954]" />
                  Spotify'da Aç
                </a>
              )}

              <div className="flex gap-2.5">
                <button
                  onClick={handleDislike}
                  className="flex-1 flex items-center justify-center gap-2 py-3 bg-white hover:bg-black/[0.02] border border-black/5 text-text-tertiary hover:text-text-primary shadow-[0_2px_8px_rgba(0,0,0,0.04)] rounded-2xl transition-colors text-[13px] tracking-tight font-semibold"
                >
                  <span className={`material-symbols-outlined text-[18px] ${reaction === "disliked" ? "icon-filled text-rose-500" : ""}`}>thumb_down</span>
                  Geç
                </button>

                <button
                  onClick={handleLove}
                  className={`flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl transition-all text-[13px] tracking-tight font-bold shadow-[0_2px_8px_rgba(0,0,0,0.08)] ${
                    inCollection
                      ? "bg-text-primary text-white"
                      : "bg-text-primary hover:bg-black text-white"
                  }`}
                >
                  <span className={`material-symbols-outlined text-[18px] ${inCollection ? "icon-filled text-white" : ""}`}>favorite</span>
                  {inCollection ? "Kayıtlı" : "Beğen"}
                </button>
              </div>

              {showPlaylistAction && (
                <button
                  onClick={(e) => { e.stopPropagation(); setShowPlaylistSheet(true); }}
                  className="w-full flex items-center justify-center gap-2 py-3 bg-white hover:bg-black/[0.02] border border-black/5 text-text-primary shadow-[0_2px_8px_rgba(0,0,0,0.04)] rounded-2xl transition-colors text-[13px] tracking-tight font-semibold"
                >
                  <span className="material-symbols-outlined text-[18px] text-[#1DB954]">playlist_add</span>
                  {spotifyConnected ? "Playlist / Koleksiyona Ekle" : "Koleksiyona Ekle"}
                </button>
              )}

              {spotifyConnected && (resolvedSpotifyId || track.spotifyId) && (
                <button
                  onClick={handleSaveToSpotifyLikes}
                  disabled={savedToSpotify}
                  className={`w-full py-2.5 flex justify-center items-center gap-1.5 mt-2 text-[12px] font-medium tracking-wide transition-colors ${
                    savedToSpotify ? "text-[#1DB954]" : "text-text-tertiary hover:text-text-primary"
                  }`}
                >
                  {savedToSpotify ? "Spotify Beğenilerine Eklendi" : "+ Spotify Kitaplığına Kaydet"}
                </button>
              )}
            </div>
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
  );
}
