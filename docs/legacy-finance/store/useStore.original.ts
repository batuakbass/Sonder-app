"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { locales, type Language, type Locale } from "./locales";
import { getSupabaseClient } from "@/lib/supabase";

export type TransactionType = "income" | "expense";

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  mainCategory: string;
  subCategory?: string;
  note?: string;
  date: string;
  balanceAfter: number;
}

export interface Goal {
  id: string;
  title: string;
  targetAmount: number;
  isClaimed: boolean;
}

export type InvestmentType = "gold" | "silver" | "stock" | "crypto" | "forex" | "other";

export interface Investment {
  id: string;
  type: InvestmentType;
  symbol: string;
  amount: number;
  avgBuyPrice: number;
  currentPrice: number;
}

export interface Note {
  id: string;
  type: "note" | "task";
  title: string;
  content: string;
  category: string;
  isPinned: boolean;
  isCompleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FocusSession {
  id: string;
  taskId?: string;
  taskTitle?: string;
  category?: FocusTask["category"];
  durationMinutes: number;
  date: string;
}

export interface FocusTask {
  id: string;
  title: string;
  category: "Ders" | "Proje" | "Kitap" | "Kodlama" | "Diğer";
  isCompleted: boolean;
}

export interface CuratorItem {
  id: string;
  title: string;
  category: "Film" | "Dizi" | "Kitap" | "Belgesel" | "Podcast" | "Diğer";
  status: "backlog" | "in_progress" | "completed";
  rating?: number;
  posterUrl?: string;
  year?: string;
  director?: string;
  overview?: string;
  createdAt: string;
}

interface AppState {
  // Supabase sync
  userId: string | null;
  isHydrated: boolean;
  loadFromSupabase: (userId: string) => Promise<void>;
  /** Farklı kullanıcıya geçişte user-scoped state'i temizler (dil dahil UI tercihleri korunur). */
  resetForNewUser: () => void;

  // i18n
  language: Language;
  t: Locale;
  setLanguage: (lang: Language) => void;

  // Super App Navigation
  activeModule: "ledger" | "focus" | "vault" | "curator";
  setActiveModule: (module: "ledger" | "focus" | "vault" | "curator") => void;
  activeLedgerTab: "journal" | "analysis" | "goals" | "investments";
  setActiveLedgerTab: (tab: "journal" | "analysis" | "goals" | "investments") => void;

  // Global Modals
  isEntryModalOpen: boolean;
  setIsEntryModalOpen: (val: boolean) => void;
  isGoalModalOpen: boolean;
  setIsGoalModalOpen: (val: boolean) => void;
  isInvestmentModalOpen: boolean;
  setIsInvestmentModalOpen: (val: boolean) => void;
  isNoteModalOpen: boolean;
  setIsNoteModalOpen: (val: boolean) => void;

  // Wealth
  cashBalance: number;
  monthlyLimit: number;
  updateMonthlyLimit: (newLimit: number) => void;

  getTotalWealth: () => number;
  getInvestmentValue: () => number;

  // Transactions
  transactions: Transaction[];
  addIncome: (amount: number, note?: string) => void;
  addExpense: (amount: number, mainCategory: string, subCategory?: string, note?: string) => void;

  // Categories
  mainCategories: string[];
  subCategories: string[];
  addMainCategory: (cat: string) => void;
  removeMainCategory: (cat: string) => void;
  addSubCategory: (cat: string) => void;
  removeSubCategory: (cat: string) => void;

  // Goals
  goals: Goal[];
  addGoal: (title: string, targetAmount: number) => void;
  reorderGoals: (startIndex: number, endIndex: number) => void;
  claimTopGoal: () => void;

  // Investments
  investments: Investment[];
  addInvestment: (type: InvestmentType, symbol: string, amount: number, avgBuyPrice: number, currentPrice: number) => void;
  updateInvestmentPrice: (id: string, newPrice: number) => void;
  updateInvestmentAmount: (id: string, newAmount: number) => void;
  removeInvestment: (id: string) => void;

