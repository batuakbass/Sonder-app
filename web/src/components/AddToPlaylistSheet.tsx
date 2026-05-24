"use client";

import { useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import {
  useSpotifyPlaylists,
  type AddTrackInput,
} from "@/hooks/useSpotifyPlaylists";
import { useMusicStore, type MusicTrack } from "@/store/useMusicStore";
import { useSpotifySession } from "@/hooks/useSpotifySession";

// Helper function to build a local MusicTrack object
function buildMusicTrack(input: AddTrackInput): MusicTrack {
  const id = input.spotifyId ? `spotify-${input.spotifyId}` : `manual-${crypto.randomUUID()}`;
  return {
    id,
    title: input.title,
    artist: input.artist,
    spotifyId: input.spotifyId,
    source: input.spotifyId ? "spotify" : "manual",
  };
}

interface AddToPlaylistSheetProps {
  open: boolean;
  onClose: () => void;
  track: AddTrackInput;
  trackLabel?: string;
}

type Status =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "success"; playlistName: string; playlistUrl?: string }
  | { kind: "error"; message: string };

export default function AddToPlaylistSheet({
  open,
  onClose,
  track,
  trackLabel,
}: AddToPlaylistSheetProps) {
  const { spotifyConnected } = useSpotifySession();
  const {
    collections,
    addTrackToCollection,
    updateTrackDNA,
    recomputeCollectionDNA,
  } = useMusicStore();

  const { playlists, isLoading, addToPlaylist, createPlaylistWithTracks } =
    useSpotifyPlaylists(open && spotifyConnected);

  const handleSelectLocalCollection = async (collectionId: string, collectionName: string) => {
    setStatus({ kind: "saving" });
    const musicTrack = buildMusicTrack(track);
    addTrackToCollection(collectionId, musicTrack);
    
    setStatus({ kind: "success", playlistName: collectionName });

    // Background DNA Analysis
    try {
      const res = await fetch("/api/music/analyze-dna", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: musicTrack.title,
          artist: musicTrack.artist,
          spotifyId: musicTrack.spotifyId,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.dna) {
          updateTrackDNA(musicTrack.id, data.dna);
          recomputeCollectionDNA(collectionId);
        }
      }
    } catch (e) {
      console.error("Background DNA analysis error after local add:", e);
    }
  };
  const [creatingNew, setCreatingNew] = useState(false);
  const [newName, setNewName] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });

  const handleSelectExisting = async (playlistId: string, playlistName: string) => {
    setStatus({ kind: "saving" });
    const result = await addToPlaylist(playlistId, [track]);
    if (result.ok) {
      setStatus({ kind: "success", playlistName });
    } else {
      setStatus({ kind: "error", message: result.error || "Ekleme başarısız." });
    }
  };

  const handleCreateNew = async () => {
    const title = newName.trim();
    if (!title) return;
    setStatus({ kind: "saving" });
    const result = await createPlaylistWithTracks(title, [track], "Sondera tarafından oluşturuldu");
    if (result.ok) {
      setStatus({
        kind: "success",
        playlistName: title,
        playlistUrl: result.playlistUrl,
      });
      setCreatingNew(false);
      setNewName("");
    } else {
      setStatus({ kind: "error", message: result.error || "Playlist oluşturulamadı." });
    }
  };

  const reset = () => {
    setStatus({ kind: "idle" });
    setCreatingNew(false);
    setNewName("");
  };

  const close = () => {
    reset();
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
            className="fixed inset-0 bg-black/40 z-40 backdrop-blur-[1px]"
          />
          {/* Sheet */}
          <m.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 400, damping: 40 }}
            className="fixed bottom-0 left-0 right-0 z-50 bg-surface rounded-t-3xl shadow-2xl max-h-[78vh] flex flex-col border-t border-border"
          >
            {/* Handle */}
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-border" />
            </div>

            {/* Header */}
            <div className="px-5 pt-3 pb-4 flex items-start justify-between gap-3 border-b border-border-subtle">
              <div className="min-w-0 flex-1">
                <p className="font-sans text-[10px] tracking-[0.18em] uppercase text-text-secondary mb-1">
                  Koleksiyona Ekle
                </p>
                {trackLabel && (
                  <p className="font-sans text-[13px] text-text-primary truncate">{trackLabel}</p>
                )}
              </div>
              <button
                onClick={close}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-surface-raised transition-colors flex-shrink-0"
                aria-label="Kapat"
              >
                <span className="material-symbols-outlined text-[18px] text-text-secondary">close</span>
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-3">
              {status.kind === "success" && (
                <div className="py-8 flex flex-col items-center text-center gap-3">
                  <div className="w-14 h-14 rounded-full bg-[#1DB954]/15 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[#1DB954] text-[28px] icon-filled">
                      check_circle
                    </span>
                  </div>
                  <p className="font-sans text-[14px] text-text-primary">
                    <span className="font-medium">{status.playlistName}</span>'e eklendi
                  </p>
                  <div className="flex gap-2 mt-1">
                    {status.playlistUrl && (
                      <a
                        href={status.playlistUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-4 py-2 rounded-xl bg-[#1DB954] text-white font-sans text-[11px] tracking-widest uppercase font-medium hover:bg-[#1ed760] transition-colors"
                      >
                        Spotify'da Aç
                      </a>
                    )}
                    <button
                      onClick={close}
                      className="px-4 py-2 rounded-xl bg-surface-raised text-text-primary font-sans text-[11px] tracking-widest uppercase font-medium hover:bg-border transition-colors"
                    >
                      Tamam
                    </button>
                  </div>
                </div>
              )}

              {status.kind === "error" && (
                <div className="py-8 flex flex-col items-center text-center gap-3">
                  <div className="w-14 h-14 rounded-full bg-rose-500/10 flex items-center justify-center">
                    <span className="material-symbols-outlined text-rose-500 text-[26px]">
                      error_outline
                    </span>
                  </div>
                  <p className="font-sans text-[13px] text-text-secondary max-w-[260px]">
                    {status.message === "playlist_modify_forbidden"
                      ? "Spotify çalma listelerini düzenleme izniniz yok. Lütfen sol menüden Spotify bağlantısını kesip tekrar bağlayarak gerekli izinleri onaylayın."
                      : status.message}
                  </p>
                  <button
                    onClick={reset}
                    className="px-4 py-2 rounded-xl bg-text-primary text-white font-sans text-[11px] tracking-widest uppercase hover:opacity-90 transition-opacity"
                  >
                    Tekrar Dene
                  </button>
                </div>
              )}

              {(status.kind === "idle" || status.kind === "saving") && (
                <div className="flex flex-col gap-2">
                  {/* --- SPOTIFY BÖLÜMÜ --- */}
                  {spotifyConnected && (
                    <div className="flex flex-col gap-2 border-b border-border-subtle pb-4 mb-2">
                      <p className="font-sans text-[9px] tracking-[0.18em] uppercase text-text-secondary mb-1 px-1">
                        Spotify Playlist'lerin
                      </p>
                      
                      {creatingNew ? (
                        <div className="flex flex-col gap-2 p-3 rounded-2xl border border-text-primary/15 bg-bg">
                          <input
                            autoFocus
                            type="text"
                            value={newName}
                            onChange={(e) => setNewName(e.target.value)}
                            placeholder="Yeni playlist adı"
                            className="w-full px-3 py-2.5 rounded-xl bg-surface-raised border border-border font-sans text-[13px] text-text-primary focus:outline-none focus:border-text-primary/40"
                            onKeyDown={(e) => {
                              if (e.key === "Enter") handleCreateNew();
                              if (e.key === "Escape") setCreatingNew(false);
                            }}
                          />
                          <div className="flex gap-2">
                            <button
                              onClick={handleCreateNew}
                              disabled={!newName.trim() || status.kind === "saving"}
                              className="flex-1 px-3 py-2 rounded-xl bg-text-primary text-white font-sans text-[11px] tracking-widest uppercase font-medium disabled:opacity-40 hover:opacity-90 transition-opacity"
                            >
                              {status.kind === "saving" ? "Oluşturuluyor…" : "Oluştur ve Ekle"}
                            </button>
                            <button
                              onClick={() => setCreatingNew(false)}
                              className="px-3 py-2 rounded-xl bg-surface-raised text-text-secondary font-sans text-[11px] tracking-widest uppercase hover:bg-border transition-colors"
                            >
                              İptal
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => setCreatingNew(true)}
                          className="flex items-center gap-3 px-3 py-3 rounded-2xl border border-dashed border-text-primary/25 hover:border-text-primary/50 hover:bg-bg transition-all text-left mb-2"
                        >
                          <div className="w-11 h-11 rounded-xl bg-[#1DB954]/10 flex items-center justify-center flex-shrink-0">
                            <span className="material-symbols-outlined text-[#1DB954] text-[20px]">
                              add
                            </span>
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="font-sans text-[13px] text-text-primary font-medium">
                              Yeni Playlist Oluştur
                            </p>
                            <p className="font-sans text-[10px] text-text-secondary">
                              Bu parçayla yeni bir playlist başlat
                            </p>
                          </div>
                        </button>
                      )}

                      {isLoading && playlists.length === 0 ? (
                        <div className="py-6 flex flex-col items-center gap-2 text-center">
                          <m.span
                            className="material-symbols-outlined text-text-secondary text-[20px]"
                            animate={{ rotate: 360 }}
                            transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                          >
                            progress_activity
                          </m.span>
                          <p className="font-sans text-[11px] text-text-secondary">
                            Spotify playlist'lerin yükleniyor…
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-2 max-h-[220px] overflow-y-auto no-scrollbar">
                          {playlists.map((p) => (
                            <button
                              key={p.id}
                              onClick={() => handleSelectExisting(p.id, p.name)}
                              disabled={status.kind === "saving"}
                              className="flex items-center gap-3 px-3 py-2 rounded-2xl hover:bg-bg transition-colors text-left disabled:opacity-50"
                            >
                              {p.imageUrl ? (
                                <img
                                  src={p.imageUrl}
                                  alt=""
                                  className="w-10 h-10 rounded-xl object-cover flex-shrink-0"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-xl bg-surface-raised flex items-center justify-center flex-shrink-0">
                                  <span className="material-symbols-outlined text-text-secondary text-[16px]">
                                    library_music
                                  </span>
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="font-sans text-[13px] text-text-primary truncate font-medium">{p.name}</p>
                                <p className="font-sans text-[10px] text-text-secondary">
                                  {p.trackCount} parça
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* --- SONDERA KOLEKSİYONLARI BÖLÜMÜ --- */}
                  <div className="flex flex-col gap-2">
                    <p className="font-sans text-[9px] tracking-[0.18em] uppercase text-text-secondary mb-1 px-1">
                      Sondera Koleksiyonların
                    </p>
                    
                    {collections.length === 0 ? (
                      <p className="font-sans text-[11px] text-text-secondary/60 italic px-3 py-2">
                        Koleksiyon bulunamadı. "DNA" sekmesinden oluşturabilirsiniz.
                      </p>
                    ) : (
                      <div className="flex flex-col gap-2 max-h-[220px] overflow-y-auto no-scrollbar">
                        {collections.map((col) => (
                          <button
                            key={col.id}
                            onClick={() => handleSelectLocalCollection(col.id, col.name)}
                            disabled={status.kind === "saving"}
                            className="flex items-center gap-3 px-3 py-2 rounded-2xl hover:bg-bg transition-colors text-left w-full disabled:opacity-50"
                          >
                            <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex items-center justify-center flex-shrink-0">
                              <span className="material-symbols-outlined text-violet-500 text-[18px]">
                                library_music
                              </span>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="font-sans text-[13px] text-text-primary truncate font-medium">{col.name}</p>
                              <p className="font-sans text-[10px] text-text-secondary">
                                {col.trackIds.length} parça
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </m.div>
        </>
      )}
    </AnimatePresence>
  );
}
