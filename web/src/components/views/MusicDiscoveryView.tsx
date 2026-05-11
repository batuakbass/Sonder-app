"use client";

import { useState, useEffect } from "react";
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import { useSpotifySession } from "@/hooks/useSpotifySession";
import { motion, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicMood, MusicTrack } from "@/store/useMusicStore";
import MusicTrackCard from "@/components/MusicTrackCard";
import MasonryGallery from "@/components/MasonryGallery";

// ─── Tipler ───────────────────────────────────────────────────────────────────

const MOOD_CONFIG: Record<MusicMood, { label: string; icon: string; color: string }> = {
  sakin: { label: "Sakin", icon: "self_improvement", color: "text-blue-400/70" },
  enerjik: { label: "Enerjik", icon: "bolt", color: "text-yellow-400/70" },
  huzunlu: { label: "Hüzünlü", icon: "water_drop", color: "text-indigo-400/70" },
  odak: { label: "Odak", icon: "target", color: "text-[#111827]" },
  mutlu: { label: "Mutlu", icon: "sunny", color: "text-orange-400/70" },
};

type DiscoveryTab = "discover" | "collection" | "playlists" | "playing";

const TABS: { id: DiscoveryTab; label: string; icon: string; spotifyOnly?: boolean }[] = [
  { id: "discover", label: "Keşfet", icon: "auto_awesome" },
  { id: "collection", label: "Koleksiyon", icon: "library_music" },
  { id: "playlists", label: "Playlistler", icon: "queue_music", spotifyOnly: true },
  { id: "playing", label: "Çalıyor", icon: "play_circle", spotifyOnly: true },
];

type SpotifyPlaylist = {
  id: string;
  name: string;
  imageUrl: string | null;
  trackCount: number;
  owner: string;
};

type PlaylistAnalysis = {
  playlistId: string;
  trackCount: number;
  analysis: {
    topGenres: { genre: string; count: number }[] | string[];
    topArtists: { name: string; trackCount: number }[];
    genreDistribution: Record<string, number>;
    diversityScore: number;
    summary?: string;
    uniqueGenreCount?: number;
  };
};

type SpotifyDevice = {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
  volumePercent: number;
};

// ─── Ana Bileşen ───────────────────────────────────────────────────────────────

