import { create } from "zustand";
import { persist } from "zustand/middleware";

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
  energy: number;           // 0-10: sakin → coşkulu
  mood: number;             // 0-10: hüzünlü → mutlu
  complexity: number;       // 0-10: basit melodi → karmaşık armoni
  atmosphere: string[];     // ["ethereal", "cinematic", "intimate", "raw", "epic"]
  instruments: string[];    // ["piano", "cello", "electronic", "drums", "acoustic guitar"]
  vocal: string;            // "deep-male" | "female-whisper" | "no-vocal" | "choir" | "mixed"
  tempo: string;            // "slow" | "mid" | "uptempo"
  texture: string;          // "sparse" | "layered" | "wall-of-sound" | "minimal"
  theme: string[];          // ["longing", "focus", "rebellion", "nostalgia", "hope"]
  production: string;       // "lo-fi" | "polished" | "raw" | "cinematic" | "vintage"
  culturalRoot: string;     // "jazz-tradition" | "western-classical" | "electronic" | "folk" | "soul"
  confidence: number;       // 0-1: Gemini analiz güveni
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
  dna?: MusicDNA;           // Analiz yapıldıysa
  dnaAnalyzedAt?: string;
}

export interface ListenEvent {
  trackId: string;
  reaction: "loved" | "disliked" | "skipped" | "saved";
  timestamp: string;
  context: "discovery" | "mood" | "focus" | "search" | "collection";
}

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

// ── Koleksiyon Bağlamları ──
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
  "deep-work":   { label: "Derin Çalışma", icon: "psychology" },
  "exercise":    { label: "Egzersiz",       icon: "fitness_center" },
  "sleep":       { label: "Uyku / Dinlenme", icon: "bedtime" },
  "reading":     { label: "Okuma",          icon: "menu_book" },
  "commute":     { label: "Yolculuk",       icon: "directions_transit" },
  "social":      { label: "Sosyal",         icon: "people" },
  "creativity":  { label: "Yaratıcılık",    icon: "brush" },
  "morning":     { label: "Sabah Rutini",   icon: "wb_sunny" },
  "custom":      { label: "Özel",           icon: "add" },
};

export interface MusicCollection {
  id: string;
  name: string;
  description?: string;
  context: CollectionContext;
  customContextLabel?: string;      // context === "custom" ise kullanıcının yazdığı isim
  dna: MusicDNA | null;             // Koleksiyonun ortalama DNA'sı (hesaplanır)
  trackIds: string[];               // Koleksiyondaki track ID'leri
  createdAt: string;
  lastPlayedAt?: string;
  coverArtUrl?: string;             // İlk eklenen şarkının albüm kapağı
}

// ─────────────────────────────────────────────
// STATE ARAYÜZÜ
// ─────────────────────────────────────────────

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
  // Spotify Bağlantısı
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

  // Global Track Hafızası (DNA analiz edilmiş tüm parçalar)
  trackLibrary: Record<string, MusicTrack>; // id → MusicTrack
  upsertTrack: (track: MusicTrack) => void;
  updateTrackDNA: (trackId: string, dna: MusicDNA) => void;
  getTrack: (trackId: string) => MusicTrack | undefined;

  // Koleksiyon Yönetimi
  collections: MusicCollection[];
  createCollection: (data: {
    name: string;
    context: CollectionContext;
    customContextLabel?: string;
    description?: string;
  }) => string; // yeni koleksiyon ID'si döner
  updateCollection: (id: string, updates: Partial<Pick<MusicCollection, "name" | "description" | "context" | "customContextLabel">>) => void;
  deleteCollection: (id: string) => void;
  addTrackToCollection: (collectionId: string, track: MusicTrack) => void;
  removeTrackFromCollection: (collectionId: string, trackId: string) => void;
  recomputeCollectionDNA: (collectionId: string) => void;
  setCollectionLastPlayed: (collectionId: string) => void;
  isTrackInCollection: (collectionId: string, trackId: string) => boolean;

  // Aktif koleksiyon detay görünümü
  activeCollectionId: string | null;
  setActiveCollectionId: (id: string | null) => void;

  // Genel Koleksiyon (Faz 1'den gelen beğeniler)
  musicCollection: MusicTrack[];
  addToCollection: (track: MusicTrack) => void;
  removeFromCollection: (trackId: string) => void;
  isInCollection: (trackId: string) => boolean;

  // Dinleme Geçmişi
  listenHistory: ListenEvent[];
  addListenEvent: (event: Omit<ListenEvent, "timestamp">) => void;

  // Öneriler
  currentRecommendations: MusicRecommendation | null;
  isLoadingRecommendations: boolean;
  recommendationError: string | null;
  setRecommendations: (rec: MusicRecommendation) => void;
  setLoadingRecommendations: (val: boolean) => void;
  setRecommendationError: (err: string | null) => void;
  invalidateRecommendations: () => void;

  // DNA Analiz durumu
  analyzingTrackId: string | null;
  setAnalyzingTrackId: (id: string | null) => void;

  // Aktif Ruh Hali
  activeMood: MusicMood | null;
  setActiveMood: (mood: MusicMood | null) => void;

  // Mini Player
  activeTrack: MusicTrack | null;
  isPlaying: boolean;
  setActiveTrack: (track: MusicTrack | null) => void;
  setIsPlaying: (val: boolean) => void;
}

