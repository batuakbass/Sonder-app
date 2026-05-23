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
    <div className="flex flex-col h-full bg-bg page-enter pb-32">
      {/* Top Header */}
      <div className="flex justify-between items-end px-5 pt-8 pb-3 border-b border-border sticky top-0 bg-bg/95 backdrop-blur-xl z-10">
        <div>
          <h2 className="font-sans text-[34px] text-text-primary tracking-tight leading-none mb-1">Günlük</h2>
          <p className="font-sans text-[10px] tracking-widest uppercase text-text-secondary">
            Sondera Finans
          </p>
        </div>
      </div>

      <div className="flex flex-col px-5 py-8 gap-12">
        
        {/* Wealth Section */}
        <section className="flex flex-col items-center justify-center">
          <h2 className="font-sans text-[10px] tracking-[0.25em] uppercase text-text-secondary mb-3">
            Toplam Varlık
          </h2>
          <div className="flex items-baseline gap-1 mb-8">
            <span className="font-sans text-3xl text-text-secondary">₺</span>
            <span className="font-sans text-[56px] leading-none text-text-primary tracking-tight">
              {formatMoney(totalWealth)}
            </span>
          </div>

          {/* Wealth Split */}
          <div className="flex items-center justify-center gap-10 w-full max-w-[300px]">
            <div className="flex flex-col items-center gap-1.5">
              <span className="font-sans text-[9px] tracking-widest uppercase text-text-secondary">Vadesiz</span>
              <span className="font-sans text-[18px] text-text-primary">₺{formatMoney(cashBalance)}</span>
            </div>
            <div className="w-[1px] h-8 bg-surface-raised" />
            <div className="flex flex-col items-center gap-1.5">
              <span className="font-sans text-[9px] tracking-widest uppercase text-text-secondary">Yatırımlar</span>
              <span className="font-sans text-[18px] text-text-primary">₺{formatMoney(investmentValue)}</span>
            </div>
          </div>
        </section>

        {/* Quick Links (Flat Design) */}
        <section>
          <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary border-b border-border pb-2 mb-2">Hızlı İşlemler</h3>
          
          <div className="flex flex-col">
            <button 
              onClick={() => setShowIncomeInput(!showIncomeInput)}
              className="flex items-center justify-between py-4 border-b border-border text-left group"
            >
              <div className="flex items-center gap-4">
                <span className="material-symbols-outlined text-text-secondary group-hover:text-text-primary transition-colors text-[22px]">add_circle</span>
                <span className="font-sans text-[15px] text-text-primary">{t.journal_log_income}</span>
              </div>
              <span className={`material-symbols-outlined text-text-secondary text-[18px] transition-transform duration-300 ${showIncomeInput ? "rotate-180" : "group-hover:translate-y-0.5"}`}>
                expand_more
              </span>
            </button>

            {/* Income Inline Form */}
            {showIncomeInput && (
              <div className="overflow-hidden animate-in slide-in-from-top-2 duration-300">
                <form onSubmit={handleAddIncome} className="flex flex-col gap-3 py-4 border-b border-border bg-surface-raised/30 px-4 rounded-b-2xl mb-2">
                  <div className="flex items-center gap-2 bg-bg rounded-xl border border-border px-4 h-14 focus-within:border-text-primary/50 transition-colors shadow-inner">
                    <span className="font-sans text-text-secondary text-lg">₺</span>
                    <input 
                      type="number" value={incomeAmount} onChange={(e) => setIncomeAmount(e.target.value)} 
                      placeholder="0" className="flex-1 bg-transparent border-none font-sans text-[19px] text-text-primary focus:outline-none" autoFocus
                    />
                  </div>
                  <input 
                    type="text" value={incomeNote} onChange={(e) => setIncomeNote(e.target.value)} 
                    placeholder={t.journal_source_placeholder} className="h-14 bg-bg border border-border rounded-xl px-4 font-sans text-[15px] text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:border-text-primary/50 transition-colors shadow-inner"
                  />
                  <button type="submit" disabled={!incomeAmount || parseFloat(incomeAmount) <= 0}
                    className="h-14 bg-text-primary text-white font-sans text-[13px] font-bold tracking-widest uppercase rounded-xl disabled:opacity-50 disabled:bg-[#9CA3AF]/30 active:scale-[0.98] transition-all mt-1 shadow-lg shadow-[#111827]/10">
                    {t.journal_confirm_deposit}
                  </button>
                </form>
              </div>
            )}

            <Link href="/ledger/expenses" className="flex items-center justify-between py-4 border-b border-border group">
              <div className="flex items-center gap-4">
                <span className="material-symbols-outlined text-text-secondary group-hover:text-red-400 transition-colors text-[22px]">receipt_long</span>
                <span className="font-sans text-[15px] text-text-primary">Harcama Geçmişi</span>
              </div>
              <span className="material-symbols-outlined text-text-secondary text-[18px] group-hover:translate-x-1 transition-transform">arrow_forward</span>
            </Link>

            <Link href="/ledger/all" className="flex items-center justify-between py-4 border-b border-border group">
              <div className="flex items-center gap-4">
                <span className="material-symbols-outlined text-text-secondary group-hover:text-text-primary transition-colors text-[22px]">sync_alt</span>
                <span className="font-sans text-[15px] text-text-primary">Tüm İşlemler</span>
              </div>
              <span className="material-symbols-outlined text-text-secondary text-[18px] group-hover:translate-x-1 transition-transform">arrow_forward</span>
            </Link>
          </div>
        </section>

      </div>
    </div>
  );
}
