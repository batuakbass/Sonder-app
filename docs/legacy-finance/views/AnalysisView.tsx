"use client";

import { useState } from "react";
import { useStore } from "@/store/useStore";
import { formatMoney } from "@/store/utils";
import { m } from "framer-motion";

export default function AnalysisView() {
  const { monthlyLimit, updateMonthlyLimit, transactions, t } = useStore();
  const [isEditingLimit, setIsEditingLimit] = useState(false);
  const [limitInput, setLimitInput] = useState(monthlyLimit.toString());

  const currentMonth = new Date().getMonth();
  const currentYear = new Date().getFullYear();

  const currentMonthExpenses = transactions.filter((tx) => {
    if (tx.type !== "expense") return false;
    const txDate = new Date(tx.date);
    return txDate.getMonth() === currentMonth && txDate.getFullYear() === currentYear;
  });

  const totalSpent = currentMonthExpenses.reduce((sum, tx) => sum + tx.amount, 0);
  const percentSpent = Math.min(100, Math.round((totalSpent / monthlyLimit) * 100));

  const categoriesMap = currentMonthExpenses.reduce((acc, tx) => {
    const cat = tx.mainCategory;
    acc[cat] = (acc[cat] || 0) + tx.amount;
    return acc;
  }, {} as Record<string, number>);

  const categoryBreakdown = Object.entries(categoriesMap)
    .map(([name, amount]) => ({
      name,
      amount,
      percent: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const handleSaveLimit = () => {
    const val = parseFloat(limitInput);
    if (!isNaN(val) && val > 0) {
      updateMonthlyLimit(val);
      setIsEditingLimit(false);
    }
  };

  // Circle Progress SVG
  const radius = 100;
  const strokeWidth = 12;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentSpent / 100) * circumference;

  return (
    <div className="flex flex-col h-full bg-bg page-enter pb-32">
      {/* Top Bar */}
      <div className="flex justify-between items-end px-5 pt-8 pb-3 border-b border-border sticky top-0 bg-bg/95 backdrop-blur-xl z-10">
        <div>
          <h2 className="font-sans text-[34px] text-text-primary tracking-tight leading-none mb-1">{t.analysis_title}</h2>
          <p className="font-sans text-[10px] tracking-widest uppercase text-text-secondary">
            {new Date().toLocaleString("tr-TR", { month: "long", year: "numeric" })}
          </p>
        </div>
      </div>

      <div className="px-5 py-6 flex flex-col gap-8">
        
        {/* Animated Chart & Limit */}
        <div className="flex flex-col items-center justify-center">
          
          <div className="relative w-[240px] h-[240px] flex items-center justify-center mb-6">
            <svg className="w-full h-full -rotate-90 transform" viewBox="0 0 240 240">
              {/* Background Circle */}
              <circle
                cx="120" cy="120" r={radius}
                fill="transparent"
                stroke="#141824"
                strokeWidth={strokeWidth}
              />
              {/* Progress Circle */}
              <m.circle
                cx="120" cy="120" r={radius}
                fill="transparent"
                stroke="url(#goldGradient)"
                strokeWidth={strokeWidth}
                strokeDasharray={circumference}
                strokeDashoffset={circumference}
                strokeLinecap="round"
                animate={{ strokeDashoffset }}
                transition={{ duration: 1.5, ease: "easeOut" }}
              />
              <defs>
                <linearGradient id="goldGradient" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#E8C896" />
                  <stop offset="100%" stopColor="#9CA3AF" />
                </linearGradient>
              </defs>
            </svg>

            {/* Inner Text */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-sans text-[10px] tracking-[0.2em] uppercase text-text-secondary mb-1">{t.analysis_total_spent}</span>
              <span className="font-sans text-[32px] text-text-primary leading-tight">₺{formatMoney(totalSpent)}</span>
              <span className="font-sans text-xs text-text-primary mt-1">%{percentSpent}</span>
            </div>
          </div>

          {/* Monthly Limit Editor */}
          <div className="flex flex-col items-center">
            <span className="font-sans text-[10px] tracking-[0.2em] uppercase text-text-secondary mb-2">{t.analysis_monthly_limit}</span>
            {!isEditingLimit ? (
              <button onClick={() => { setIsEditingLimit(true); setLimitInput(monthlyLimit.toString()); }} className="flex items-center gap-2 group">
                <span className="font-sans text-[22px] text-text-primary group-hover:text-text-primary transition-colors">₺{formatMoney(monthlyLimit)}</span>
                <span className="material-symbols-outlined text-sm text-text-secondary group-hover:text-text-primary transition-colors">edit</span>
              </button>
            ) : (
              <div className="flex items-center gap-2 bg-surface-raised rounded-full px-4 py-1.5 border border-border/30">
                <span className="font-sans text-text-secondary">₺</span>
                <input
                  type="number" value={limitInput} onChange={(e) => setLimitInput(e.target.value)}
                  className="bg-transparent border-none w-20 text-center font-sans text-lg text-text-primary focus:outline-none" autoFocus
                />
                <button onClick={handleSaveLimit} className="text-text-primary hover:text-text-primary transition-colors flex items-center">
                  <span className="material-symbols-outlined text-[18px]">check_circle</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Breakdown List (Flat Design) */}
        <div>
          <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary border-b border-border pb-2 mb-2">{t.analysis_breakdown}</h3>
          
          {categoryBreakdown.length === 0 ? (
            <div className="text-center text-text-secondary text-sm font-sans py-8">Kayıtlı harcama bulunamadı.</div>
          ) : (
            <div className="flex flex-col">
              {categoryBreakdown.map((cat, i) => (
                <div key={cat.name} className="flex justify-between items-center py-4 border-b border-border group">
                  <div className="flex items-center gap-3">
                    {/* Circle Indicator */}
                    <div className={`w-2.5 h-2.5 rounded-full ${i === 0 ? "bg-text-primary" : i === 1 ? "bg-[#6B7280]" : "bg-[#9CA3AF]"}`} />
                    <span className="font-sans text-[15px] text-text-primary">{cat.name}</span>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-sans text-[15px] text-text-primary">₺{formatMoney(cat.amount)}</span>
                    <span className="font-sans text-[11px] text-text-secondary w-6 text-right">%{cat.percent}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
