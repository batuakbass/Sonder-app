# Kozmos-App Son Durum (Latest State)

Bu dosya, Kozmos-App projesinin mevcut mimarisini ve üzerinde çalışılan en güncel çekirdek dosyalarını içermektedir. Projeyi Claude veya benzeri bir modele bağlam sağlamak (context vermek) için kullanabilirsiniz.

## Proje Mimari Özeti
Kozmos-App, kişisel bir "LifeOS (Super App)" olarak tasarlanmıştır. İçerisinde şu modülleri barındırır:
1. **Ledger (Finans):** Gelir, gider, hedefler (goals) ve yatırımların (investments) takip edildiği modül.
2. **Vault (Kasa):** Notlar, görevler (tasks) ve fikirlerin kategorize edilip saklandığı alan.
3. **Focus (Odak):** Derin çalışma seanslarının ve Pomodoro zamanlayıcısının bulunduğu modül.
4. **Curator (Küratör):** Film, dizi, kitap, müzik gibi medya içeriklerinin kaydedildiği ve puanlandığı takip modülü.

Uygulama **Next.js** (App Router), **Zustand** (persist middleware ile local storage bazlı state yönetimi) ve **TypeScript** kullanılarak geliştirilmektedir. Aynı zamanda kendi iç `locales.ts` yapısı ile çoklu dil (Türkçe, İngilizce, Almanca) desteğine sahiptir.

Aşağıda uygulamanın ana "Store", "Locales" ve örnek bir "View" bileşeninin güncel kodları yer almaktadır.

---

## 1. `web/src/store/useStore.ts`
Uygulamanın tüm global state'ini yöneten ana Zustand store'u.

```typescript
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
```

---

## 2. `web/src/components/views/JournalView.tsx`
Kullanıcının genel varlık durumunu ve hızlı gelir/gider ekleme ekranını yöneten View bileşeni.

