"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getSupabaseClient } from "@/lib/supabase";
import { logTelemetry, type ClientRecAction } from "@/lib/telemetryClient";

// ─────────────────────────────────────────────
// TİP TANIMLARI
// ─────────────────────────────────────────────

export type MusicMood = "sakin" | "enerjik" | "huzunlu" | "odak" | "mutlu";

export interface MusicArtist {
  id: string;
  name: string;
  imageUrl?: string;
  genres?: string[];
  deezerId?: number;
}

/** 12 boyutlu müzikal parmak izi */
export interface MusicDNA {
  energy: number;
  mood: number;
  complexity: number;
  atmosphere: string[];
  instruments: string[];
  vocal: string;
  tempo: string;
  texture: string;
  theme: string[];
  production: string;
  culturalRoot: string;
  confidence: number;
}

export interface MusicTrack {
  id: string;
  deezerId?: number;
  spotifyId?: string;
  title: string;
  artist: string;
  artistId?: number;
  album?: string;
  albumArtUrl?: string;
  previewUrl?: string;
  externalUrl?: string;
  spotifyUrl?: string;
  genres?: string[];
  duration?: number;
  source: "deezer" | "spotify" | "manual";
  dna?: MusicDNA;
  dnaAnalyzedAt?: string;
}

export interface ListenEvent {
  trackId: string;
  reaction: "loved" | "disliked" | "skipped" | "saved";
  timestamp: string;
  context: "discovery" | "mood" | "focus" | "search" | "collection" | "spotify-panel";
}

export type RecommendationContext = "discover" | "spotify-panel";

export interface MusicTasteProfile {
  favoriteGenres: string[];
  dislikedGenres: string[];
  favoriteArtists: MusicArtist[];
  favoriteMoods: MusicMood[];
  onboardingCompleted: boolean;
  interactionCount: number;
  profileCreatedAt: string;
  lastUpdatedAt: string;
}

export interface MusicRecommendation {
  id: string;
  tracks: MusicTrack[];
  reason: string;
  mood?: MusicMood;
  cacheKey: string;
  generatedAt: string;
  isExpired: boolean;
}

export type CollectionContext =
  | "deep-work"
  | "exercise"
  | "sleep"
  | "reading"
  | "commute"
  | "social"
  | "creativity"
  | "morning"
  | "custom";

export const COLLECTION_CONTEXT_PRESETS: Record<CollectionContext, { label: string; icon: string }> = {
  "deep-work":  { label: "Derin Çalışma",   icon: "psychology" },
  "exercise":   { label: "Egzersiz",         icon: "fitness_center" },
  "sleep":      { label: "Uyku / Dinlenme",  icon: "bedtime" },
  "reading":    { label: "Okuma",            icon: "menu_book" },
  "commute":    { label: "Yolculuk",         icon: "directions_transit" },
  "social":     { label: "Sosyal",           icon: "people" },
  "creativity": { label: "Yaratıcılık",      icon: "brush" },
  "morning":    { label: "Sabah Rutini",     icon: "wb_sunny" },
  "custom":     { label: "Özel",             icon: "add" },
};

export interface MusicCollection {
  id: string;
  name: string;
  description?: string;
  context: CollectionContext;
  customContextLabel?: string;
  dna: MusicDNA | null;
  trackIds: string[];
  createdAt: string;
  lastPlayedAt?: string;
  coverArtUrl?: string;
}

export interface SpotifyUser {
  id: string;
  name: string;
  imageUrl: string | null;
}

export interface CurrentVibe {
  summary: string;
  mood: string;
  topTracks: MusicTrack[];
  analyzedAt: string;
}

interface MusicState {
  // Supabase sync
  userId: string | null;
  isHydrated: boolean;
  loadFromSupabase: (userId: string) => Promise<void>;
  /** Farklı kullanıcıya geçişte user-scoped müzik verisini temizler. Spotify cookie state'i ayrı katmanda yaşadığı için ona dokunulmaz — useSpotifySession yeniden probe eder. */
  resetForNewUser: () => void;

  // Spotify
  spotifyConnected: boolean;
  spotifyUser: SpotifyUser | null;
  currentVibe: CurrentVibe | null;
  setSpotifyConnected: (user: SpotifyUser) => void;
  clearSpotifyConnection: () => void;
  setCurrentVibe: (vibe: CurrentVibe) => void;