  // Vault — Notes
  notes: Note[];
  vaultCategories: string[];
  activeVaultCategory: string;
  setActiveVaultCategory: (cat: string) => void;
  addNote: (title: string, content: string, category: string, type?: "note" | "task") => void;
  updateNote: (id: string, updates: Partial<Pick<Note, "title" | "content" | "category" | "type">>) => void;
  toggleNotePin: (id: string) => void;
  toggleTaskCompletion: (id: string) => void;
  removeNote: (id: string) => void;
  addVaultCategory: (cat: string) => void;
  removeVaultCategory: (cat: string) => void;
  editingNoteId: string | null;
  setEditingNoteId: (id: string | null) => void;

  // Focus
  focusSessions: FocusSession[];
  addFocusSession: (durationMinutes: number, task?: FocusTask) => void;

  focusTasks: FocusTask[];
  addFocusTask: (title: string, category: FocusTask["category"]) => void;
  toggleFocusTask: (id: string) => void;
  removeFocusTask: (id: string) => void;

  activeTimerMode: "timer" | "stopwatch";
  setActiveTimerMode: (mode: "timer" | "stopwatch") => void;

  // Curator
  activeCuratorTab: "movies" | "series" | "books" | "music";
  setActiveCuratorTab: (tab: "movies" | "series" | "books" | "music") => void;

  curatorItems: CuratorItem[];
  addCuratorItem: (itemData: Omit<CuratorItem, "id" | "createdAt">) => void;
  updateCuratorItemStatus: (id: string, status: CuratorItem["status"]) => void;
  rateCuratorItem: (id: string, rating: number) => void;
  removeCuratorItem: (id: string) => void;
}

const generateId = () => crypto.randomUUID();

// ── Supabase helpers ─────────────────────────────────────────────────────────

async function syncPrefs(
  userId: string,
  patch: Partial<{
    cash_balance: number;
    monthly_limit: number;
    language: string;
    main_categories: string[];
    sub_categories: string[];
    vault_categories: string[];
  }>
) {
  const sb = getSupabaseClient();
  await sb
    .from("user_preferences")
    .upsert({ user_id: userId, ...patch }, { onConflict: "user_id" });
}

// ─────────────────────────────────────────────────────────────────────────────

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
  // Supabase sync
  userId: null,
  isHydrated: false,

  resetForNewUser: () => {
    // Sadece user-scoped veriler. UI tercihleri (language, activeModule vb.) korunur.
    set({
      userId: null,
      isHydrated: false,
      cashBalance: 0,
      monthlyLimit: 0,
      transactions: [],
      goals: [],
      investments: [],
      notes: [],
      vaultCategories: [],
      focusSessions: [],
      focusTasks: [],
      curatorItems: [],
    });
  },

