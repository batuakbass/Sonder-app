import { create } from "zustand";
import { persist } from "zustand/middleware";
import { locales, type Language, type Locale } from "./locales";

export type TransactionType = "income" | "expense";

export interface Transaction {
  id: string;
  type: TransactionType;
  amount: number;
  mainCategory: string;
  subCategory?: string;
  note?: string;
  date: string;
  balanceAfter: number; // bakiye — işlem sonrası kalan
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
  rating?: number; // 1-5
  posterUrl?: string; // API'den gelen poster
  year?: string;
  director?: string; // Yönetmen / Yazar
  overview?: string; // Kısa açıklama
  createdAt: string;
}

interface AppState {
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

  // Wealth — vadesiz TL (nakit)
  cashBalance: number;
  monthlyLimit: number;
  updateMonthlyLimit: (newLimit: number) => void;

  // Derived: toplam varlık = nakit + yatırım değeri
  getTotalWealth: () => number;
  getInvestmentValue: () => number;

  // Transactions
  transactions: Transaction[];
  addIncome: (amount: number, note?: string) => void;
  addExpense: (amount: number, mainCategory: string, subCategory?: string, note?: string) => void;

  // Categories — kullanıcı tarafından düzenlenebilir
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

const generateId = () => Math.random().toString(36).substr(2, 9);

export const useStore = create<AppState>()(persist((set, get) => ({
  // i18n — varsayılan Türkçe
  language: "tr",
  t: locales["tr"],
  setLanguage: (lang) => set({ language: lang, t: locales[lang] }),

  // Super App Navigation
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

  cashBalance: 15000.0,
  monthlyLimit: 5000.0,
  updateMonthlyLimit: (newLimit) => set({ monthlyLimit: newLimit }),

  // Derived hesaplamalar
  getInvestmentValue: () => {
    const state = get();
    return state.investments.reduce((sum, inv) => sum + inv.amount * inv.currentPrice, 0);
  },
  getTotalWealth: () => {
    const state = get();
    const invValue = state.investments.reduce((sum, inv) => sum + inv.amount * inv.currentPrice, 0);
    return state.cashBalance + invValue;
  },

  transactions: [
    {
      id: "t1",
      type: "expense",
      amount: 142.5,
      mainCategory: "Yaşam",
      subCategory: "Market",
      note: "Migros haftalık alışveriş",
      date: new Date(Date.now() - 86400000 * 1).toISOString(),
      balanceAfter: 15000 - 142.5,
    },
    {
      id: "t2",
      type: "income",
      amount: 2500,
      mainCategory: "Gelir",
      note: "Aylık maaş yatırımı",
      date: new Date(Date.now() - 86400000 * 2).toISOString(),
      balanceAfter: 15000,
    },
  ],

  addIncome: (amount, note) =>
    set((state) => {
      const newCash = state.cashBalance + amount;
      return {
        cashBalance: newCash,
        transactions: [
          {
            id: generateId(),
            type: "income",
            amount,
            mainCategory: "Gelir",
            note,
            date: new Date().toISOString(),
            balanceAfter: newCash,
          },
          ...state.transactions,
        ],
      };
    }),

  addExpense: (amount, mainCategory, subCategory, note) =>
    set((state) => {
      const newCash = state.cashBalance - amount;
      return {
        cashBalance: newCash,
        transactions: [
          {
            id: generateId(),
            type: "expense",
            amount,
            mainCategory,
            subCategory,
            note,
            date: new Date().toISOString(),
            balanceAfter: newCash,
          },
          ...state.transactions,
        ],
      };
    }),

  // Düzenlenebilir kategoriler
  mainCategories: ["Yaşam", "Yemek", "Teknoloji", "Ulaşım", "Eğlence"],
  subCategories: ["Market", "Kira", "Fatura", "Kahve", "Restoran", "Online Alışveriş"],
  addMainCategory: (cat) =>
    set((state) => ({
      mainCategories: state.mainCategories.includes(cat) ? state.mainCategories : [...state.mainCategories, cat],
    })),
  removeMainCategory: (cat) =>
    set((state) => ({
      mainCategories: state.mainCategories.filter((c) => c !== cat),
    })),
  addSubCategory: (cat) =>
    set((state) => ({
      subCategories: state.subCategories.includes(cat) ? state.subCategories : [...state.subCategories, cat],
    })),
  removeSubCategory: (cat) =>
    set((state) => ({
      subCategories: state.subCategories.filter((c) => c !== cat),
    })),

  // Goals
  goals: [
    { id: "g1", title: "Acil Durum Fonu", targetAmount: 10000, isClaimed: false },
    { id: "g2", title: "Keman", targetAmount: 1600, isClaimed: false },
    { id: "g3", title: "Yeni Mac", targetAmount: 2500, isClaimed: false },
  ],

  addGoal: (title, targetAmount) =>
    set((state) => ({
      goals: [...state.goals, { id: generateId(), title, targetAmount, isClaimed: false }],
    })),

  reorderGoals: (startIndex, endIndex) =>
    set((state) => {
      const newGoals = Array.from(state.goals);
      const [removed] = newGoals.splice(startIndex, 1);
      newGoals.splice(endIndex, 0, removed);
      return { goals: newGoals };
    }),

  claimTopGoal: () =>
    set((state) => {
      const newGoals = [...state.goals];
      const topGoalIndex = newGoals.findIndex((g) => !g.isClaimed);
      if (topGoalIndex !== -1) {
        const topGoal = newGoals[topGoalIndex];
        if (state.cashBalance >= topGoal.targetAmount) {
          newGoals[topGoalIndex] = { ...topGoal, isClaimed: true };
          const newCash = state.cashBalance - topGoal.targetAmount;
          return {
            goals: newGoals,
            cashBalance: newCash,
            transactions: [
              {
                id: generateId(),
                type: "expense",
                amount: topGoal.targetAmount,
                mainCategory: "Hedef",
                note: topGoal.title,
                date: new Date().toISOString(),
                balanceAfter: newCash,
              },
              ...state.transactions,
            ],
          };
        }
      }
      return state;
    }),

  // Investments
  investments: [
    { id: "inv1", type: "gold", symbol: "Gram Altın", amount: 25, avgBuyPrice: 2850, currentPrice: 3120 },
    { id: "inv2", type: "stock", symbol: "THYAO", amount: 100, avgBuyPrice: 285, currentPrice: 310 },
  ],

  addInvestment: (type, symbol, amount, avgBuyPrice, currentPrice) =>
    set((state) => ({
      investments: [
        ...state.investments,
        { id: generateId(), type, symbol, amount, avgBuyPrice, currentPrice },
      ],
    })),

  updateInvestmentPrice: (id, newPrice) =>
    set((state) => ({
      investments: state.investments.map((inv) =>
        inv.id === id ? { ...inv, currentPrice: newPrice } : inv
      ),
    })),

  updateInvestmentAmount: (id, newAmount) =>
    set((state) => ({
      investments: state.investments.map((inv) =>
        inv.id === id ? { ...inv, amount: newAmount } : inv
      ),
    })),

  removeInvestment: (id) =>
    set((state) => ({
      investments: state.investments.filter((inv) => inv.id !== id),
    })),

  // ─── VAULT ───
  notes: [],
  vaultCategories: ["Genel", "Alışveriş", "Fikirler", "Tarifler", "Proje"],
  activeVaultCategory: "Tümü",
  setActiveVaultCategory: (cat) => set({ activeVaultCategory: cat }),
  editingNoteId: null,
  setEditingNoteId: (id) => set({ editingNoteId: id }),

  addNote: (title, content, category, type = "note") =>
    set((state) => ({
      notes: [
        {
          id: generateId(),
          type,
          title,
          content,
          category,
          isPinned: false,
          isCompleted: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        ...state.notes,
      ],
    })),

  updateNote: (id, updates) =>
    set((state) => ({
      notes: state.notes.map((n) =>
        n.id === id ? { ...n, ...updates, updatedAt: new Date().toISOString() } : n
      ),
    })),

  toggleNotePin: (id) =>
    set((state) => ({
      notes: state.notes.map((n) =>
        n.id === id ? { ...n, isPinned: !n.isPinned } : n
      ),
    })),

  toggleTaskCompletion: (id) =>
    set((state) => ({
      notes: state.notes.map((n) =>
        n.id === id && n.type === "task" ? { ...n, isCompleted: !n.isCompleted } : n
      ),
    })),

  removeNote: (id) =>
    set((state) => ({
      notes: state.notes.filter((n) => n.id !== id),
    })),

  addVaultCategory: (cat) =>
    set((state) => ({
      vaultCategories: state.vaultCategories.includes(cat) ? state.vaultCategories : [...state.vaultCategories, cat],
    })),

  removeVaultCategory: (cat) =>
    set((state) => ({
      vaultCategories: state.vaultCategories.filter((c) => c !== cat),
    })),

  // ─── FOCUS ───
  focusSessions: [],
  addFocusSession: (durationMinutes, task) =>
    set((state) => ({
      focusSessions: [
        {
          id: generateId(),
          taskId: task?.id,
          taskTitle: task?.title,
          category: task?.category,
          durationMinutes,
          date: new Date().toISOString(),
        },
        ...state.focusSessions,
      ],
    })),
    
  focusTasks: [
    { id: "ft1", title: "Matematik Finali", category: "Ders", isCompleted: false },
    { id: "ft2", title: "Kozmos App Frontend", category: "Proje", isCompleted: false },
  ],
  addFocusTask: (title, category) =>
    set((state) => ({
      focusTasks: [{ id: generateId(), title, category, isCompleted: false }, ...state.focusTasks],
    })),
  toggleFocusTask: (id) =>
    set((state) => ({
      focusTasks: state.focusTasks.map((t) =>
        t.id === id ? { ...t, isCompleted: !t.isCompleted } : t
      ),
    })),
  removeFocusTask: (id) =>
    set((state) => ({
      focusTasks: state.focusTasks.filter((t) => t.id !== id),
    })),

  activeTimerMode: "timer",
  setActiveTimerMode: (mode) => set({ activeTimerMode: mode }),

  // ─── CURATOR ───
  activeCuratorTab: "movies",
  setActiveCuratorTab: (tab) => set({ activeCuratorTab: tab }),

  curatorItems: [],
  addCuratorItem: (itemData) =>
    set((state) => ({
      curatorItems: [
        { ...itemData, id: generateId(), createdAt: new Date().toISOString() },
        ...state.curatorItems,
      ],
    })),
  updateCuratorItemStatus: (id, status) =>
    set((state) => ({
      curatorItems: state.curatorItems.map((item) =>
        item.id === id ? { ...item, status } : item
      ),
    })),
  rateCuratorItem: (id, rating) =>
    set((state) => ({
      curatorItems: state.curatorItems.map((item) =>
        item.id === id ? { ...item, rating } : item
      ),
    })),
  removeCuratorItem: (id) =>
    set((state) => ({
      curatorItems: state.curatorItems.filter((item) => item.id !== id),
    })),
}), {
  name: "kozmos-lifeos",
  partialize: (state) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { t, isEntryModalOpen, isGoalModalOpen, isInvestmentModalOpen, isNoteModalOpen, editingNoteId, ...rest } = state;
    return rest;
  },
  merge: (persisted, current) => {
    const merged = { ...current, ...(persisted as Partial<AppState>) };
    merged.t = locales[merged.language];
    return merged;
  },
}));