// ─────────────────────────────────────────────
// YARDIMCI FONKSİYONLAR
// ─────────────────────────────────────────────

const generateId = () => Math.random().toString(36).substr(2, 9);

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

/** İki DNA'yı ağırlıklı ortalama ile birleştirir (koleksiyon DNA hesaplama) */
function averageDNA(dnas: MusicDNA[]): MusicDNA | null {
  if (dnas.length === 0) return null;

  const count = dnas.length;
  const energy = dnas.reduce((s, d) => s + d.energy, 0) / count;
  const mood = dnas.reduce((s, d) => s + d.mood, 0) / count;
  const complexity = dnas.reduce((s, d) => s + d.complexity, 0) / count;
  const confidence = dnas.reduce((s, d) => s + d.confidence, 0) / count;

  // Tag'leri frekansa göre sırala, en yaygın olanları al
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
    energy: Math.round(energy * 10) / 10,
    mood: Math.round(mood * 10) / 10,
    complexity: Math.round(complexity * 10) / 10,
    atmosphere: topTags("atmosphere"),
    instruments: topTags("instruments"),
    theme: topTags("theme"),
    vocal: mostCommon("vocal"),
    tempo: mostCommon("tempo"),
    texture: mostCommon("texture"),
    production: mostCommon("production"),
    culturalRoot: mostCommon("culturalRoot"),
    confidence: Math.round(confidence * 100) / 100,
  };
}

// ─────────────────────────────────────────────
// STORE
// ─────────────────────────────────────────────