export default function MusicDiscoveryView() {
  const {
    tasteProfile,
    musicCollection,
    currentRecommendations,
    isLoadingRecommendations,
    recommendationError,
    activeMood,
    setActiveMood,
    setRecommendations,
    setLoadingRecommendations,
    setRecommendationError,
    listenHistory,
    invalidateRecommendations,
    resetProfile,
    currentVibe,
    setCurrentVibe,
  } = useMusicStore();

  const { spotifyConnected, spotifyUser, checking, connect, disconnect } = useSpotifySession();

  // Genel state
  const [activeTab, setActiveTab] = useState<DiscoveryTab>("discover");
  const [collectionSearch, setCollectionSearch] = useState("");
  const [vibeLoading, setVibeLoading] = useState(false);
  const [nowPlaying, setNowPlaying] = useState<{
    title: string;
    artist: string;
    albumArtUrl?: string;
    isPlaying?: boolean;
    progressMs?: number;
    durationMs?: number;
  } | null>(null);
  const [recentTracks, setRecentTracks] = useState<{
    id: string;
    albumArtUrl?: string;
    title: string;
    artist: string;
    spotifyUrl?: string;
  }[]>([]);

  // Playlists sekmesi state
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [selectedPlaylist, setSelectedPlaylist] = useState<SpotifyPlaylist | null>(null);
  const [analysis, setAnalysis] = useState<PlaylistAnalysis | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<MusicTrack[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [addingTrack, setAddingTrack] = useState<string | null>(null);
  const [addedTracks, setAddedTracks] = useState<Set<string>>(new Set());

  // Çalıyor sekmesi state
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
  const [playbackLoading, setPlaybackLoading] = useState(false);

  // ── Spotify veri çekme ─────────────────────────────────────────────────────

  useEffect(() => {
    if (!spotifyConnected) return;

    fetch("/api/spotify/currently-playing")
      .then((r) => r.json())
      .then((d) => {
        if (d.track) {
          setNowPlaying({
            ...d.track,
            isPlaying: d.playing,
            progressMs: d.progressMs,
            durationMs: d.durationMs,
          });
        }
      })
      .catch(() => {});

    fetch("/api/spotify/recently-played")
      .then((r) => r.json())
      .then((d) => { if (d.tracks?.length) setRecentTracks(d.tracks); })
      .catch(() => {});
  }, [spotifyConnected]);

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

  // Playlistler sekmesine geçince playlist'leri yükle
  useEffect(() => {
    if (activeTab !== "playlists" || !spotifyConnected || playlists.length > 0) return;
    setPlaylistsLoading(true);
    fetch("/api/spotify/playlists")
      .then((r) => r.json())
      .then((d) => { if (d.playlists) setPlaylists(d.playlists); })
      .catch(() => {})
      .finally(() => setPlaylistsLoading(false));
  }, [activeTab, spotifyConnected, playlists.length]);

  // Çalıyor sekmesine geçince cihazları yükle
  useEffect(() => {
    if (activeTab !== "playing" || !spotifyConnected) return;
    setDevicesLoading(true);
    fetch("/api/spotify/devices")
      .then((r) => r.json())
      .then((d) => {
        if (d.devices) {
          setDevices(d.devices);
          const active = d.devices.find((dev: SpotifyDevice) => dev.isActive);
          if (active) setSelectedDevice(active.id);
        }
      })
      .catch(() => {})
      .finally(() => setDevicesLoading(false));
  }, [activeTab, spotifyConnected]);

  // ── Öneri mantığı ─────────────────────────────────────────────────────────

  const today = new Date().toISOString().split("T")[0];
  const cacheKey = `${today}-${activeMood || "genel"}`;
  const cacheValid =
    currentRecommendations &&
    currentRecommendations.cacheKey === cacheKey &&
    !currentRecommendations.isExpired;

  const fetchRecommendations = async () => {
    if (isLoadingRecommendations) return;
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
            favoriteGenres: tasteProfile.favoriteGenres,
            dislikedGenres: tasteProfile.dislikedGenres,
            favoriteArtists: tasteProfile.favoriteArtists.map((a) => ({ name: a.name })),
            favoriteMoods: tasteProfile.favoriteMoods,
          },
          listenHistory: listenHistory.slice(0, 20),
          mood: activeMood || undefined,
          excludeTrackIds: excludeIds,
          // Spotify vibe verisi — varsa öneri buna göre şekillensin
          currentVibe: currentVibe
            ? {
                summary: currentVibe.summary,
                mood: currentVibe.mood,
                topTracks: currentVibe.topTracks.slice(0, 10).map((t) => ({
                  title: t.title,
                  artist: t.artist,
                })),
              }
            : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Öneri alınamadı.");
      setRecommendations(data.recommendation);
    } catch (err) {
      setRecommendationError(err instanceof Error ? err.message : "Bağlantı hatası.");
    }
  };

  const handleMoodSelect = (mood: MusicMood) => {
    setActiveMood(activeMood === mood ? null : mood);
    invalidateRecommendations();
  };

  // ── Playlist analiz mantığı ───────────────────────────────────────────────

  const handlePlaylistSelect = async (playlist: SpotifyPlaylist) => {
    setSelectedPlaylist(playlist);
    setAnalysis(null);
    setSuggestions([]);
    setAddedTracks(new Set());
    setAnalysisLoading(true);

    try {
      const res = await fetch("/api/spotify/playlist-analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playlistId: playlist.id }),
      });
      const data = await res.json();
      if (res.ok) setAnalysis(data);
    } catch {
      // analiz başarısız
    } finally {
      setAnalysisLoading(false);
    }
  };

  const handleSuggest = async () => {
    if (!analysis) return;
    setSuggestionsLoading(true);

    try {
      const res = await fetch("/api/spotify/playlist-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topGenres: analysis.analysis.topGenres,
          topArtists: analysis.analysis.topArtists.map((a) => a.name),
          excludeArtists: analysis.analysis.topArtists.map((a) => a.name),
        }),
      });
      const data = await res.json();
      if (res.ok && data.tracks) setSuggestions(data.tracks);
    } catch {
      // öneri başarısız
    } finally {
      setSuggestionsLoading(false);
    }
  };

  const handleAddToPlaylist = async (track: MusicTrack) => {
    if (!selectedPlaylist || addedTracks.has(track.id)) return;
    setAddingTrack(track.id);

    try {
      const res = await fetch("/api/spotify/add-tracks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          playlistId: selectedPlaylist.id,
          tracks: [{ title: track.title, artist: track.artist }],
        }),
      });
      if (res.ok) {
        setAddedTracks((prev) => new Set(prev).add(track.id));
      }
    } catch {
      // ekleme başarısız
    } finally {
      setAddingTrack(null);
    }
  };

  // ── Playback kontrolü ────────────────────────────────────────────────────

  const handlePlayback = async (action: "play" | "pause" | "next" | "previous") => {
    if (playbackLoading) return;
    setPlaybackLoading(true);

    try {
      const res = await fetch("/api/spotify/playback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, deviceId: selectedDevice || undefined }),
      });

      if (res.ok) {
        if (action === "play") setNowPlaying((prev) => prev ? { ...prev, isPlaying: true } : prev);
        if (action === "pause") setNowPlaying((prev) => prev ? { ...prev, isPlaying: false } : prev);

        // next/previous için biraz bekleyip currently-playing yenile
        if (action === "next" || action === "previous") {
          setTimeout(() => {
            fetch("/api/spotify/currently-playing")
              .then((r) => r.json())
              .then((d) => {
                if (d.track) setNowPlaying({ ...d.track, isPlaying: d.playing });
              })
              .catch(() => {});
          }, 800);
        }
      }
    } catch {
      // playback hatası
    } finally {
      setPlaybackLoading(false);
    }
  };

  // ── Yardımcı ─────────────────────────────────────────────────────────────

  const filteredCollection = musicCollection.filter((t) => {
    if (!collectionSearch) return true;
    const q = collectionSearch.toLowerCase();
    return t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q);
  });

  const lovedCount = listenHistory.filter((e) => e.reaction === "loved").length;
  const skippedCount = listenHistory.filter((e) => e.reaction === "skipped").length;

  const deviceIcon = (type: string) => {
    if (type === "Computer") return "laptop";
    if (type === "Smartphone") return "smartphone";
    if (type === "Speaker") return "speaker";
    return "devices";
  };

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col bg-[#F8F9FA] min-h-full pb-32">

      {/* ─── Üst Header ─── */}
      <div className="sticky top-0 bg-[#F8F9FA]/95 backdrop-blur-xl z-20 border-b border-[#E5E7EB]">
        <div className="flex justify-between items-end px-5 pt-7 pb-4">
          <div>
            <h2 className="font-sans text-[32px] text-[#111827] tracking-tight leading-none">
              Müzik
            </h2>
            <p className="font-sans text-[10px] tracking-[0.2em] uppercase text-[#6B7280] mt-1">
              {tasteProfile.favoriteGenres.slice(0, 3).join(" · ")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!checking && spotifyConnected && spotifyUser && (
              <div className="flex items-center gap-2">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#F1F5F9] border border-[#E5E7EB]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#1DB954] flex-shrink-0" />
                  <span className="font-sans text-[10px] text-[#6B7280] max-w-[80px] truncate">
                    {spotifyUser.name}
                  </span>
                </div>
                <button
                  onClick={disconnect}
                  className="w-8 h-8 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-rose-400/70 transition-colors"
                  title="Bağlantıyı kes"
                >
                  <span className="material-symbols-outlined text-[15px]">link_off</span>
                </button>
              </div>
            )}
            <button
              onClick={resetProfile}
              className="w-9 h-9 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">tune</span>
            </button>
          </div>
        </div>

        {/* Sekme Seçici */}
        <div className="flex px-5 pb-0 gap-1 overflow-x-auto no-scrollbar">
          {TABS.map((tab) => {
            const isDisabled = tab.spotifyOnly && !spotifyConnected;
            return (
              <button
                key={tab.id}
                onClick={() => !isDisabled && setActiveTab(tab.id)}
                disabled={isDisabled}
                className={`
                  flex-shrink-0 flex items-center gap-1.5 px-3.5 py-2.5 rounded-t-xl font-sans text-[10px] tracking-[0.12em] uppercase font-medium transition-all duration-200
                  ${activeTab === tab.id
                    ? "text-[#111827] bg-[#F1F5F9] border-t border-x border-[#E5E7EB]"
                    : isDisabled
                    ? "text-[#6B7280]/30 cursor-not-allowed"
                    : "text-[#6B7280] hover:text-[#111827]"
                  }
                `}
              >
                <span className="material-symbols-outlined text-[13px]">{tab.icon}</span>
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── Spotify Banner ─── */}
      <AnimatePresence>
        {!checking && !spotifyConnected && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="mx-5 mt-4 flex items-center gap-3 bg-gradient-to-r from-[#141824] to-[#F1F5F9] border border-[#111827]/15 rounded-2xl px-4 py-3.5 overflow-hidden relative"
          >
            <div className="absolute inset-0 bg-gradient-to-r from-secondary/[0.04] to-transparent pointer-events-none" />
            <div className="w-9 h-9 rounded-xl bg-[#111827]/10 flex items-center justify-center flex-shrink-0">
              <span className="material-symbols-outlined text-[#111827] text-[18px] icon-filled">music_note</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-sans text-[12px] text-[#111827] font-medium">Spotify'ı bağla</p>
              <p className="font-sans text-[10px] text-[#6B7280] truncate mt-0.5">
                Playlist analizi, çalma kontrolü ve kişisel öneri
              </p>
            </div>
            <button
              onClick={connect}
              className="flex-shrink-0 px-3.5 py-2 rounded-xl bg-[#111827]/12 border border-[#111827]/25 text-[#111827] font-sans text-[10px] tracking-[0.1em] uppercase font-semibold hover:bg-[#111827]/20 transition-colors"
            >
              Bağlan
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Current Vibe Kartı (discover sekmesinde) ─── */}
      <AnimatePresence>
        {activeTab === "discover" && spotifyConnected && (currentVibe || vibeLoading) && (
          <motion.div
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.3 }}
            className="mx-5 mt-3"
          >
            {vibeLoading ? (
              <div className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-5 py-4 flex items-center gap-3">
                <motion.div
                  className="w-8 h-8 rounded-lg bg-[#111827]/10 flex items-center justify-center"
                  animate={{ opacity: [0.5, 1, 0.5] }}
                  transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                >
                  <span className="material-symbols-outlined text-[#111827] text-[16px] icon-filled">graphic_eq</span>
                </motion.div>
                <p className="font-sans text-[11px] text-[#6B7280]">Spotify verisi analiz ediliyor…</p>
              </div>
            ) : currentVibe ? (
              <div className="bg-[#F1F5F9] border border-[#111827]/20 rounded-2xl px-4 py-4 flex flex-col gap-3 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-24 h-24 bg-[#111827]/[0.04] rounded-full -translate-y-8 translate-x-8 pointer-events-none" />
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[#111827] text-[14px] icon-filled">graphic_eq</span>
                    <span className="font-sans text-[9px] tracking-[0.18em] uppercase text-[#111827]/70">Güncel Vibin</span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-[#111827]/10 border border-[#111827]/20 font-sans text-[10px] text-[#111827]/80 tracking-wide">
                    {currentVibe.mood}
                  </span>
                </div>
                <p className="font-sans text-[12px] text-[#111827] leading-relaxed">{currentVibe.summary}</p>
                {nowPlaying && (
                  <div className="flex items-center gap-2 py-2 border-t border-[#111827]/10">
                    {nowPlaying.albumArtUrl && (
                      <img src={nowPlaying.albumArtUrl} alt="" className="w-7 h-7 rounded-md object-cover flex-shrink-0" />
                    )}
                    <p className="font-sans text-[10px] text-[#6B7280] truncate flex-1">
                      <span className="text-[#1DB954]">▶</span> {nowPlaying.title} — {nowPlaying.artist}
                    </p>
                  </div>
                )}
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
                  <span className="material-symbols-outlined text-[13px] icon-filled">auto_awesome</span>
                  Bu Vibe'a Göre Öner
                </button>
              </div>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ─── Sekme İçerikleri ─── */}
      <AnimatePresence mode="wait">

        {/* ── Keşfet ── */}
        {activeTab === "discover" && (
          <motion.div
            key="discover"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col gap-6 px-5 pt-5"
          >
            <section>
              <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] mb-3">Ruh Halin</p>
              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {(Object.entries(MOOD_CONFIG) as [MusicMood, typeof MOOD_CONFIG[MusicMood]][]).map(([mood, config]) => (
                  <motion.button
                    key={mood}
                    onClick={() => handleMoodSelect(mood)}
                    whileTap={{ scale: 0.94 }}
                    className={`flex-shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-full border transition-all duration-200 ${
                      activeMood === mood
                        ? "bg-[#F1F5F9] border-[#111827]/30 shadow-[0_0_14px_rgba(212,184,134,0.1)]"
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

            {lovedCount > 0 && (
              <div className="flex gap-2">
                <div className="flex-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3 flex flex-col gap-0.5">
                  <span className="font-sans text-[22px] text-[#111827] leading-none">{lovedCount}</span>
                  <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-[#6B7280]">Beğenildi</span>
                </div>
                <div className="flex-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3 flex flex-col gap-0.5">
                  <span className="font-sans text-[22px] text-[#111827] leading-none">{musicCollection.length}</span>
                  <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-[#6B7280]">Koleksiyon</span>
                </div>
                <div className="flex-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3 flex flex-col gap-0.5">
                  <span className="font-sans text-[22px] text-[#111827]/30 leading-none">{skippedCount}</span>
                  <span className="font-sans text-[9px] tracking-[0.14em] uppercase text-[#6B7280]">Atlandı</span>
                </div>
              </div>
            )}

            <section>
              <div className="flex items-center justify-between mb-4">
                <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280]">
                  {activeMood ? `${MOOD_CONFIG[activeMood].label} Modu Önerileri` : "Bugünün Önerileri"}
                </p>
                <button
                  onClick={fetchRecommendations}
                  disabled={isLoadingRecommendations}
                  className="flex items-center gap-1.5 text-[#6B7280] hover:text-[#111827] transition-colors disabled:opacity-50"
                >
                  <motion.span
                    className="material-symbols-outlined text-[18px]"
                    animate={isLoadingRecommendations ? { rotate: 360 } : {}}
                    transition={isLoadingRecommendations ? { repeat: Infinity, duration: 1, ease: "linear" } : {}}
                  >
                    {cacheValid ? "refresh" : "auto_awesome"}
                  </motion.span>
                  <span className="font-sans text-[10px] tracking-widest uppercase">
                    {cacheValid ? "Yenile" : "Öner"}
                  </span>
                </button>
              </div>

              {isLoadingRecommendations && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-5">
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
                      <p className="font-sans text-[16px] text-[#111827] mb-1">Zevkini analiz ediyorum…</p>
                      <motion.p
                        className="font-sans text-[11px] text-[#6B7280] leading-relaxed"
                        animate={{ opacity: [0.5, 1, 0.5] }}
                        transition={{ repeat: Infinity, duration: 2.5, ease: "easeInOut" }}
                      >
                        Profil, ruh hali ve geçmişine göre şarkılar seçiliyor
                      </motion.p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <motion.div key={i} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.1 }} className="rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E5E7EB]">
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

              {recommendationError && !isLoadingRecommendations && (
                <div className="py-6 px-4 bg-[#F1F5F9] border border-rose-500/20 rounded-2xl flex flex-col gap-3 items-center text-center">
                  <span className="material-symbols-outlined text-rose-500/50 text-[32px]">error_outline</span>
                  <p className="font-sans text-[13px] text-[#6B7280] leading-relaxed">{recommendationError}</p>
                  <button onClick={fetchRecommendations} className="px-4 py-2 rounded-xl bg-[#F1F5F9] text-[#111827] font-sans text-[11px] tracking-widest uppercase hover:bg-[#E5E7EB] transition-colors">
                    Tekrar Dene
                  </button>
                </div>
              )}

              {!currentRecommendations && !isLoadingRecommendations && !recommendationError && (
                <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="py-10 flex flex-col items-center gap-4 text-center">
                  <div className="w-16 h-16 rounded-full bg-[#F1F5F9] border border-[#E5E7EB] flex items-center justify-center">
                    <span className="material-symbols-outlined text-[#6B7280] text-[28px]">auto_awesome</span>
                  </div>
                  <div>
                    <p className="font-sans text-[18px] text-[#111827] mb-1">Seninle tanışmaya hazır.</p>
                    <p className="font-sans text-[12px] text-[#6B7280] leading-relaxed max-w-[240px]">Zevk profilini analiz edip sana özel şarkılar buluyorum.</p>
                  </div>
                  <button onClick={fetchRecommendations} className="flex items-center gap-2 px-6 py-3 rounded-xl bg-[#111827] text-white font-sans text-[12px] tracking-[0.15em] uppercase font-semibold shadow-[0_4px_20px_rgba(17,24,39,0.15)] hover:scale-[1.02] active:scale-[0.98] transition-all">
                    <span className="material-symbols-outlined text-[18px] icon-filled">auto_awesome</span>
                    Öneri Oluştur
                  </button>
                </motion.div>
              )}

              {cacheValid && currentRecommendations && !isLoadingRecommendations && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-4">
                  <div className="px-4 py-3.5 bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl flex gap-3">
                    <span className="material-symbols-outlined text-[#111827] text-[15px] icon-filled mt-0.5 flex-shrink-0">auto_awesome</span>
                    <p className="font-sans text-[11px] text-[#C4B08A] leading-relaxed">{currentRecommendations.reason}</p>
                  </div>
                  <div className="w-full">
                    <MasonryGallery
                      items={currentRecommendations.tracks.map((track, index) => ({
                        id: track.id,
                        img: track.albumArtUrl || "",
                        height: index % 3 === 0 ? 320 : (index % 2 === 0 ? 280 : 340),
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
          </motion.div>
        )}

        {/* ── Koleksiyon ── */}
        {activeTab === "collection" && (
          <motion.div
            key="collection"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col px-5 pt-5 gap-4"
          >
            <div className="flex items-center gap-3 bg-[#F1F5F9] border border-[#E5E7EB] rounded-xl px-4 py-3 focus-within:border-[#111827]/30 transition-colors">
              <span className="material-symbols-outlined text-[#6B7280] text-[18px]">search</span>
              <input
                type="text"
                value={collectionSearch}
                onChange={(e) => setCollectionSearch(e.target.value)}
                placeholder="Koleksiyonunda ara..."
                className="flex-1 bg-transparent font-sans text-[13px] text-[#111827] placeholder:text-[#6B7280]/50 focus:outline-none"
              />
              {collectionSearch && (
                <button onClick={() => setCollectionSearch("")} className="text-[#6B7280]">
                  <span className="material-symbols-outlined text-[16px]">close</span>
                </button>
              )}
            </div>

            {filteredCollection.length === 0 ? (
              <div className="py-12 flex flex-col items-center gap-3 text-center">
                <span className="material-symbols-outlined text-[#D1D5DB] text-[44px]">library_music</span>
                <p className="font-sans text-[18px] text-[#111827]">
                  {collectionSearch ? "Eşleşme yok." : "Koleksiyon boş."}
                </p>
                <p className="font-sans text-[12px] text-[#6B7280]">
                  {collectionSearch ? "Farklı bir şey dene." : "Keşfet sekmesinden beğendiğin şarkıları ekle."}
                </p>
              </div>
            ) : (
              <div className="flex flex-col">
                <AnimatePresence>
                  {filteredCollection.map((track: MusicTrack) => (
                    <MusicTrackCard key={track.id} track={track} context="discovery" variant="compact" />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        )}

        {/* ── Playlistler ── */}
        {activeTab === "playlists" && (
          <motion.div
            key="playlists"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col px-5 pt-5 gap-5"
          >
            {/* Playlist Seçilmemişse → Grid */}
            {!selectedPlaylist && (
              <>
                {playlistsLoading ? (
                  <div className="grid grid-cols-2 gap-3">
                    {[1, 2, 3, 4, 5, 6].map((i) => (
                      <div key={i} className="rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E5E7EB]">
                        <div className="aspect-square animate-pulse bg-[#E5E7EB]" />
                        <div className="p-3 flex flex-col gap-2">
                          <div className="h-3 bg-[#E5E7EB] rounded animate-pulse w-4/5" />
                          <div className="h-2.5 bg-[#E5E7EB] rounded animate-pulse w-2/5" />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : playlists.length === 0 ? (
                  <div className="py-12 flex flex-col items-center gap-3 text-center">
                    <span className="material-symbols-outlined text-[#D1D5DB] text-[44px]">queue_music</span>
                    <p className="font-sans text-[18px] text-[#111827]">Playlist bulunamadı.</p>
                    <p className="font-sans text-[12px] text-[#6B7280]">Spotify hesabında playlist oluştur.</p>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {playlists.map((playlist) => (
                      <motion.button
                        key={playlist.id}
                        onClick={() => handlePlaylistSelect(playlist)}
                        whileTap={{ scale: 0.97 }}
                        className="rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E5E7EB] text-left hover:border-[#111827]/20 transition-colors"
                      >
                        {playlist.imageUrl ? (
                          <img src={playlist.imageUrl} alt={playlist.name} className="aspect-square w-full object-cover" />
                        ) : (
                          <div className="aspect-square w-full bg-[#E5E7EB] flex items-center justify-center">
                            <span className="material-symbols-outlined text-[#6B7280] text-[36px]">queue_music</span>
                          </div>
                        )}
                        <div className="p-3">
                          <p className="font-sans text-[12px] text-[#111827] font-medium truncate">{playlist.name}</p>
                          <p className="font-sans text-[10px] text-[#6B7280] mt-0.5">{playlist.trackCount} parça</p>
                        </div>
                      </motion.button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Playlist Seçildiyse → Analiz + Öneriler */}
            {selectedPlaylist && (
              <div className="flex flex-col gap-4">
                {/* Geri butonu + başlık */}
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      setSelectedPlaylist(null);
                      setAnalysis(null);
                      setSuggestions([]);
                      setAddedTracks(new Set());
                    }}
                    className="w-9 h-9 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] transition-colors flex-shrink-0"
                  >
                    <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                  </button>
                  <div className="flex items-center gap-3 flex-1 min-w-0">
                    {selectedPlaylist.imageUrl && (
                      <img src={selectedPlaylist.imageUrl} alt="" className="w-10 h-10 rounded-xl object-cover flex-shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-sans text-[14px] text-[#111827] font-medium truncate">{selectedPlaylist.name}</p>
                      <p className="font-sans text-[10px] text-[#6B7280]">{selectedPlaylist.trackCount} parça</p>
                    </div>
                  </div>
                </div>

                {/* Analiz yükleniyor */}
                {analysisLoading && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-5 py-6 flex flex-col items-center gap-4">
                    <motion.div
                      className="w-12 h-12 rounded-full bg-[#111827]/10 flex items-center justify-center"
                      animate={{ rotate: 360 }}
                      transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
                    >
                      <span className="material-symbols-outlined text-[#111827] text-[20px] icon-filled">analytics</span>
                    </motion.div>
                    <p className="font-sans text-[13px] text-[#6B7280]">Playlist analiz ediliyor…</p>
                  </motion.div>
                )}

                {/* Analiz sonucu */}
                {analysis && !analysisLoading && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-4">
                    {/* Özet kart */}
                    <div className="bg-[#F1F5F9] border border-[#111827]/15 rounded-2xl px-4 py-4 flex flex-col gap-3">
                      <div className="flex items-center justify-between">
                        <span className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280]">Playlist Analizi</span>
                        <div className="flex items-center gap-1.5">
                          <span className="font-sans text-[10px] text-[#6B7280]">Çeşitlilik</span>
                          <div className="w-16 h-1.5 bg-[#E5E7EB] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#111827] rounded-full transition-all duration-700"
                              style={{ width: `${(analysis.analysis.diversityScore <= 1 ? analysis.analysis.diversityScore * 100 : analysis.analysis.diversityScore)}%` }}
                            />
                          </div>
                          <span className="font-sans text-[10px] text-[#111827]">
                            {analysis.analysis.diversityScore <= 1 ? Math.round(analysis.analysis.diversityScore * 100) : Math.round(analysis.analysis.diversityScore)}
                          </span>
                        </div>
                      </div>
                      {analysis.analysis.summary && <p className="font-sans text-[12px] text-[#111827]">{analysis.analysis.summary}</p>}

                      {/* Tür dağılımı */}
                      {analysis.analysis.topGenres.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                          {analysis.analysis.topGenres.slice(0, 5).map((genreItem, i) => {
                            const genreName = typeof genreItem === 'string' ? genreItem : genreItem.genre;
                            const count = typeof genreItem === 'string'
                              ? (analysis.analysis.genreDistribution[genreItem] || 0)
                              : genreItem.count;
                            const firstItem = analysis.analysis.topGenres[0];
                            const max = typeof firstItem === 'string'
                              ? (analysis.analysis.genreDistribution[firstItem] || 1)
                              : (firstItem as { genre: string; count: number }).count || 1;
                            return (
                              <div key={genreName} className="flex items-center gap-2">
                                <span className="font-sans text-[10px] text-[#6B7280] w-28 truncate">{genreName}</span>
                                <div className="flex-1 h-1.5 bg-[#E5E7EB] rounded-full overflow-hidden">
                                  <motion.div
                                    className="h-full bg-[#111827] rounded-full"
                                    initial={{ width: 0 }}
                                    animate={{ width: `${(count / max) * 100}%` }}
                                    transition={{ delay: i * 0.06, duration: 0.5 }}
                                  />
                                </div>
                                <span className="font-sans text-[10px] text-[#6B7280] w-4 text-right">{count}</span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Top sanatçılar */}
                      {analysis.analysis.topArtists.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[#111827]/10">
                          {analysis.analysis.topArtists.slice(0, 6).map((artist) => (
                            <span key={artist.name} className="px-2 py-0.5 rounded-full bg-[#111827]/8 border border-[#111827]/12 font-sans text-[9px] text-[#111827]/70 tracking-wide">
                              {artist.name} · {artist.trackCount}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Öneri butonu */}
                    {suggestions.length === 0 && !suggestionsLoading && (
                      <button
                        onClick={handleSuggest}
                        className="w-full flex items-center justify-center gap-2 py-3.5 rounded-2xl bg-[#111827] text-white font-sans text-[11px] tracking-[0.15em] uppercase font-semibold hover:scale-[1.01] active:scale-[0.99] transition-all shadow-[0_4px_20px_rgba(17,24,39,0.15)]"
                      >
                        <span className="material-symbols-outlined text-[16px] icon-filled">auto_awesome</span>
                        Benzer Şarkılar Bul
                      </button>
                    )}
                  </motion.div>
                )}

                {/* Öneriler yükleniyor */}
                {suggestionsLoading && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-5 py-6 flex flex-col items-center gap-3">
                    <motion.div
                      className="w-12 h-12 rounded-full bg-[#111827]/10 flex items-center justify-center"
                      animate={{ scale: [1, 1.08, 1] }}
                      transition={{ repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
                    >
                      <motion.span
                        className="material-symbols-outlined text-[#111827] text-[20px] icon-filled"
                        animate={{ rotate: 360 }}
                        transition={{ repeat: Infinity, duration: 2.5, ease: "linear" }}
                      >
                        auto_awesome
                      </motion.span>
                    </motion.div>
                    <p className="font-sans text-[13px] text-[#6B7280]">Benzer şarkılar aranıyor…</p>
                  </motion.div>
                )}

                {/* Öneriler listesi */}
                {suggestions.length > 0 && !suggestionsLoading && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-col gap-3">
                    <div className="flex items-center justify-between">
                      <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280]">Önerilen Parçalar</p>
                      <button
                        onClick={handleSuggest}
                        className="flex items-center gap-1 text-[#6B7280] hover:text-[#111827] transition-colors"
                      >
                        <span className="material-symbols-outlined text-[15px]">refresh</span>
                        <span className="font-sans text-[9px] uppercase tracking-widest">Yenile</span>
                      </button>
                    </div>

                    {suggestions.map((track) => {
                      const isAdded = addedTracks.has(track.id);
                      const isAdding = addingTrack === track.id;
                      return (
                        <motion.div
                          key={track.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          className="flex items-center gap-3 bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl px-3.5 py-3"
                        >
                          {track.albumArtUrl ? (
                            <img src={track.albumArtUrl} alt="" className="w-12 h-12 rounded-xl object-cover flex-shrink-0" />
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-[#E5E7EB] flex items-center justify-center flex-shrink-0">
                              <span className="material-symbols-outlined text-[#6B7280] text-[20px]">music_note</span>
                            </div>
                          )}
                          <div className="flex-1 min-w-0">
                            <p className="font-sans text-[12px] text-[#111827] font-medium truncate">{track.title}</p>
                            <p className="font-sans text-[10px] text-[#6B7280] truncate">{track.artist}</p>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            {track.previewUrl && (
                              <a
                                href={track.externalUrl || "#"}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-8 h-8 flex items-center justify-center rounded-xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] transition-colors"
                              >
                                <span className="material-symbols-outlined text-[15px]">open_in_new</span>
                              </a>
                            )}
                            <button
                              onClick={() => handleAddToPlaylist(track)}
                              disabled={isAdded || isAdding}
                              className={`w-8 h-8 flex items-center justify-center rounded-xl border transition-colors ${
                                isAdded
                                  ? "border-[#1DB954]/30 text-[#1DB954] bg-[#1DB954]/8"
                                  : "border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] hover:border-[#111827]/20"
                              } disabled:opacity-60`}
                              title={isAdded ? "Eklendi" : "Playlist'e ekle"}
                            >
                              {isAdding ? (
                                <motion.span
                                  className="material-symbols-outlined text-[15px]"
                                  animate={{ rotate: 360 }}
                                  transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                                >
                                  progress_activity
                                </motion.span>
                              ) : (
                                <span className="material-symbols-outlined text-[15px]">
                                  {isAdded ? "check" : "playlist_add"}
                                </span>
                              )}
                            </button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </motion.div>
                )}
              </div>
            )}
          </motion.div>
        )}

        {/* ── Çalıyor ── */}
        {activeTab === "playing" && (
          <motion.div
            key="playing"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.25 }}
            className="flex flex-col px-5 pt-5 gap-5"
          >
            {/* Şu an çalıyor kartı */}
            {nowPlaying ? (
              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                className="bg-[#F1F5F9] border border-[#111827]/15 rounded-3xl overflow-hidden"
              >
                {/* Albüm kapağı */}
                {nowPlaying.albumArtUrl && (
                  <div className="relative">
                    <img
                      src={nowPlaying.albumArtUrl}
                      alt={nowPlaying.title}
                      className="w-full aspect-square object-cover"
                    />
                    {nowPlaying.isPlaying && (
                      <div className="absolute bottom-3 right-3 flex items-end gap-0.5 h-5">
                        {[0, 1, 2, 3].map((i) => (
                          <motion.div
                            key={i}
                            className="w-1 bg-white rounded-full"
                            animate={{ height: ["30%", "100%", "50%", "80%", "30%"] }}
                            transition={{
                              repeat: Infinity,
                              duration: 0.8,
                              delay: i * 0.15,
                              ease: "easeInOut",
                            }}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Bilgi + kontroller */}
                <div className="px-5 py-5 flex flex-col gap-4">
                  <div>
                    <p className="font-sans text-[20px] text-[#111827] font-medium leading-tight">{nowPlaying.title}</p>
                    <p className="font-sans text-[13px] text-[#6B7280] mt-1">{nowPlaying.artist}</p>
                  </div>

                  {/* İlerleme çubuğu */}
                  {nowPlaying.progressMs !== undefined && nowPlaying.durationMs && (
                    <div className="flex flex-col gap-1.5">
                      <div className="w-full h-1 bg-[#E5E7EB] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[#111827] rounded-full transition-all duration-1000"
                          style={{ width: `${(nowPlaying.progressMs / nowPlaying.durationMs) * 100}%` }}
                        />
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-[9px] text-[#6B7280]">
                          {Math.floor(nowPlaying.progressMs / 60000)}:{String(Math.floor((nowPlaying.progressMs % 60000) / 1000)).padStart(2, "0")}
                        </span>
                        <span className="font-sans text-[9px] text-[#6B7280]">
                          {Math.floor(nowPlaying.durationMs / 60000)}:{String(Math.floor((nowPlaying.durationMs % 60000) / 1000)).padStart(2, "0")}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Kontrol butonları */}
                  <div className="flex items-center justify-center gap-4">
                    <button
                      onClick={() => handlePlayback("previous")}
                      disabled={playbackLoading}
                      className="w-12 h-12 flex items-center justify-center rounded-2xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] hover:border-[#111827]/20 transition-colors disabled:opacity-40"
                    >
                      <span className="material-symbols-outlined text-[22px]">skip_previous</span>
                    </button>

                    <motion.button
                      onClick={() => handlePlayback(nowPlaying.isPlaying ? "pause" : "play")}
                      disabled={playbackLoading}
                      whileTap={{ scale: 0.93 }}
                      className="w-16 h-16 flex items-center justify-center rounded-2xl bg-[#111827] text-white shadow-[0_4px_20px_rgba(17,24,39,0.2)] hover:scale-105 active:scale-95 transition-all disabled:opacity-40"
                    >
                      {playbackLoading ? (
                        <motion.span
                          className="material-symbols-outlined text-[26px]"
                          animate={{ rotate: 360 }}
                          transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
                        >
                          progress_activity
                        </motion.span>
                      ) : (
                        <span className="material-symbols-outlined text-[26px] icon-filled">
                          {nowPlaying.isPlaying ? "pause" : "play_arrow"}
                        </span>
                      )}
                    </motion.button>

                    <button
                      onClick={() => handlePlayback("next")}
                      disabled={playbackLoading}
                      className="w-12 h-12 flex items-center justify-center rounded-2xl border border-[#E5E7EB] text-[#6B7280] hover:text-[#111827] hover:border-[#111827]/20 transition-colors disabled:opacity-40"
                    >
                      <span className="material-symbols-outlined text-[22px]">skip_next</span>
                    </button>
                  </div>
                </div>
              </motion.div>
            ) : (
              <div className="py-12 flex flex-col items-center gap-4 text-center">
                <div className="w-20 h-20 rounded-full bg-[#F1F5F9] border border-[#E5E7EB] flex items-center justify-center">
                  <span className="material-symbols-outlined text-[#D1D5DB] text-[36px]">music_off</span>
                </div>
                <div>
                  <p className="font-sans text-[18px] text-[#111827]">Şu an çalmıyor.</p>
                  <p className="font-sans text-[12px] text-[#6B7280] mt-1 max-w-[220px]">
                    Spotify&apos;da bir şeyler çalmaya başla, burada görünür.
                  </p>
                </div>
              </div>
            )}

            {/* Cihaz seçimi */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280]">Cihazlar</p>
                <button
                  onClick={() => {
                    setDevicesLoading(true);
                    fetch("/api/spotify/devices")
                      .then((r) => r.json())
                      .then((d) => { if (d.devices) setDevices(d.devices); })
                      .catch(() => {})
                      .finally(() => setDevicesLoading(false));
                  }}
                  className="flex items-center gap-1 text-[#6B7280] hover:text-[#111827] transition-colors"
                >
                  <motion.span
                    className="material-symbols-outlined text-[15px]"
                    animate={devicesLoading ? { rotate: 360 } : {}}
                    transition={devicesLoading ? { repeat: Infinity, duration: 1, ease: "linear" } : {}}
                  >
                    refresh
                  </motion.span>
                </button>
              </div>

              {devices.length === 0 && !devicesLoading && (
                <p className="font-sans text-[12px] text-[#6B7280]">Aktif cihaz bulunamadı.</p>
              )}

              {devices.map((device) => (
                <button
                  key={device.id}
                  onClick={() => setSelectedDevice(device.id)}
                  className={`flex items-center gap-3 px-4 py-3.5 rounded-2xl border transition-all ${
                    selectedDevice === device.id
                      ? "border-[#111827]/25 bg-[#F1F5F9]"
                      : "border-[#E5E7EB] hover:border-[#111827]/15"
                  }`}
                >
                  <span className={`material-symbols-outlined text-[20px] ${device.isActive ? "text-[#1DB954]" : "text-[#6B7280]"}`}>
                    {deviceIcon(device.type)}
                  </span>
                  <div className="flex-1 text-left">
                    <p className="font-sans text-[12px] text-[#111827] font-medium">{device.name}</p>
                    <p className="font-sans text-[10px] text-[#6B7280]">
                      {device.isActive ? "Aktif" : device.type} · %{device.volumePercent}
                    </p>
                  </div>
                  {selectedDevice === device.id && (
                    <span className="material-symbols-outlined text-[16px] text-[#111827]">check</span>
                  )}
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
