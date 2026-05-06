"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

function uuidv4(): string {
  return crypto.randomUUID();
}

export interface BookDNA {
  pacing: number;       // 0-10: okuma akışı/temposu
  mood: number;         // 0-10: duygusal ton
  complexity: number;   // 0-10: anlatı karmaşıklığı
  prose: number;        // 0-10: yazı stili (düz=1-3, dengeli=4-6, edebi=7-10)
  themes: string[];     // ["Kimlik Arayışı", "Savaş", "Aşk"]
  genres: string[];     // ["Distopya", "Klasik Edebiyat"]
  atmosphere: string[]; // ["Gotik", "Melankolik", "Felsefi"]
}

export interface BookItem {
  id: string;
  googleBooksId: string;
  title: string;
  author: string;
  coverUrl: string;
  year: string;
  overview: string;
  status: "backlog" | "in_progress" | "completed";
  rating?: number; // 1-5
  dna?: BookDNA;
}

export interface DiscoverBookItem {
  googleBooksId: string;
  title: string;
  author: string;
  coverUrl: string;
  year: string;
  overview: string;
  reason: string;
}

interface BookState {
  bookLibrary: BookItem[];
  userBookDNA: BookDNA | null;
  discoverQueue: DiscoverBookItem[];

  addBook: (book: Omit<BookItem, "id">) => void;
  removeBook: (id: string) => void;
  updateBookStatus: (id: string, status: BookItem["status"]) => void;
  rateBook: (id: string, rating: number) => void;

  analyzeBookDNA: (id: string, googleBooksId: string, title: string, author: string) => Promise<{ success: boolean; error?: string }>;
  recomputeUserDNA: () => void;

  setDiscoverQueue: (queue: DiscoverBookItem[]) => void;
  removeFromDiscoverQueue: (googleBooksId: string) => void;
  addFromDiscover: (item: DiscoverBookItem) => void;
}

function averageNumbers(values: number[]): number {
  if (values.length === 0) return 5;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10;
}

function mostFrequent(arrays: string[][]): string[] {
  const freq: Record<string, number> = {};
  for (const arr of arrays) {
    for (const val of arr) {
      freq[val] = (freq[val] || 0) + 1;
    }
  }
  return Object.entries(freq)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([val]) => val);
}

export const useBookStore = create<BookState>()(
  persist(
    (set, get) => ({
      bookLibrary: [],
      userBookDNA: null,
      discoverQueue: [],

      addBook: (book) => {
        const exists = get().bookLibrary.some((b) => b.googleBooksId === book.googleBooksId);
        if (exists) return;
        set((state) => ({
          bookLibrary: [{ ...book, id: uuidv4() }, ...state.bookLibrary],
        }));
      },

      removeBook: (id) => {
        set((state) => ({
          bookLibrary: state.bookLibrary.filter((b) => b.id !== id),
        }));
        get().recomputeUserDNA();
      },

      updateBookStatus: (id, status) => {
        set((state) => ({
          bookLibrary: state.bookLibrary.map((b) =>
            b.id === id ? { ...b, status } : b
          ),
        }));
      },

      rateBook: (id, rating) => {
        set((state) => ({
          bookLibrary: state.bookLibrary.map((b) =>
            b.id === id ? { ...b, rating } : b
          ),
        }));
        get().recomputeUserDNA();
      },

      analyzeBookDNA: async (id, googleBooksId, title, author) => {
        try {
          const res = await fetch("/api/books/analyze-dna", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ googleBooksId, title, author }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            return { success: false, error: err.error || "DNA analizi başarısız." };
          }
          const { dna } = await res.json();
          set((state) => ({
            bookLibrary: state.bookLibrary.map((b) =>
              b.id === id ? { ...b, dna } : b
            ),
          }));
          get().recomputeUserDNA();
          return { success: true };
        } catch {
          return { success: false, error: "Bağlantı hatası." };
        }
      },

      recomputeUserDNA: () => {
        const rated = get().bookLibrary.filter(
          (b) => b.status === "completed" && (b.rating ?? 0) >= 4 && b.dna
        );
        if (rated.length === 0) {
          set({ userBookDNA: null });
          return;
        }
        const dnas = rated.map((b) => b.dna!);
        const dna: BookDNA = {
          pacing: averageNumbers(dnas.map((d) => d.pacing)),
          mood: averageNumbers(dnas.map((d) => d.mood)),
          complexity: averageNumbers(dnas.map((d) => d.complexity)),
          prose: averageNumbers(dnas.map((d) => d.prose)),
          themes: mostFrequent(dnas.map((d) => d.themes)),
          genres: mostFrequent(dnas.map((d) => d.genres)),
          atmosphere: mostFrequent(dnas.map((d) => d.atmosphere)),
        };
        set({ userBookDNA: dna });
      },

      setDiscoverQueue: (queue) => set({ discoverQueue: queue }),

      removeFromDiscoverQueue: (googleBooksId) => {
        set((state) => ({
          discoverQueue: state.discoverQueue.filter((b) => b.googleBooksId !== googleBooksId),
        }));
      },

      addFromDiscover: (item) => {
        const book: Omit<BookItem, "id"> = {
          googleBooksId: item.googleBooksId,
          title: item.title,
          author: item.author,
          coverUrl: item.coverUrl,
          year: item.year,
          overview: item.overview,
          status: "backlog",
        };
        get().addBook(book);
        get().removeFromDiscoverQueue(item.googleBooksId);
      },
    }),
    {
      name: "kozmos-books",
      partialize: (state) => ({
        bookLibrary: state.bookLibrary,
        userBookDNA: state.userBookDNA,
        discoverQueue: state.discoverQueue,
      }),
    }
  )
);