export const useMusicStore = create<MusicState>()(
  persist(
    (set, get) => ({
      // ── Spotify ──
      spotifyConnected: false,
      spotifyUser: null,
      currentVibe: null,
      setSpotifyConnected: (user) => set({ spotifyConnected: true, spotifyUser: user }),
      clearSpotifyConnection: () => set({ spotifyConnected: false, spotifyUser: null, currentVibe: null }),
      setCurrentVibe: (vibe) => set({ currentVibe: vibe }),

      // ── Profil ──
      tasteProfile: defaultProfile,

      updateTasteProfile: (updates) =>
        set((state) => ({
          tasteProfile: { ...state.tasteProfile, ...updates, lastUpdatedAt: new Date().toISOString() },
        })),

      addFavoriteArtist: (artist) =>
        set((state) => {
          if (state.tasteProfile.favoriteArtists.some((a) => a.id === artist.id)) return state;
          return {
            tasteProfile: {
              ...state.tasteProfile,
              favoriteArtists: [...state.tasteProfile.favoriteArtists, artist],
              lastUpdatedAt: new Date().toISOString(),
            },
          };
        }),

      removeFavoriteArtist: (artistId) =>
        set((state) => ({
          tasteProfile: {
            ...state.tasteProfile,
            favoriteArtists: state.tasteProfile.favoriteArtists.filter((a) => a.id !== artistId),
            lastUpdatedAt: new Date().toISOString(),
          },
        })),

      addFavoriteGenre: (genre) =>
        set((state) => {
          if (state.tasteProfile.favoriteGenres.includes(genre)) return state;
          return {
            tasteProfile: {
              ...state.tasteProfile,
              favoriteGenres: [...state.tasteProfile.favoriteGenres, genre],
              lastUpdatedAt: new Date().toISOString(),
            },
          };
        }),

      removeFavoriteGenre: (genre) =>
        set((state) => ({
          tasteProfile: {
            ...state.tasteProfile,
            favoriteGenres: state.tasteProfile.favoriteGenres.filter((g) => g !== genre),
            lastUpdatedAt: new Date().toISOString(),
          },
        })),

      addDislikedGenre: (genre) =>
        set((state) => {
          if (state.tasteProfile.dislikedGenres.includes(genre)) return state;
          return {
            tasteProfile: {
              ...state.tasteProfile,
              dislikedGenres: [...state.tasteProfile.dislikedGenres, genre],
              lastUpdatedAt: new Date().toISOString(),
            },
          };
        }),

      removeDislikedGenre: (genre) =>
        set((state) => ({
          tasteProfile: {
            ...state.tasteProfile,
            dislikedGenres: state.tasteProfile.dislikedGenres.filter((g) => g !== genre),
            lastUpdatedAt: new Date().toISOString(),
          },
        })),

      completeOnboarding: () =>
        set((state) => ({
          tasteProfile: { ...state.tasteProfile, onboardingCompleted: true, lastUpdatedAt: new Date().toISOString() },
        })),

      resetProfile: () =>
        set({
          tasteProfile: { ...defaultProfile, profileCreatedAt: new Date().toISOString(), lastUpdatedAt: new Date().toISOString() },
          musicCollection: [],
          listenHistory: [],
          currentRecommendations: null,
          activeMood: null,
          activeTrack: null,
          isPlaying: false,
          collections: [],
          trackLibrary: {},
          activeCollectionId: null,
        }),

      // ── Track Kütüphanesi ──
      trackLibrary: {},

      upsertTrack: (track) =>
        set((state) => ({
          trackLibrary: { ...state.trackLibrary, [track.id]: track },
        })),

      updateTrackDNA: (trackId, dna) =>
        set((state) => {
          const existing = state.trackLibrary[trackId];
          if (!existing) return state;
          return {
            trackLibrary: {
              ...state.trackLibrary,
              [trackId]: { ...existing, dna, dnaAnalyzedAt: new Date().toISOString() },
            },
          };
        }),

      getTrack: (trackId) => get().trackLibrary[trackId],

      // ── Koleksiyonlar ──
      collections: [],
      activeCollectionId: null,
      setActiveCollectionId: (id) => set({ activeCollectionId: id }),

      createCollection: (data) => {
        const id = generateId();
        set((state) => ({
          collections: [
            ...state.collections,
            {
              id,
              name: data.name,
              context: data.context,
              customContextLabel: data.customContextLabel,
              description: data.description,
              dna: null,
              trackIds: [],
              createdAt: new Date().toISOString(),
              coverArtUrl: undefined,
            },
          ],
        }));
        return id;
      },

      updateCollection: (id, updates) =>
        set((state) => ({
          collections: state.collections.map((c) =>
            c.id === id ? { ...c, ...updates } : c
          ),
        })),

      deleteCollection: (id) =>
        set((state) => ({
          collections: state.collections.filter((c) => c.id !== id),
          activeCollectionId: state.activeCollectionId === id ? null : state.activeCollectionId,
        })),

      addTrackToCollection: (collectionId, track) =>
        set((state) => {
          const collection = state.collections.find((c) => c.id === collectionId);
          if (!collection) return state;
          if (collection.trackIds.includes(track.id)) return state;

          const newTrackIds = [...collection.trackIds, track.id];

          // Track'i kütüphaneye kaydet
          const updatedLibrary = { ...state.trackLibrary, [track.id]: track };

          // Koleksiyon kapak fotoğrafını ilk şarkıdan al
          const coverArtUrl = collection.coverArtUrl || track.albumArtUrl;

          const updatedCollections = state.collections.map((c) =>
            c.id === collectionId ? { ...c, trackIds: newTrackIds, coverArtUrl } : c
          );

          return { collections: updatedCollections, trackLibrary: updatedLibrary };
        }),

      removeTrackFromCollection: (collectionId, trackId) =>
        set((state) => ({
          collections: state.collections.map((c) =>
            c.id === collectionId
              ? { ...c, trackIds: c.trackIds.filter((id) => id !== trackId) }
              : c
          ),
        })),

      recomputeCollectionDNA: (collectionId) =>
        set((state) => {
          const collection = state.collections.find((c) => c.id === collectionId);
          if (!collection) return state;

          const dnas = collection.trackIds
            .map((id) => state.trackLibrary[id]?.dna)
            .filter((dna): dna is MusicDNA => !!dna);

          const avgDNA = averageDNA(dnas);

          return {
            collections: state.collections.map((c) =>
              c.id === collectionId ? { ...c, dna: avgDNA } : c
            ),
          };
        }),

      setCollectionLastPlayed: (collectionId) =>
        set((state) => ({
          collections: state.collections.map((c) =>
            c.id === collectionId ? { ...c, lastPlayedAt: new Date().toISOString() } : c
          ),
        })),

      isTrackInCollection: (collectionId, trackId) => {
        const collection = get().collections.find((c) => c.id === collectionId);
        return collection?.trackIds.includes(trackId) ?? false;
      },

      // ── Genel Koleksiyon (Faz 1 uyumluluğu) ──
      musicCollection: [],

      addToCollection: (track) =>
        set((state) => {
          if (state.musicCollection.some((t) => t.id === track.id)) return state;
          const trimmed = state.musicCollection.length >= 500
            ? state.musicCollection.slice(0, 499)
            : state.musicCollection;
          return {
            musicCollection: [track, ...trimmed],
            trackLibrary: { ...state.trackLibrary, [track.id]: track },
            tasteProfile: {
              ...state.tasteProfile,
              interactionCount: state.tasteProfile.interactionCount + 1,
              lastUpdatedAt: new Date().toISOString(),
            },
          };
        }),

      removeFromCollection: (trackId) =>
        set((state) => ({
          musicCollection: state.musicCollection.filter((t) => t.id !== trackId),
        })),

      isInCollection: (trackId) =>
        get().musicCollection.some((t) => t.id === trackId),

      // ── Dinleme Geçmişi ──
      listenHistory: [],

      addListenEvent: (event) =>
        set((state) => {
          const newEvent: ListenEvent = { ...event, timestamp: new Date().toISOString() };
          const trimmed = state.listenHistory.length >= 200
            ? state.listenHistory.slice(0, 199)
            : state.listenHistory;
          return {
            listenHistory: [newEvent, ...trimmed],
            tasteProfile: {
              ...state.tasteProfile,
              interactionCount: state.tasteProfile.interactionCount + 1,
              lastUpdatedAt: new Date().toISOString(),
            },
          };
        }),

      // ── Öneriler ──
      currentRecommendations: null,
      isLoadingRecommendations: false,
      recommendationError: null,

      setRecommendations: (rec) => set({ currentRecommendations: rec, recommendationError: null }),
      setLoadingRecommendations: (val) => set({ isLoadingRecommendations: val }),
      setRecommendationError: (err) => set({ recommendationError: err, isLoadingRecommendations: false }),
      invalidateRecommendations: () => set({ currentRecommendations: null }),

      // ── DNA Analiz Durumu ──
      analyzingTrackId: null,
      setAnalyzingTrackId: (id) => set({ analyzingTrackId: id }),

      // ── Ruh Hali ──
      activeMood: null,
      setActiveMood: (mood) => set({ activeMood: mood }),

      // ── Mini Player ──
      activeTrack: null,
      isPlaying: false,
      setActiveTrack: (track) => set({ activeTrack: track, isPlaying: !!track }),
      setIsPlaying: (val) => set({ isPlaying: val }),
    }),
    {
      name: "kozmos-music",
      partialize: (state) => {
        // Session'a özgü state'leri persist etme
        const {
          isLoadingRecommendations,
          recommendationError,
          activeTrack,
          isPlaying,
          analyzingTrackId,
          currentVibe,
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          ...rest
        } = state;
        void isLoadingRecommendations;
        void recommendationError;
        void activeTrack;
        void isPlaying;
        void analyzingTrackId;
        void currentVibe;
        return rest;
      },
    }
  )
);