  loadFromSupabase: async (userId: string) => {
    const sb = getSupabaseClient();
    set({ userId });

    const [
      { data: prefs },
      { data: txRows },
      { data: goalRows },
      { data: invRows },
      { data: noteRows },
      { data: fsessRows },
      { data: ftaskRows },
    ] = await Promise.all([
      sb.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
      sb.from("transactions").select("*").eq("user_id", userId).order("date", { ascending: false }),
      sb.from("goals").select("*").eq("user_id", userId).order("sort_order"),
      sb.from("investments").select("*").eq("user_id", userId),
      sb.from("notes").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
      sb.from("focus_sessions").select("*").eq("user_id", userId).order("date", { ascending: false }),
      sb.from("focus_tasks").select("*").eq("user_id", userId).order("sort_order"),
    ]);

    const patch: Partial<AppState> = { isHydrated: true };

    if (prefs) {
      patch.cashBalance = Number(prefs.cash_balance);
      patch.monthlyLimit = Number(prefs.monthly_limit);
      patch.language = prefs.language as Language;
      patch.t = locales[prefs.language as Language] ?? locales["tr"];
      patch.mainCategories = prefs.main_categories as string[];
      patch.subCategories = prefs.sub_categories as string[];
      patch.vaultCategories = prefs.vault_categories as string[];
    }

    if (txRows?.length) {
      patch.transactions = txRows.map((r: Record<string, unknown>) => ({
        id: r.id,
        type: r.type as TransactionType,
        amount: Number(r.amount),
        mainCategory: r.main_category,
        subCategory: r.sub_category ?? undefined,
        note: r.note ?? undefined,
        date: r.date,
        balanceAfter: Number(r.balance_after),
      }));
    }

    if (goalRows?.length) {
      patch.goals = goalRows.map((r: Record<string, unknown>) => ({
        id: r.id,
        title: r.title,
        targetAmount: Number(r.target_amount),
        isClaimed: r.is_claimed,
      }));
    }

    if (invRows?.length) {
      patch.investments = invRows.map((r: Record<string, unknown>) => ({
        id: r.id,
        type: r.type as InvestmentType,
        symbol: r.symbol,
        amount: Number(r.amount),
        avgBuyPrice: Number(r.avg_buy_price),
        currentPrice: Number(r.current_price),
      }));
    }

    if (noteRows?.length) {
      patch.notes = noteRows.map((r: Record<string, unknown>) => ({
        id: r.id,
        type: r.type as "note" | "task",
        title: r.title,
        content: r.content,
        category: r.category,
        isPinned: r.is_pinned,
        isCompleted: r.is_completed,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      }));
    }

    if (fsessRows?.length) {
      patch.focusSessions = fsessRows.map((r: Record<string, unknown>) => ({
        id: r.id,
        taskId: r.task_id ?? undefined,
        taskTitle: r.task_title ?? undefined,
        category: r.category ?? undefined,
        durationMinutes: r.duration_minutes,
        date: r.date,
      }));
    }

    if (ftaskRows?.length) {
      patch.focusTasks = ftaskRows.map((r: Record<string, unknown>) => ({
        id: r.id,
        title: r.title,
        category: r.category as FocusTask["category"],
        isCompleted: r.is_completed,
      }));
    }

    set(patch);
  },

  // i18n
  language: "tr",
  t: locales["tr"],
  setLanguage: (lang) => {
    set({ language: lang, t: locales[lang] });
    const { userId } = get();
    if (userId) syncPrefs(userId, { language: lang });
  },

  // Navigation
  activeModule: "ledger",
  setActiveModule: (module) => set({ activeModule: module }),
  activeLedgerTab: "journal",
  setActiveLedgerTab: (tab) => set({ activeLedgerTab: tab }),

  isEntryModalOpen: false,
  setIsEntryModalOpen: (val) => set({ isEntryModalOpen: val }),
  isGoalModalOpen: false,
  setIsGoalModalOpen: (val) => set({ isGoalModalOpen: val }),
  isInvestmentModalOpen: false,
  setIsInvestmentModalOpen: (val) => set({ isInvestmentModalOpen: val }),
  isNoteModalOpen: false,
  setIsNoteModalOpen: (val) => set({ isNoteModalOpen: val }),

  cashBalance: 0,
  monthlyLimit: 5000,
  updateMonthlyLimit: (newLimit) => {
    set({ monthlyLimit: newLimit });
    const { userId } = get();
    if (userId) syncPrefs(userId, { monthly_limit: newLimit });
  },

  getInvestmentValue: () => {
    const state = get();
    return state.investments.reduce((sum, inv) => sum + inv.amount * inv.currentPrice, 0);
  },
  getTotalWealth: () => {
    const state = get();
    return state.cashBalance + state.investments.reduce((sum, inv) => sum + inv.amount * inv.currentPrice, 0);
  },

  transactions: [],

  addIncome: (amount, note) => {
    const state = get();
    const newCash = state.cashBalance + amount;
    const tx: Transaction = {
      id: generateId(),
      type: "income",
      amount,
      mainCategory: "Gelir",
      note,
      date: new Date().toISOString(),
      balanceAfter: newCash,
    };
    set({ cashBalance: newCash, transactions: [tx, ...state.transactions] });

    const { userId } = get();
    if (!userId) return;
    const sb = getSupabaseClient();
    Promise.all([
      sb.from("transactions").insert({
        id: tx.id, user_id: userId, type: tx.type, amount: tx.amount,
        main_category: tx.mainCategory, note: tx.note, date: tx.date,
        balance_after: newCash,
      }),
      syncPrefs(userId, { cash_balance: newCash }),
    ]);
  },