  // Zevk Profili
  tasteProfile: MusicTasteProfile;
  updateTasteProfile: (updates: Partial<MusicTasteProfile>) => void;
  addFavoriteArtist: (artist: MusicArtist) => void;
  removeFavoriteArtist: (artistId: string) => void;
  addFavoriteGenre: (genre: string) => void;
  removeFavoriteGenre: (genre: string) => void;
  addDislikedGenre: (genre: string) => void;
  removeDislikedGenre: (genre: string) => void;
  completeOnboarding: () => void;
  resetProfile: () => void;

  // Global Track Hafızası
  trackLibrary: Record<string, MusicTrack>;
  upsertTrack: (track: MusicTrack) => void;
  updateTrackDNA: (trackId: string, dna: MusicDNA) => void;
  getTrack: (trackId: string) => MusicTrack | undefined;

  // Koleksiyonlar
  collections: MusicCollection[];
  createCollection: (data: {
    name: string;
    context: CollectionContext;
    customContextLabel?: string;
    description?: string;
  }) => string;
  updateCollection: (id: string, updates: Partial<Pick<MusicCollection, "name" | "description" | "context" | "customContextLabel">>) => void;
  deleteCollection: (id: string) => void;
  addTrackToCollection: (collectionId: string, track: MusicTrack) => void;
  removeTrackFromCollection: (collectionId: string, trackId: string) => void;
  recomputeCollectionDNA: (collectionId: string) => void;
  setCollectionLastPlayed: (collectionId: string) => void;
  isTrackInCollection: (collectionId: string, trackId: string) => boolean;

  activeCollectionId: string | null;
  setActiveCollectionId: (id: string | null) => void;

  // Genel Koleksiyon (beğeniler)
  musicCollection: MusicTrack[];
  addToCollection: (track: MusicTrack) => void;
  removeFromCollection: (trackId: string) => void;
  isInCollection: (trackId: string) => boolean;

  // Dinleme Geçmişi
  listenHistory: ListenEvent[];
  addListenEvent: (event: Omit<ListenEvent, "timestamp">) => void;

  // Öneriler (session-only — persist edilmez)
  // Her view kendi slot'una yazar; aralarinda paylasilmaz.
  recommendationsByContext: Record<RecommendationContext, MusicRecommendation | null>;
  isLoadingRecommendations: boolean;
  recommendationError: string | null;
  setRecommendations: (context: RecommendationContext, rec: MusicRecommendation) => void;
  setLoadingRecommendations: (val: boolean) => void;
  setRecommendationError: (err: string | null) => void;
  invalidateRecommendations: (context?: RecommendationContext) => void;

  // DNA Analiz Durumu (session-only)
  analyzingTrackId: string | null;
  setAnalyzingTrackId: (id: string | null) => void;

  // Aktif Ruh Hali (session-only)
  activeMood: MusicMood | null;
  setActiveMood: (mood: MusicMood | null) => void;

  // Mini Player (session-only)
  activeTrack: MusicTrack | null;
  isPlaying: boolean;
  setActiveTrack: (track: MusicTrack | null) => void;
  setIsPlaying: (val: boolean) => void;
}

// ─────────────────────────────────────────────
// YARDIMCI FONKSİYONLAR
// ─────────────────────────────────────────────

const generateId = () => crypto.randomUUID();

const defaultProfile: MusicTasteProfile = {
  favoriteGenres: [],
  dislikedGenres: [],
  favoriteArtists: [],
  favoriteMoods: [],
  onboardingCompleted: false,
  interactionCount: 0,
  profileCreatedAt: new Date().toISOString(),
  lastUpdatedAt: new Date().toISOString(),
};