```tsx
"use client";

import { useState } from "react";
import Link from "next/link";
import { useStore } from "@/store/useStore";
import { formatMoney } from "@/store/utils";

export default function JournalView() {
  const { cashBalance, addIncome, getTotalWealth, getInvestmentValue, t } = useStore();
  const [incomeAmount, setIncomeAmount] = useState("");
  const [incomeNote, setIncomeNote] = useState("");
  const [showIncomeInput, setShowIncomeInput] = useState(false);

  const totalWealth = getTotalWealth();
  const investmentValue = getInvestmentValue();

  const handleAddIncome = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(incomeAmount);
    if (!isNaN(val) && val > 0) {
      addIncome(val, incomeNote || "Gelir");
      setIncomeAmount("");
      setIncomeNote("");
      setShowIncomeInput(false);
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#0A0E1A] page-enter pb-32">
      {/* Top Header */}
      <div className="flex justify-between items-end px-5 pt-8 pb-3 border-b border-[#1F2433] sticky top-0 bg-[#0A0E1A]/95 backdrop-blur-xl z-10">
        <div>
          <h2 className="font-serif text-[34px] text-[#E8DCC4] tracking-tight leading-none mb-1">Günlük</h2>
          <p className="font-sans text-[10px] tracking-widest uppercase text-[#8B7E5A]">
            Kozmos Finans
          </p>
        </div>
      </div>

      <div className="flex flex-col px-5 py-8 gap-12">
        
        {/* Wealth Section */}
        <section className="flex flex-col items-center justify-center">
          <h2 className="font-sans text-[10px] tracking-[0.25em] uppercase text-[#8B7E5A] mb-3">
            Toplam Varlık
          </h2>
          <div className="flex items-baseline gap-1 mb-8">
            <span className="font-serif text-3xl text-[#8B7E5A]">₺</span>
            <span className="font-serif text-[56px] leading-none text-[#E8DCC4] tracking-tight">
              {formatMoney(totalWealth)}
            </span>
          </div>

          {/* Wealth Split */}
          <div className="flex items-center justify-center gap-10 w-full max-w-[300px]">
            <div className="flex flex-col items-center gap-1.5">
              <span className="font-sans text-[9px] tracking-widest uppercase text-[#8B7E5A]">Vadesiz</span>
              <span className="font-serif text-[18px] text-[#E8DCC4]">₺{formatMoney(cashBalance)}</span>
            </div>
            <div className="w-[1px] h-8 bg-[#1F2433]" />
            <div className="flex flex-col items-center gap-1.5">
              <span className="font-sans text-[9px] tracking-widest uppercase text-[#8B7E5A]">Yatırımlar</span>
              <span className="font-serif text-[18px] text-secondary">₺{formatMoney(investmentValue)}</span>
            </div>
          </div>
        </section>

        {/* Quick Links (Flat Design) */}
        <section>
          <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#8B7E5A] border-b border-[#1F2433] pb-2 mb-2">Hızlı İşlemler</h3>
          
          <div className="flex flex-col">
            <button 
              onClick={() => setShowIncomeInput(!showIncomeInput)}
              className="flex items-center justify-between py-4 border-b border-[#1F2433] text-left group"
            >
              <div className="flex items-center gap-4">
                <span className="material-symbols-outlined text-[#8B7E5A] group-hover:text-secondary transition-colors text-[22px]">add_circle</span>
                <span className="font-sans text-[15px] text-[#E8DCC4]">{t.journal_log_income}</span>
              </div>
              <span className={`material-symbols-outlined text-[#8B7E5A] text-[18px] transition-transform duration-300 ${showIncomeInput ? "rotate-180" : "group-hover:translate-y-0.5"}`}>
                expand_more
              </span>
            </button>

            {/* Income Inline Form */}
            {showIncomeInput && (
              <div className="overflow-hidden animate-in slide-in-from-top-2 duration-300">
                <form onSubmit={handleAddIncome} className="flex flex-col gap-3 py-4 border-b border-[#1F2433] bg-[#141824]/30 px-4 rounded-b-2xl mb-2">
                  <div className="flex items-center gap-2 bg-[#0A0E1A] rounded-xl border border-[#1F2433] px-4 h-14 focus-within:border-secondary/50 transition-colors shadow-inner">
                    <span className="font-serif text-[#8B7E5A] text-lg">₺</span>
                    <input 
                      type="number" value={incomeAmount} onChange={(e) => setIncomeAmount(e.target.value)} 
                      placeholder="0" className="flex-1 bg-transparent border-none font-serif text-[19px] text-[#E8DCC4] focus:outline-none" autoFocus
                    />
                  </div>
                  <input 
                    type="text" value={incomeNote} onChange={(e) => setIncomeNote(e.target.value)} 
                    placeholder={t.journal_source_placeholder} className="h-14 bg-[#0A0E1A] border border-[#1F2433] rounded-xl px-4 font-sans text-[15px] text-[#E8DCC4] placeholder:text-[#8B7E5A]/50 focus:outline-none focus:border-secondary/50 transition-colors shadow-inner"
                  />
                  <button type="submit" disabled={!incomeAmount || parseFloat(incomeAmount) <= 0}
                    className="h-14 bg-secondary text-[#0A0E1A] font-sans text-[13px] font-bold tracking-widest uppercase rounded-xl disabled:opacity-50 disabled:bg-[#8B7E5A]/30 active:scale-[0.98] transition-all mt-1 shadow-lg shadow-secondary/10">
                    {t.journal_confirm_deposit}
                  </button>
                </form>
              </div>
            )}

            <Link href="/ledger/expenses" className="flex items-center justify-between py-4 border-b border-[#1F2433] group">
              <div className="flex items-center gap-4">
                <span className="material-symbols-outlined text-[#8B7E5A] group-hover:text-red-400 transition-colors text-[22px]">receipt_long</span>
                <span className="font-sans text-[15px] text-[#E8DCC4]">Harcama Geçmişi</span>
              </div>
              <span className="material-symbols-outlined text-[#8B7E5A] text-[18px] group-hover:translate-x-1 transition-transform">arrow_forward</span>
            </Link>

            <Link href="/ledger/all" className="flex items-center justify-between py-4 border-b border-[#1F2433] group">
              <div className="flex items-center gap-4">
                <span className="material-symbols-outlined text-[#8B7E5A] group-hover:text-[#E8DCC4] transition-colors text-[22px]">sync_alt</span>
                <span className="font-sans text-[15px] text-[#E8DCC4]">Tüm İşlemler</span>
              </div>
              <span className="material-symbols-outlined text-[#8B7E5A] text-[18px] group-hover:translate-x-1 transition-transform">arrow_forward</span>
            </Link>
          </div>
        </section>

      </div>
    </div>
  );
}
```

---

## 3. `web/src/store/locales.ts` (Kısaltılmış Özet)
Çoklu dil sistemi. Zustand store içinde `t` objesi olarak yer alıyor. TR, EN ve DE dillerini içeriyor.

```typescript
export type Language = "tr" | "en" | "de";

export interface Locale {
  // Navigation — Super App Modules
  nav_ledger: string;
  nav_focus: string;
  nav_vault: string;
  nav_curator: string;
  // ...diğer alanlar
}

const tr: Locale = {
  nav_ledger: "Finans",
  nav_focus: "Odak",
  nav_vault: "Kasa",
  nav_curator: "Küratör",
  // ...diğer tercümeler
};

const en: Locale = {
  nav_ledger: "Ledger",
  nav_focus: "Focus",
  nav_vault: "Vault",
  nav_curator: "Curator",
  // ...diğer tercümeler
};

const de: Locale = {
  nav_ledger: "Finanzen",
  nav_focus: "Fokus",
  nav_vault: "Tresor",
  nav_curator: "Kurator",
  // ...diğer tercümeler
};

export const locales: Record<Language, Locale> = { tr, en, de };
```