  addExpense: (amount, mainCategory, subCategory, note) => {
    const state = get();
    const newCash = state.cashBalance - amount;
    const tx: Transaction = {
      id: generateId(),
      type: "expense",
      amount,
      mainCategory,
      subCategory,
      note,
      date: new Date().toISOString(),
      balanceAfter: newCash,
    };
    set({ cashBalance: newCash, transactions: [tx, ...state.transactions] });

    const { userId } = get();
    if (!userId) return;
    const sb = getSupabaseClient();
    Promise.all([
      sb.from("transactions").insert({
        id: tx.id, user_id: userId, type: tx.type, amount: tx.amount,
        main_category: tx.mainCategory, sub_category: tx.subCategory,
        note: tx.note, date: tx.date, balance_after: newCash,
      }),
      syncPrefs(userId, { cash_balance: newCash }),
    ]);
  },

  mainCategories: ["Yaşam", "Yemek", "Teknoloji", "Ulaşım", "Eğlence"],
  subCategories: ["Market", "Kira", "Fatura", "Kahve", "Restoran", "Online Alışveriş"],

  addMainCategory: (cat) => {
    const state = get();
    if (state.mainCategories.includes(cat)) return;
    const updated = [...state.mainCategories, cat];
    set({ mainCategories: updated });
    if (state.userId) syncPrefs(state.userId, { main_categories: updated });
  },
  removeMainCategory: (cat) => {
    const state = get();
    const updated = state.mainCategories.filter((c) => c !== cat);
    set({ mainCategories: updated });
    if (state.userId) syncPrefs(state.userId, { main_categories: updated });
  },
  addSubCategory: (cat) => {
    const state = get();
    if (state.subCategories.includes(cat)) return;
    const updated = [...state.subCategories, cat];
    set({ subCategories: updated });
    if (state.userId) syncPrefs(state.userId, { sub_categories: updated });
  },
  removeSubCategory: (cat) => {
    const state = get();
    const updated = state.subCategories.filter((c) => c !== cat);
    set({ subCategories: updated });
    if (state.userId) syncPrefs(state.userId, { sub_categories: updated });
  },

  goals: [],

  addGoal: (title, targetAmount) => {
    const state = get();
    const goal: Goal = { id: generateId(), title, targetAmount, isClaimed: false };
    const updated = [...state.goals, goal];
    set({ goals: updated });

    if (!state.userId) return;
    getSupabaseClient().from("goals").insert({
      id: goal.id, user_id: state.userId, title, target_amount: targetAmount,
      is_claimed: false, sort_order: updated.length - 1,
    });
  },

  reorderGoals: (startIndex, endIndex) => {
    const state = get();
    const newGoals = Array.from(state.goals);
    const [removed] = newGoals.splice(startIndex, 1);
    newGoals.splice(endIndex, 0, removed);
    set({ goals: newGoals });

    if (!state.userId) return;
    const sb = getSupabaseClient();
    newGoals.forEach((g, i) => sb.from("goals").update({ sort_order: i }).eq("id", g.id).eq("user_id", state.userId!));
  },

  claimTopGoal: () => {
    const state = get();
    const newGoals = [...state.goals];
    const idx = newGoals.findIndex((g) => !g.isClaimed);
    if (idx === -1) return;
    const topGoal = newGoals[idx];
    if (state.cashBalance < topGoal.targetAmount) return;

    newGoals[idx] = { ...topGoal, isClaimed: true };
    const newCash = state.cashBalance - topGoal.targetAmount;
    const tx: Transaction = {
      id: generateId(),
      type: "expense",
      amount: topGoal.targetAmount,
      mainCategory: "Hedef",
      note: topGoal.title,
      date: new Date().toISOString(),
      balanceAfter: newCash,
    };

    set({ goals: newGoals, cashBalance: newCash, transactions: [tx, ...state.transactions] });

    if (!state.userId) return;
    const sb = getSupabaseClient();
    Promise.all([
      sb.from("goals").update({ is_claimed: true }).eq("id", topGoal.id).eq("user_id", state.userId),
      sb.from("transactions").insert({
        id: tx.id, user_id: state.userId, type: tx.type, amount: tx.amount,
        main_category: tx.mainCategory, note: tx.note, date: tx.date, balance_after: newCash,
      }),
      syncPrefs(state.userId, { cash_balance: newCash }),
    ]);
  },