function averageDNA(dnas: MusicDNA[]): MusicDNA | null {
  if (dnas.length === 0) return null;
  const count = dnas.length;
  const topTags = (key: "atmosphere" | "instruments" | "theme") => {
    const freq: Record<string, number> = {};
    dnas.forEach((d) => d[key].forEach((tag) => { freq[tag] = (freq[tag] || 0) + 1; }));
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([tag]) => tag);
  };
  const mostCommon = (key: "vocal" | "tempo" | "texture" | "production" | "culturalRoot") => {
    const freq: Record<string, number> = {};
    dnas.forEach((d) => { freq[d[key]] = (freq[d[key]] || 0) + 1; });
    return Object.entries(freq).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  };
  return {
    energy: Math.round(dnas.reduce((s, d) => s + d.energy, 0) / count * 10) / 10,
    mood: Math.round(dnas.reduce((s, d) => s + d.mood, 0) / count * 10) / 10,
    complexity: Math.round(dnas.reduce((s, d) => s + d.complexity, 0) / count * 10) / 10,
    confidence: Math.round(dnas.reduce((s, d) => s + d.confidence, 0) / count * 100) / 100,
    atmosphere: topTags("atmosphere"),
    instruments: topTags("instruments"),
    theme: topTags("theme"),
    vocal: mostCommon("vocal"),
    tempo: mostCommon("tempo"),
    texture: mostCommon("texture"),
    production: mostCommon("production"),
    culturalRoot: mostCommon("culturalRoot"),
  };
}

/** Tüm müzik profilini Supabase'e upsert eder (fire-and-forget) */
function syncMusicProfile(
  userId: string,
  patch: Partial<{
    taste_profile: MusicTasteProfile;
    track_library: Record<string, MusicTrack>;
    music_collection: MusicTrack[];
    collections: MusicCollection[];
    listen_history: ListenEvent[];
  }>
) {
  getSupabaseClient()
    .from("music_profiles")
    .upsert({ user_id: userId, ...patch }, { onConflict: "user_id" });
}

// ─────────────────────────────────────────────
// STORE
// ─────────────────────────────────────────────

