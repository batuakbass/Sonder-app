"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  useSpotifyPlaylists,
  type AddTrackInput,
} from "@/hooks/useSpotifyPlaylists";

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
  const { playlists, isLoading, addToPlaylist, createPlaylistWithTracks } =
    useSpotifyPlaylists(open);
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
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={close}
            className="fixed inset-0 bg-black/40 z-40 backdrop-blur-[1px]"
          />
          {/* Sheet */}
          <motion.div
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 400, damping: 40 }}
            className="fixed bottom-0 left-0 right-0 z-50 bg-white rounded-t-3xl shadow-2xl max-h-[78vh] flex flex-col"
          >
            {/* Handle */}
            <div className="flex justify-center pt-3 pb-1">
              <div className="w-10 h-1 rounded-full bg-[#E5E7EB]" />
            </div>

            {/* Header */}
            <div className="px-5 pt-3 pb-4 flex items-start justify-between gap-3 border-b border-[#F1F5F9]">
              <div className="min-w-0 flex-1">
                <p className="font-sans text-[10px] tracking-[0.18em] uppercase text-[#6B7280] mb-1">
                  Playlist'e Ekle
                </p>
                {trackLabel && (
                  <p className="font-sans text-[13px] text-[#111827] truncate">{trackLabel}</p>
                )}
              </div>
              <button
                onClick={close}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[#F1F5F9] transition-colors flex-shrink-0"
                aria-label="Kapat"
              >
                <span className="material-symbols-outlined text-[18px] text-[#6B7280]">close</span>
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
                  <p className="font-sans text-[14px] text-[#111827]">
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
                      className="px-4 py-2 rounded-xl bg-[#F1F5F9] text-[#111827] font-sans text-[11px] tracking-widest uppercase font-medium hover:bg-[#E5E7EB] transition-colors"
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
                  <p className="font-sans text-[13px] text-[#6B7280] max-w-[260px]">
                    {status.message}
                  </p>
                  <button
                    onClick={reset}
                    className="px-4 py-2 rounded-xl bg-[#111827] text-white font-sans text-[11px] tracking-widest uppercase hover:opacity-90 transition-opacity"
                  >
                    Tekrar Dene
                  </button>
                </div>
              )}

              {(status.kind === "idle" || status.kind === "saving") && (
                <div className="flex flex-col gap-2">
                  {/* Yeni playlist seçeneği */}
                  {creatingNew ? (
                    <div className="flex flex-col gap-2 p-3 rounded-2xl border border-[#111827]/15 bg-[#F8F9FA]">
                      <input
                        autoFocus
                        type="text"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Yeni playlist adı"
                        className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#E5E7EB] font-sans text-[13px] text-[#111827] focus:outline-none focus:border-[#111827]/40"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleCreateNew();
                          if (e.key === "Escape") setCreatingNew(false);
                        }}
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={handleCreateNew}
                          disabled={!newName.trim() || status.kind === "saving"}
                          className="flex-1 px-3 py-2 rounded-xl bg-[#111827] text-white font-sans text-[11px] tracking-widest uppercase font-medium disabled:opacity-40 hover:opacity-90 transition-opacity"
                        >
                          {status.kind === "saving" ? "Oluşturuluyor…" : "Oluştur ve Ekle"}
                        </button>
                        <button
                          onClick={() => setCreatingNew(false)}
                          className="px-3 py-2 rounded-xl bg-[#F1F5F9] text-[#6B7280] font-sans text-[11px] tracking-widest uppercase hover:bg-[#E5E7EB] transition-colors"
                        >
                          İptal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      onClick={() => setCreatingNew(true)}
                      className="flex items-center gap-3 px-3 py-3 rounded-2xl border border-dashed border-[#111827]/25 hover:border-[#111827]/50 hover:bg-[#F8F9FA] transition-all text-left"
                    >
                      <div className="w-11 h-11 rounded-xl bg-[#1DB954]/10 flex items-center justify-center flex-shrink-0">
                        <span className="material-symbols-outlined text-[#1DB954] text-[20px]">
                          add
                        </span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-sans text-[13px] text-[#111827] font-medium">
                          Yeni Playlist Oluştur
                        </p>
                        <p className="font-sans text-[10px] text-[#6B7280]">
                          Bu parçayla yeni bir playlist başlat
                        </p>
                      </div>
                    </button>
                  )}

                  {/* Mevcut playlist'ler */}
                  {isLoading && playlists.length === 0 ? (
                    <div className="py-8 flex flex-col items-center gap-2 text-center">
                      <motion.span
                        className="material-symbols-outlined text-[#6B7280] text-[20px]"
                        animate={{ rotate: 360 }}
                        transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                      >
                        progress_activity
                      </motion.span>
                      <p className="font-sans text-[11px] text-[#6B7280]">
                        Playlist'lerin yükleniyor…
                      </p>
                    </div>
                  ) : (
                    <>
                      {playlists.length > 0 && (
                        <p className="font-sans text-[9px] tracking-[0.18em] uppercase text-[#6B7280] mt-3 mb-1 px-1">
                          Senin Playlist'lerin
                        </p>
                      )}
                      {playlists.map((p) => (
                        <button
                          key={p.id}
                          onClick={() => handleSelectExisting(p.id, p.name)}
                          disabled={status.kind === "saving"}
                          className="flex items-center gap-3 px-3 py-2.5 rounded-2xl hover:bg-[#F8F9FA] transition-colors text-left disabled:opacity-50"
                        >
                          {p.imageUrl ? (
                            <img
                              src={p.imageUrl}
                              alt=""
                              className="w-11 h-11 rounded-xl object-cover flex-shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-xl bg-[#F1F5F9] flex items-center justify-center flex-shrink-0">
                              <span className="material-symbols-outlined text-[#6B7280] text-[18px]">
                                library_music
                              </span>
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="font-sans text-[13px] text-[#111827] truncate">{p.name}</p>
                            <p className="font-sans text-[10px] text-[#6B7280]">
                              {p.trackCount} parça
                            </p>
                          </div>
                          {status.kind === "saving" && (
                            <motion.span
                              className="material-symbols-outlined text-[#6B7280] text-[16px]"
                              animate={{ rotate: 360 }}
                              transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                            >
                              progress_activity
                            </motion.span>
                          )}
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
