"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { getSupabaseClient } from "@/lib/supabase";
import { logTelemetry } from "@/lib/telemetryClient";

function uuidv4(): string {
  return crypto.randomUUID();
}

export interface BookDNA {
  pacing: number;
  mood: number;
  complexity: number;
  prose: number;
  themes: string[];
  genres: string[];
  atmosphere: string[];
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
  rating?: number;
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
  isHydrated: boolean;

  loadFromSupabase: (userId: string) => Promise<void>;
  resetForNewUser: () => void;

  addBook: (book: Omit<BookItem, "id">) => Promise<void>;
  removeBook: (id: string) => Promise<void>;
  updateBookStatus: (id: string, status: BookItem["status"]) => Promise<void>;
  rateBook: (id: string, rating: number) => Promise<void>;

  analyzeBookDNA: (
    id: string,
    googleBooksId: string,
    title: string,
    author: string
  ) => Promise<{ success: boolean; error?: string }>;
  recomputeUserDNA: () => void;

  setDiscoverQueue: (queue: DiscoverBookItem[]) => void;
  removeFromDiscoverQueue: (googleBooksId: string) => void;
  addFromDiscover: (item: DiscoverBookItem) => Promise<void>;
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

function rowToBook(row: Record<string, unknown>): BookItem {
  return {
    id: row.id as string,
    googleBooksId: row.google_books_id as string,
    title: row.title as string,
    author: (row.author as string) ?? "",
    coverUrl: (row.cover_url as string) ?? "",
    year: (row.year as string) ?? "",
    overview: (row.overview as string) ?? "",
    status: (row.status as BookItem["status"]) ?? "backlog",
    rating: row.rating != null ? (row.rating as number) : undefined,
    dna: row.dna != null ? (row.dna as BookDNA) : undefined,
  };
}

export const useBookStore = create<BookState>()(
  persist(
    (set, get) => ({
  bookLibrary: [],
  userBookDNA: null,
  discoverQueue: [],
  isHydrated: false,

  resetForNewUser: () => {
    set({
      bookLibrary: [],
      userBookDNA: null,
      discoverQueue: [],
      isHydrated: false,
    });
  },

  loadFromSupabase: async (userId) => {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from("books")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[useBookStore] loadFromSupabase hatası:", error.message);
      set({ isHydrated: true });
      return;
    }

    if (!data?.length) {
      set({ isHydrated: true });
      const local = get().bookLibrary;
      if (local.length > 0) {
        local.forEach((b) => {
          supabase.from("books").upsert({
            id: b.id, user_id: userId, google_books_id: b.googleBooksId,
            title: b.title, author: b.author, cover_url: b.coverUrl,
            year: b.year, overview: b.overview, status: b.status,
            rating: b.rating ?? null, dna: b.dna ?? null,
          }).then(undefined, () => {});
        });
      }
      return;
    }

    const books = data.map(rowToBook);
    set({ bookLibrary: books, isHydrated: true });
    get().recomputeUserDNA();
  },

  addBook: async (book) => {
    const exists = get().bookLibrary.some((b) => b.googleBooksId === book.googleBooksId);
    if (exists) return;

    const newBook: BookItem = { ...book, id: uuidv4() };
    set((state) => ({ bookLibrary: [newBook, ...state.bookLibrary] }));

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("books")
      .upsert({
        id: newBook.id,
        user_id: session.user.id,
        google_books_id: book.googleBooksId,
        title: book.title,
        author: book.author,
        cover_url: book.coverUrl,
        year: book.year,
        overview: book.overview,
        status: book.status,
        rating: book.rating ?? null,
        dna: book.dna ?? null,
      })
      .then(undefined, () => console.error("[useBookStore] addBook sync hatası:"));
  },

  removeBook: async (id) => {
    set((state) => ({ bookLibrary: state.bookLibrary.filter((b) => b.id !== id) }));
    get().recomputeUserDNA();

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("books")
      .delete()
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useBookStore] removeBook sync hatası:"));
  },

  updateBookStatus: async (id, status) => {
    set((state) => ({
      bookLibrary: state.bookLibrary.map((b) => (b.id === id ? { ...b, status } : b)),
    }));

    // Telemetri: completed → saved
    if (status === "completed") {
      const book = get().bookLibrary.find((b) => b.id === id);
      if (book) {
        void logTelemetry({ scope: "book", extId: book.googleBooksId, action: "saved" });
      }
    }

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("books")
      .update({ status })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useBookStore] updateStatus sync hatası:"));
  },

  rateBook: async (id, rating) => {
    set((state) => ({
      bookLibrary: state.bookLibrary.map((b) => (b.id === id ? { ...b, rating } : b)),
    }));
    get().recomputeUserDNA();

    // Telemetri: her rating → clicked; 8+ → loved
    const book = get().bookLibrary.find((b) => b.id === id);
    if (book) {
      void logTelemetry({ scope: "book", extId: book.googleBooksId, action: "clicked", metadata: { rating } });
      if (rating >= 8) {
        void logTelemetry({ scope: "book", extId: book.googleBooksId, action: "loved", metadata: { rating } });
      }
    }

    const supabase = getSupabaseClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) return;

    await supabase
      .from("books")
      .update({ rating })
      .eq("id", id)
      .eq("user_id", session.user.id)
      .then(undefined, () => console.error("[useBookStore] rateBook sync hatası:"));
  },

  analyzeBookDNA: async (id, googleBooksId, title, author) => {
    const supabase = getSupabaseClient();

    const { data: cached } = await supabase
      .from("dna_profiles")
      .select("dna")
      .eq("media_type", "book")
      .eq("external_id", googleBooksId)
      .maybeSingle();

    if (cached?.dna) {
      const dna = cached.dna as BookDNA;
      set((state) => ({
        bookLibrary: state.bookLibrary.map((b) => (b.id === id ? { ...b, dna } : b)),
      }));
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        supabase.from("books").update({ dna }).eq("id", id).eq("user_id", session.user.id)
          .then(() => {});
      }
      get().recomputeUserDNA();
      return { success: true };
    }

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
        bookLibrary: state.bookLibrary.map((b) => (b.id === id ? { ...b, dna } : b)),
      }));

      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user) {
        Promise.all([
          supabase.from("dna_profiles").upsert({
            media_type: "book",
            external_id: googleBooksId,
            dna,
          }),
          supabase.from("books").update({ dna }).eq("id", id).eq("user_id", session.user.id),
        ]).catch(() => {});
      }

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

  addFromDiscover: async (item) => {
    const book: Omit<BookItem, "id"> = {
      googleBooksId: item.googleBooksId,
      title: item.title,
      author: item.author,
      coverUrl: item.coverUrl,
      year: item.year,
      overview: item.overview,
      status: "backlog",
    };
    await get().addBook(book);
    get().removeFromDiscoverQueue(item.googleBooksId);
  },
    }),
    {
      name: "kozmos-books",
      partialize: (state) => ({
        bookLibrary: state.bookLibrary,
        userBookDNA: state.userBookDNA,
      }),
    }
  )
);
