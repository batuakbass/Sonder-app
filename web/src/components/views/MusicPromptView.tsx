"use client";

import { useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";
import MusicTrackCard from "@/components/MusicTrackCard";
import { useSpotifySession } from "@/hooks/useSpotifySession";

interface PlaylistResult {
  playlistTitle: string;
  playlistDescription: string;
  prompt: string;
  tracks: MusicTrack[];
}

const EXAMPLE_PROMPTS = [
  "Tokyo'da yağmurlu bir gece, siberpunk, vokalsiz",
  "90'lar analog sıcaklığı, melankolik indie, akustik gitar",
  "Sabah koşusu için enerjik ama agresif olmayan",
  "Okurken konsantrasyonu bozmayan, minimal elektronik",
  "Hüzünlü ama umut dolu, modern klasik müzik",
];

export default function MusicPromptView() {
  const { addToCollection } = useMusicStore();
  const { spotifyConnected } = useSpotifySession();

  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<PlaylistResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savingSpotify, setSavingSpotify] = useState(false);
  const [spotifySaved, setSpotifySaved] = useState<{ url: string; count: number } | null>(null);

  const handleGenerate = async () => {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setSpotifySaved(null);

    try {
      const res = await fetch("/api/music/prompt-to-playlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Öneri alınamadı.");
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bir hata oluştu.");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveToSpotify = async () => {
    if (!result || savingSpotify) return;
    setSavingSpotify(true);

    try {
      const res = await fetch("/api/spotify/create-playlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: result.playlistTitle,
          description: result.playlistDescription,
          tracks: result.tracks.map((t) => ({ artist: t.artist, title: t.title })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Playlist oluşturulamadı.");
      setSpotifySaved({ url: data.playlistUrl, count: data.tracksAdded });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Spotify hatası.");
    } finally {
      setSavingSpotify(false);
    }
  };

  const handleSaveAll = () => {
    if (!result) return;
    result.tracks.forEach((track) => addToCollection(track));
  };

  return (
    <div className="flex flex-col bg-bg min-h-full pb-32">
      {/* Header */}
      <div className="px-5 pt-7 pb-5">
        <h2 className="font-sans text-[28px] text-text-primary tracking-tight leading-none">
          Hayal Et
        </h2>
        <p className="font-sans text-[11px] text-text-secondary mt-1.5 leading-relaxed">
          Bir an, bir his, bir atmosfer — söyle, playlist olsun.
        </p>
      </div>

      {/* Prompt Input */}
      <div className="px-5">
        <div className="bg-surface-raised border border-border rounded-2xl overflow-hidden focus-within:border-text-primary/30 transition-colors">
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleGenerate();
            }}
            placeholder="Örn: Yağmurlu bir akşam için hüzünlü ama sakinleştirici müzikler…"
            rows={3}
            className="w-full bg-transparent px-5 pt-4 pb-3 font-sans text-[13px] text-text-primary placeholder:text-text-secondary/40 resize-none focus:outline-none leading-relaxed"
          />
          <div className="flex items-center justify-between px-4 pb-3">
            <span className="font-sans text-[10px] text-text-secondary/50">
              {prompt.length > 0 ? `${prompt.length} karakter` : "⌘↵ ile oluştur"}
            </span>
            <button
              onClick={handleGenerate}
              disabled={loading || prompt.trim().length < 5}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-text-primary text-white font-sans text-[11px] tracking-[0.12em] uppercase font-semibold disabled:opacity-40 hover:scale-[1.02] active:scale-[0.98] transition-all shadow-[0_4px_20px_rgba(17,24,39,0.15)]"
            >
              {loading ? (
                <m.span
                  className="material-symbols-outlined text-[16px]"
                  animate={{ rotate: 360 }}
                  transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                >
                  refresh
                </m.span>
              ) : (
                <span className="material-symbols-outlined text-[16px] icon-filled">
                  auto_awesome
                </span>
              )}
              {loading ? "Oluşturuluyor…" : "Oluştur"}
            </button>
          </div>
        </div>
      </div>

      {/* Örnek Promptlar — horizontal scroll chips */}
      {!result && !loading && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          className="mt-5"
        >
          <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary mb-3 px-5">
            İlham Al
          </p>
          <div className="flex gap-2 overflow-x-auto no-scrollbar px-5 pb-1">
            {EXAMPLE_PROMPTS.map((ex, i) => (
              <m.button
                key={i}
                onClick={() => setPrompt(ex)}
                whileTap={{ scale: 0.96 }}
                className="flex-shrink-0 px-3.5 py-2.5 rounded-full bg-surface-raised border border-border hover:border-text-primary/25 hover:bg-[#1A2030] transition-all"
              >
                <span className="font-sans text-[11px] text-text-secondary hover:text-text-primary transition-colors whitespace-nowrap">
                  {ex}
                </span>
              </m.button>
            ))}
          </div>
        </m.div>
      )}

      {/* Loading Skeleton */}
      <AnimatePresence>
        {loading && (
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="px-5 mt-5 flex flex-col gap-4"
          >
            {/* Playlist başlık skeleton */}
            <div className="flex flex-col gap-2">
              <div className="h-6 w-48 bg-surface-raised rounded-lg animate-pulse" />
              <div className="h-4 w-64 bg-surface-raised rounded-lg animate-pulse" />
            </div>
            {/* Buton skeleton */}
            <div className="flex gap-2">
              <div className="flex-1 h-10 bg-surface-raised rounded-xl animate-pulse" />
            </div>
            {/* Kart grid skeleton */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              {[1,2,3,4,5,6].map((i) => (
                <div key={i} className="rounded-2xl overflow-hidden bg-surface-raised border border-border"
                  style={{ animationDelay: `${i * 0.08}s` }}>
                  <div className="aspect-square bg-surface-raised animate-pulse" />
                  <div className="p-3 flex flex-col gap-2">
                    <div className="h-3 bg-surface-raised rounded animate-pulse w-4/5" />
                    <div className="h-2.5 bg-surface-raised rounded animate-pulse w-3/5" />
                  </div>
                  <div className="h-10 bg-surface-raised/50 animate-pulse" />
                </div>
              ))}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      {/* Hata */}
      <AnimatePresence>
        {error && !loading && (
          <m.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mx-5 mt-4 px-4 py-3 bg-surface-raised border border-rose-500/20 rounded-xl flex items-center gap-3"
          >
            <span className="material-symbols-outlined text-rose-500/60 text-[18px]">error_outline</span>
            <p className="font-sans text-[12px] text-text-secondary">{error}</p>
          </m.div>
        )}
      </AnimatePresence>

      {/* Sonuçlar */}
      <AnimatePresence>
        {result && !loading && (
          <m.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="px-5 mt-5 flex flex-col gap-4"
          >
            {/* Playlist Başlığı + Aksiyonlar */}
            <div className="flex flex-col gap-1">
              <h3 className="font-sans text-[22px] text-text-primary tracking-tight">
                {result.playlistTitle}
              </h3>
              <p className="font-sans text-[11px] text-text-secondary leading-relaxed">
                {result.playlistDescription}
              </p>
            </div>

            {/* Aksiyon Butonları */}
            <div className="flex gap-2">
              <button
                onClick={handleSaveAll}
                className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-surface-raised border border-border text-text-secondary hover:text-text-primary hover:border-[#D1D5DB] transition-colors font-sans text-[10px] tracking-[0.12em] uppercase"
              >
                <span className="material-symbols-outlined text-[16px]">library_add</span>
                Tümünü Kaydet
              </button>

              {spotifyConnected && !spotifySaved && (
                <button
                  onClick={handleSaveToSpotify}
                  disabled={savingSpotify}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#1DB954]/10 border border-[#1DB954]/25 text-[#1DB954] hover:bg-[#1DB954]/20 transition-colors font-sans text-[10px] tracking-[0.12em] uppercase disabled:opacity-50"
                >
                  {savingSpotify ? (
                    <m.span
                      className="material-symbols-outlined text-[16px]"
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                    >
                      refresh
                    </m.span>
                  ) : (
                    <span className="material-symbols-outlined text-[16px]">queue_music</span>
                  )}
                  {savingSpotify ? "Kaydediliyor…" : "Spotify'a Kaydet"}
                </button>
              )}

              {spotifySaved && (
                <a
                  href={spotifySaved.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#1DB954]/15 border border-[#1DB954]/30 text-[#1DB954] font-sans text-[10px] tracking-[0.12em] uppercase"
                >
                  <span className="material-symbols-outlined text-[16px]">open_in_new</span>
                  Spotify&apos;da Aç ({spotifySaved.count})
                </a>
              )}
            </div>

            {/* Track Listesi */}
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
              <AnimatePresence>
                {result.tracks.map((track, i) => (
                  <m.div
                    key={track.id}
                    initial={{ opacity: 0, y: 16 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05, type: "spring", stiffness: 260, damping: 24 }}
                  >
                    <MusicTrackCard track={track} context="discovery" />
                  </m.div>
                ))}
              </AnimatePresence>
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