  investments: [],

  addInvestment: (type, symbol, amount, avgBuyPrice, currentPrice) => {
    const state = get();
    const inv: Investment = { id: generateId(), type, symbol, amount, avgBuyPrice, currentPrice };
    set({ investments: [...state.investments, inv] });

    if (!state.userId) return;
    getSupabaseClient().from("investments").insert({
      id: inv.id, user_id: state.userId, type, symbol, amount, avg_buy_price: avgBuyPrice, current_price: currentPrice,
    });
  },

  updateInvestmentPrice: (id, newPrice) => {
    const state = get();
    set({ investments: state.investments.map((inv) => inv.id === id ? { ...inv, currentPrice: newPrice } : inv) });
    if (!state.userId) return;
    getSupabaseClient().from("investments").update({ current_price: newPrice }).eq("id", id).eq("user_id", state.userId);
  },

  updateInvestmentAmount: (id, newAmount) => {
    const state = get();
    set({ investments: state.investments.map((inv) => inv.id === id ? { ...inv, amount: newAmount } : inv) });
    if (!state.userId) return;
    getSupabaseClient().from("investments").update({ amount: newAmount }).eq("id", id).eq("user_id", state.userId);
  },

  removeInvestment: (id) => {
    const state = get();
    set({ investments: state.investments.filter((inv) => inv.id !== id) });
    if (!state.userId) return;
    getSupabaseClient().from("investments").delete().eq("id", id).eq("user_id", state.userId);
  },

  // ─── VAULT ───
  notes: [],
  vaultCategories: ["Genel", "Alışveriş", "Fikirler", "Tarifler", "Proje"],
  activeVaultCategory: "Tümü",
  setActiveVaultCategory: (cat) => set({ activeVaultCategory: cat }),
  editingNoteId: null,
  setEditingNoteId: (id) => set({ editingNoteId: id }),