export const useMusicStore = create<MusicState>()(
  persist(
    (set, get) => ({
  // Supabase sync
  userId: null,
  isHydrated: false,

  resetForNewUser: () => {
    // User-scoped müzik verisini temizle. Spotify connection state'i (spotifyConnected,
    // spotifyUser) cookie tabanlı ve kullanıcıdan bağımsız — useSpotifySession yeniden probe eder.
    set({
      userId: null,
      isHydrated: false,
      tasteProfile: { ...defaultProfile, profileCreatedAt: new Date().toISOString(), lastUpdatedAt: new Date().toISOString() },
      trackLibrary: {},
      musicCollection: [],
      collections: [],
      listenHistory: [],
      activeCollectionId: null,
      currentVibe: null,
    });
  },

  loadFromSupabase: async (userId: string) => {
    const sb = getSupabaseClient();
    set({ userId });

    const { data } = await sb
      .from("music_profiles")
      .select("*")
      .eq("user_id", userId)
      .maybeSingle();

    const local = get();

    if (!data) {
      // Supabase'de profil yok — local veriyi koru ve yükle
      set({ isHydrated: true });
      if (local.tasteProfile.onboardingCompleted || local.musicCollection.length > 0) {
        syncMusicProfile(userId, {
          taste_profile: local.tasteProfile,
          track_library: local.trackLibrary,
          music_collection: local.musicCollection,
          collections: local.collections,
          listen_history: local.listenHistory,
        });
      }
      return;
    }

    // Supabase verisi var — boş alanlar için local'ı koru (default boş array'ler local'ı silmesin)
    const remoteCollection = data.music_collection as MusicTrack[];
    const remoteCollections = data.collections as MusicCollection[];
    const remoteLibrary = data.track_library as Record<string, MusicTrack>;
    const remoteHistory = data.listen_history as ListenEvent[];

    set({
      isHydrated: true,
      tasteProfile: (data.taste_profile as MusicTasteProfile) ?? local.tasteProfile,
      trackLibrary: (remoteLibrary && Object.keys(remoteLibrary).length > 0) ? remoteLibrary : local.trackLibrary,
      musicCollection: (remoteCollection?.length > 0) ? remoteCollection : local.musicCollection,
      collections: (remoteCollections?.length > 0) ? remoteCollections : local.collections,
      listenHistory: (remoteHistory?.length > 0) ? remoteHistory : local.listenHistory,
    });
  },

  // ── Spotify ──
  spotifyConnected: false,
  spotifyUser: null,
  currentVibe: null,
  setSpotifyConnected: (user) => set({ spotifyConnected: true, spotifyUser: user }),
  clearSpotifyConnection: () => set({ spotifyConnected: false, spotifyUser: null, currentVibe: null }),
  setCurrentVibe: (vibe) => set({ currentVibe: vibe }),

  // ── Profil ──
  tasteProfile: defaultProfile,

  updateTasteProfile: (updates) => {
    const state = get();
    const updated = { ...state.tasteProfile, ...updates, lastUpdatedAt: new Date().toISOString() };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  addFavoriteArtist: (artist) => {
    const state = get();
    if (state.tasteProfile.favoriteArtists.some((a) => a.id === artist.id)) return;
    const updated = {
      ...state.tasteProfile,
      favoriteArtists: [...state.tasteProfile.favoriteArtists, artist],
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  removeFavoriteArtist: (artistId) => {
    const state = get();
    const updated = {
      ...state.tasteProfile,
      favoriteArtists: state.tasteProfile.favoriteArtists.filter((a) => a.id !== artistId),
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  addFavoriteGenre: (genre) => {
    const state = get();
    if (state.tasteProfile.favoriteGenres.includes(genre)) return;
    const updated = {
      ...state.tasteProfile,
      favoriteGenres: [...state.tasteProfile.favoriteGenres, genre],
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  removeFavoriteGenre: (genre) => {
    const state = get();
    const updated = {
      ...state.tasteProfile,
      favoriteGenres: state.tasteProfile.favoriteGenres.filter((g) => g !== genre),
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  addDislikedGenre: (genre) => {
    const state = get();
    if (state.tasteProfile.dislikedGenres.includes(genre)) return;
    const updated = {
      ...state.tasteProfile,
      dislikedGenres: [...state.tasteProfile.dislikedGenres, genre],
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  removeDislikedGenre: (genre) => {
    const state = get();
    const updated = {
      ...state.tasteProfile,
      dislikedGenres: state.tasteProfile.dislikedGenres.filter((g) => g !== genre),
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  completeOnboarding: () => {
    const state = get();
    const updated = { ...state.tasteProfile, onboardingCompleted: true, lastUpdatedAt: new Date().toISOString() };
    set({ tasteProfile: updated });
    if (state.userId) syncMusicProfile(state.userId, { taste_profile: updated });
  },

  resetProfile: () => {
    const fresh = { ...defaultProfile, profileCreatedAt: new Date().toISOString(), lastUpdatedAt: new Date().toISOString() };
    const state = get();
    set({
      tasteProfile: fresh,
      musicCollection: [],
      listenHistory: [],
      recommendationsByContext: { discover: null, "spotify-panel": null },
      activeMood: null,
      activeTrack: null,
      isPlaying: false,
      collections: [],
      trackLibrary: {},
      activeCollectionId: null,
    });
    if (state.userId) {
      syncMusicProfile(state.userId, {
        taste_profile: fresh,
        track_library: {},
        music_collection: [],
        collections: [],
        listen_history: [],
      });
    }
  },

  // ── Track Kütüphanesi ──
  trackLibrary: {},

  upsertTrack: (track) => {
    const state = get();
    const updated = { ...state.trackLibrary, [track.id]: track };
    set({ trackLibrary: updated });
    if (state.userId) syncMusicProfile(state.userId, { track_library: updated });
  },

  updateTrackDNA: (trackId, dna) => {
    const state = get();
    const existing = state.trackLibrary[trackId];
    if (!existing) return;
    const updated = {
      ...state.trackLibrary,
      [trackId]: { ...existing, dna, dnaAnalyzedAt: new Date().toISOString() },
    };
    set({ trackLibrary: updated });
    if (state.userId) syncMusicProfile(state.userId, { track_library: updated });
  },

  getTrack: (trackId) => get().trackLibrary[trackId],

  // ── Koleksiyonlar ──
  collections: [],
  activeCollectionId: null,
  setActiveCollectionId: (id) => set({ activeCollectionId: id }),

  createCollection: (data) => {
    const id = generateId();
    const state = get();
    const newCol: MusicCollection = {
      id, name: data.name, context: data.context,
      customContextLabel: data.customContextLabel,
      description: data.description,
      dna: null, trackIds: [],
      createdAt: new Date().toISOString(),
    };
    const updated = [...state.collections, newCol];
    set({ collections: updated });
    if (state.userId) syncMusicProfile(state.userId, { collections: updated });
    return id;
  },

  updateCollection: (id, updates) => {
    const state = get();
    const updated = state.collections.map((c) => c.id === id ? { ...c, ...updates } : c);
    set({ collections: updated });
    if (state.userId) syncMusicProfile(state.userId, { collections: updated });
  },

  deleteCollection: (id) => {
    const state = get();
    const updated = state.collections.filter((c) => c.id !== id);
    set({
      collections: updated,
      activeCollectionId: state.activeCollectionId === id ? null : state.activeCollectionId,
    });
    if (state.userId) syncMusicProfile(state.userId, { collections: updated });
  },

  addTrackToCollection: (collectionId, track) => {
    const state = get();
    const collection = state.collections.find((c) => c.id === collectionId);
    if (!collection || collection.trackIds.includes(track.id)) return;

    const updatedLibrary = { ...state.trackLibrary, [track.id]: track };
    const updatedCollections = state.collections.map((c) =>
      c.id === collectionId
        ? { ...c, trackIds: [...c.trackIds, track.id], coverArtUrl: c.coverArtUrl || track.albumArtUrl }
        : c
    );
    set({ collections: updatedCollections, trackLibrary: updatedLibrary });
    if (state.userId) {
      syncMusicProfile(state.userId, { collections: updatedCollections, track_library: updatedLibrary });
    }
  },

  removeTrackFromCollection: (collectionId, trackId) => {
    const state = get();
    const updated = state.collections.map((c) =>
      c.id === collectionId ? { ...c, trackIds: c.trackIds.filter((id) => id !== trackId) } : c
    );
    set({ collections: updated });
    if (state.userId) syncMusicProfile(state.userId, { collections: updated });
  },

  recomputeCollectionDNA: (collectionId) => {
    const state = get();
    const collection = state.collections.find((c) => c.id === collectionId);
    if (!collection) return;
    const dnas = collection.trackIds.map((id) => state.trackLibrary[id]?.dna).filter((d): d is MusicDNA => !!d);
    const updated = state.collections.map((c) =>
      c.id === collectionId ? { ...c, dna: averageDNA(dnas) } : c
    );
    set({ collections: updated });
    if (state.userId) syncMusicProfile(state.userId, { collections: updated });
  },

  setCollectionLastPlayed: (collectionId) => {
    const state = get();
    const updated = state.collections.map((c) =>
      c.id === collectionId ? { ...c, lastPlayedAt: new Date().toISOString() } : c
    );
    set({ collections: updated });
    if (state.userId) syncMusicProfile(state.userId, { collections: updated });
  },

  isTrackInCollection: (collectionId, trackId) => {
    const collection = get().collections.find((c) => c.id === collectionId);
    return collection?.trackIds.includes(trackId) ?? false;
  },

  // ── Genel Koleksiyon ──
  musicCollection: [],

  addToCollection: (track) => {
    const state = get();
    if (state.musicCollection.some((t) => t.id === track.id)) return;
    const trimmed = state.musicCollection.length >= 500
      ? state.musicCollection.slice(0, 499)
      : state.musicCollection;
    const updatedCollection = [track, ...trimmed];
    const updatedLibrary = { ...state.trackLibrary, [track.id]: track };

    // "Beğenilenler" adında varsayılan bir koleksiyonun var olduğundan emin ol
    let likedCol = state.collections.find((c) => c.name === "Beğenilenler");
    let updatedCollections = state.collections;
    if (!likedCol) {
      const id = generateId();
      likedCol = {
        id,
        name: "Beğenilenler",
        context: "custom",
        customContextLabel: "Beğenilenler",
        description: "Sondera'da beğendiğin şarkılar",
        dna: null,
        trackIds: [],
        createdAt: new Date().toISOString(),
      };
      updatedCollections = [...state.collections, likedCol];
    }

    if (!likedCol.trackIds.includes(track.id)) {
      updatedCollections = updatedCollections.map((c) =>
        c.id === likedCol!.id
          ? { ...c, trackIds: [...c.trackIds, track.id], coverArtUrl: c.coverArtUrl || track.albumArtUrl }
          : c
      );
    }

    const updatedProfile = {
      ...state.tasteProfile,
      interactionCount: state.tasteProfile.interactionCount + 1,
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ musicCollection: updatedCollection, trackLibrary: updatedLibrary, tasteProfile: updatedProfile, collections: updatedCollections });

    // Telemetri: track koleksiyona eklendi → saved
    void logTelemetry({ scope: "music", extId: track.id, action: "saved" });

    if (state.userId) {
      syncMusicProfile(state.userId, {
        music_collection: updatedCollection,
        track_library: updatedLibrary,
        taste_profile: updatedProfile,
        collections: updatedCollections,
      });
    }

    // DNA'yı yeniden hesapla
    get().recomputeCollectionDNA(likedCol.id);
  },

  removeFromCollection: (trackId) => {
    const state = get();
    const updated = state.musicCollection.filter((t) => t.id !== trackId);

    // "Beğenilenler" koleksiyonundan da çıkar
    const likedCol = state.collections.find((c) => c.name === "Beğenilenler");
    let updatedCollections = state.collections;
    if (likedCol) {
      updatedCollections = state.collections.map((c) =>
        c.id === likedCol.id ? { ...c, trackIds: c.trackIds.filter((id) => id !== trackId) } : c
      );
    }

    set({ musicCollection: updated, collections: updatedCollections });
    if (state.userId) {
      syncMusicProfile(state.userId, {
        music_collection: updated,
        collections: updatedCollections,
      });
    }

    if (likedCol) {
      get().recomputeCollectionDNA(likedCol.id);
    }
  },

  isInCollection: (trackId) => get().musicCollection.some((t) => t.id === trackId),

  // ── Dinleme Geçmişi ──
  listenHistory: [],

  addListenEvent: (event) => {
    const state = get();
    const newEvent: ListenEvent = { ...event, timestamp: new Date().toISOString() };
    const trimmed = state.listenHistory.length >= 200 ? state.listenHistory.slice(0, 199) : state.listenHistory;
    const updatedHistory = [newEvent, ...trimmed];
    const updatedProfile = {
      ...state.tasteProfile,
      interactionCount: state.tasteProfile.interactionCount + 1,
      lastUpdatedAt: new Date().toISOString(),
    };
    set({ listenHistory: updatedHistory, tasteProfile: updatedProfile });

    // Telemetri: loved / saved / skipped reaksiyonlarını logla
    const reactionMap: Partial<Record<ListenEvent["reaction"], ClientRecAction>> = {
      loved: "loved",
      saved: "saved",
      skipped: "skipped",
    };
    const telemetryAction = reactionMap[event.reaction];
    if (telemetryAction) {
      void logTelemetry({ scope: "music", extId: event.trackId, action: telemetryAction, source: "ai" });
    }

    if (state.userId) {
      syncMusicProfile(state.userId, { listen_history: updatedHistory, taste_profile: updatedProfile });
    }
  },

  // ── Öneriler (session-only) ──
  recommendationsByContext: { discover: null, "spotify-panel": null },
  isLoadingRecommendations: false,
  recommendationError: null,
  setRecommendations: (context, rec) =>
    set((state) => ({
      recommendationsByContext: { ...state.recommendationsByContext, [context]: rec },
      recommendationError: null,
    })),
  setLoadingRecommendations: (val) => set({ isLoadingRecommendations: val }),
  setRecommendationError: (err) => set({ recommendationError: err, isLoadingRecommendations: false }),
  invalidateRecommendations: (context) =>
    set((state) => {
      if (!context) return { recommendationsByContext: { discover: null, "spotify-panel": null } };
      return {
        recommendationsByContext: { ...state.recommendationsByContext, [context]: null },
      };
    }),

  // ── DNA Analiz Durumu (session-only) ──
  analyzingTrackId: null,
  setAnalyzingTrackId: (id) => set({ analyzingTrackId: id }),

  // ── Ruh Hali (session-only) ──
  activeMood: null,
  setActiveMood: (mood) => set({ activeMood: mood }),

  // ── Mini Player (session-only) ──
  activeTrack: null,
  isPlaying: false,
  setActiveTrack: (track) => set({ activeTrack: track, isPlaying: !!track }),
  setIsPlaying: (val) => set({ isPlaying: val }),
    }),
    {
      name: "kozmos-music",
      partialize: (state) => ({
        tasteProfile: state.tasteProfile,
        trackLibrary: state.trackLibrary,
        musicCollection: state.musicCollection,
        collections: state.collections,
        listenHistory: state.listenHistory,
      }),
    }
  )
);
