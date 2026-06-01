import { create } from "zustand";
import type { DiscoverMovieItem } from "@/store/useMovieStore";
import type { DiscoverSeriesItem } from "@/store/useSeriesStore";

/**
 * KeşfetCache — KeywordsTab ve AIDirectTab arama sonuçları için tab dışı persistence.
 *
 * Problem: KeywordsTab/AIDirectTab local useState kullanıyor; küratör sekmesini değiştirince
 * component unmount oluyor, kullanıcı geri döndüğünde sonuçlar/prompt kayboluyor.
 *
 * Çözüm: Zustand singleton store — scope bazlı (movies/series) state tutulur, component
 * mount'tan bağımsız yaşar. Sayfa yenilenince sıfırlanır (persist edilmiyor — kullanıcı
 * intent'i değişebilir).
 */

type Scope = "movies" | "series";

type DiscoverItem = DiscoverMovieItem | DiscoverSeriesItem;

interface AIResultItem {
  tmdbId: number;
  title: string;
  posterUrl: string;
  year: string;
  overview: string;
  reason: string;
  vote_average: number;
  vote_count: number;
  /** Faz 2: DNA-tabanlı uyum (DNA cache'te varsa). */
  compatibility?: number;
}

interface KeywordsScopeState {
  selectedThemes: string[];
  results: DiscoverItem[];
  error: string | null;
}

interface AIScopeState {
  prompt: string;
  defaultPrompt: string;
  promptDirty: boolean;
  deepMode: boolean;
  results: AIResultItem[];
  error: string | null;
}

const emptyKw = (): KeywordsScopeState => ({
  selectedThemes: [],
  results: [],
  error: null,
});

const emptyAI = (): AIScopeState => ({
  prompt: "",
  defaultPrompt: "",
  promptDirty: false,
  deepMode: false,
  results: [],
  error: null,
});

interface DiscoverCacheStore {
  keywords: Record<Scope, KeywordsScopeState>;
  ai: Record<Scope, AIScopeState>;

  setKeywords: (scope: Scope, patch: Partial<KeywordsScopeState>) => void;
  resetKeywords: (scope: Scope) => void;

  setAI: (scope: Scope, patch: Partial<AIScopeState>) => void;
  resetAI: (scope: Scope) => void;
}

export const useDiscoverCacheStore = create<DiscoverCacheStore>((set) => ({
  keywords: { movies: emptyKw(), series: emptyKw() },
  ai: { movies: emptyAI(), series: emptyAI() },

  setKeywords: (scope, patch) =>
    set((state) => ({
      keywords: {
        ...state.keywords,
        [scope]: { ...state.keywords[scope], ...patch },
      },
    })),

  resetKeywords: (scope) =>
    set((state) => ({
      keywords: { ...state.keywords, [scope]: emptyKw() },
    })),

  setAI: (scope, patch) =>
    set((state) => ({
      ai: {
        ...state.ai,
        [scope]: { ...state.ai[scope], ...patch },
      },
    })),

  resetAI: (scope) =>
    set((state) => ({
      ai: { ...state.ai, [scope]: emptyAI() },
    })),
}));

export type { DiscoverItem, AIResultItem, KeywordsScopeState, AIScopeState };