  addNote: (title, content, category, type = "note") => {
    const state = get();
    const note: Note = {
      id: generateId(), type, title, content, category,
      isPinned: false, isCompleted: false,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    set({ notes: [note, ...state.notes] });

    if (!state.userId) return;
    getSupabaseClient().from("notes").insert({
      id: note.id, user_id: state.userId, type, title, content, category,
      is_pinned: false, is_completed: false,
    });
  },

  updateNote: (id, updates) => {
    const state = get();
    set({
      notes: state.notes.map((n) =>
        n.id === id ? { ...n, ...updates, updatedAt: new Date().toISOString() } : n
      ),
    });

    if (!state.userId) return;
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (updates.title !== undefined) patch.title = updates.title;
    if (updates.content !== undefined) patch.content = updates.content;
    if (updates.category !== undefined) patch.category = updates.category;
    if (updates.type !== undefined) patch.type = updates.type;
    getSupabaseClient().from("notes").update(patch).eq("id", id).eq("user_id", state.userId);
  },

  toggleNotePin: (id) => {
    const state = get();
    const note = state.notes.find((n) => n.id === id);
    if (!note) return;
    const isPinned = !note.isPinned;
    set({ notes: state.notes.map((n) => n.id === id ? { ...n, isPinned } : n) });
    if (!state.userId) return;
    getSupabaseClient().from("notes").update({ is_pinned: isPinned }).eq("id", id).eq("user_id", state.userId);
  },

  toggleTaskCompletion: (id) => {
    const state = get();
    const note = state.notes.find((n) => n.id === id);
    if (!note || note.type !== "task") return;
    const isCompleted = !note.isCompleted;
    set({ notes: state.notes.map((n) => n.id === id ? { ...n, isCompleted } : n) });
    if (!state.userId) return;
    getSupabaseClient().from("notes").update({ is_completed: isCompleted }).eq("id", id).eq("user_id", state.userId);
  },

  removeNote: (id) => {
    const state = get();
    set({ notes: state.notes.filter((n) => n.id !== id) });
    if (!state.userId) return;
    getSupabaseClient().from("notes").delete().eq("id", id).eq("user_id", state.userId);
  },

  addVaultCategory: (cat) => {
    const state = get();
    if (state.vaultCategories.includes(cat)) return;
    const updated = [...state.vaultCategories, cat];
    set({ vaultCategories: updated });
    if (state.userId) syncPrefs(state.userId, { vault_categories: updated });
  },
  removeVaultCategory: (cat) => {
    const state = get();
    const updated = state.vaultCategories.filter((c) => c !== cat);
    set({ vaultCategories: updated });
    if (state.userId) syncPrefs(state.userId, { vault_categories: updated });
  },

  // ─── FOCUS ───
  focusSessions: [],

  addFocusSession: (durationMinutes, task) => {
    const state = get();
    const session: FocusSession = {
      id: generateId(),
      taskId: task?.id,
      taskTitle: task?.title,
      category: task?.category,
      durationMinutes,
      date: new Date().toISOString(),
    };
    set({ focusSessions: [session, ...state.focusSessions] });

    if (!state.userId) return;
    getSupabaseClient().from("focus_sessions").insert({
      id: session.id, user_id: state.userId,
      task_id: session.taskId, task_title: session.taskTitle,
      category: session.category, duration_minutes: durationMinutes, date: session.date,
    });
  },

  focusTasks: [],

  addFocusTask: (title, category) => {
    const state = get();
    const task: FocusTask = { id: generateId(), title, category, isCompleted: false };
    const updated = [task, ...state.focusTasks];
    set({ focusTasks: updated });

    if (!state.userId) return;
    getSupabaseClient().from("focus_tasks").insert({
      id: task.id, user_id: state.userId, title, category, is_completed: false, sort_order: 0,
    });
  },

  toggleFocusTask: (id) => {
    const state = get();
    const task = state.focusTasks.find((t) => t.id === id);
    if (!task) return;
    const isCompleted = !task.isCompleted;
    set({ focusTasks: state.focusTasks.map((t) => t.id === id ? { ...t, isCompleted } : t) });
    if (!state.userId) return;
    getSupabaseClient().from("focus_tasks").update({ is_completed: isCompleted }).eq("id", id).eq("user_id", state.userId);
  },

  removeFocusTask: (id) => {
    const state = get();
    set({ focusTasks: state.focusTasks.filter((t) => t.id !== id) });
    if (!state.userId) return;
    getSupabaseClient().from("focus_tasks").delete().eq("id", id).eq("user_id", state.userId);
  },

  activeTimerMode: "timer",
  setActiveTimerMode: (mode) => set({ activeTimerMode: mode }),

  // ─── CURATOR (legacy — yeni curator store'ları ayrı) ───
  activeCuratorTab: "movies",
  setActiveCuratorTab: (tab) => set({ activeCuratorTab: tab }),

  curatorItems: [],
  addCuratorItem: (itemData) =>
    set((state) => ({
      curatorItems: [{ ...itemData, id: generateId(), createdAt: new Date().toISOString() }, ...state.curatorItems],
    })),
  updateCuratorItemStatus: (id, status) =>
    set((state) => ({
      curatorItems: state.curatorItems.map((item) => item.id === id ? { ...item, status } : item),
    })),
  rateCuratorItem: (id, rating) =>
    set((state) => ({
      curatorItems: state.curatorItems.map((item) => item.id === id ? { ...item, rating } : item),
    })),
  removeCuratorItem: (id) =>
    set((state) => ({
      curatorItems: state.curatorItems.filter((item) => item.id !== id),
    })),
    }),
    {
      name: "kozmos-store",
      partialize: (state) => ({
        language: state.language,
        cashBalance: state.cashBalance,
        monthlyLimit: state.monthlyLimit,
        transactions: state.transactions,
        goals: state.goals,
        investments: state.investments,
        notes: state.notes,
        vaultCategories: state.vaultCategories,
        focusSessions: state.focusSessions,
        focusTasks: state.focusTasks,
        mainCategories: state.mainCategories,
        subCategories: state.subCategories,
        activeModule: state.activeModule,
        activeCuratorTab: state.activeCuratorTab,
        activeLedgerTab: state.activeLedgerTab,
        curatorItems: state.curatorItems,
      }),
    }
  )
);
