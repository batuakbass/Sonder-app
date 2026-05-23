"use client";

import { useState } from "react";
import { useStore } from "@/store/useStore";
import { useDragDismiss } from "./useDragDismiss";
import type { InvestmentType } from "@/store/useStore";

export default function AddInvestmentModal() {
  const { isInvestmentModalOpen, setIsInvestmentModalOpen, addInvestment, t } = useStore();
  const [type, setType] = useState<InvestmentType>("gold");
  const [symbol, setSymbol] = useState("");
  const [amount, setAmount] = useState("");
  const [avgBuyPrice, setAvgBuyPrice] = useState("");
  const [currentPrice, setCurrentPrice] = useState("");

  const dismiss = () => setIsInvestmentModalOpen(false);
  const drag = useDragDismiss(dismiss);

  if (!isInvestmentModalOpen) return null;

  const handleSave = () => {
    const amt = parseFloat(amount);
    const buy = parseFloat(avgBuyPrice);
    const cur = parseFloat(currentPrice);
    if (symbol.trim() && !isNaN(amt) && amt > 0 && !isNaN(buy) && buy > 0 && !isNaN(cur) && cur > 0) {
      addInvestment(type, symbol.trim(), amt, buy, cur);
      dismiss();
      setSymbol(""); setAmount(""); setAvgBuyPrice(""); setCurrentPrice("");
    }
  };

  const types: { key: InvestmentType; label: string; icon: string }[] = [
    { key: "gold", label: "Altın", icon: "diamond" },
    { key: "silver", label: "Gümüş", icon: "hexagon" },
    { key: "stock", label: "Hisse", icon: "show_chart" },
    { key: "crypto", label: "Kripto", icon: "currency_bitcoin" },
    { key: "forex", label: "Döviz", icon: "attach_money" },
    { key: "other", label: "Diğer", icon: "category" },
  ];

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center">
      <div className="absolute inset-0 bg-surface/80 backdrop-blur-md" style={{ opacity: drag.opacity }} onClick={dismiss} />
      <div className="relative w-full max-w-[414px] card-gradient border border-outline/30 rounded-t-[32px] p-8 shadow-[0_-20px_40px_rgba(0,0,0,0.5)] flex flex-col gap-6 h-[88vh] overflow-y-auto no-scrollbar modal-enter" style={drag.style}>
        <div className="w-12 h-1.5 bg-outline/40 rounded-full mx-auto cursor-grab active:cursor-grabbing select-none"
          onTouchStart={drag.handleTouchStart} onTouchMove={drag.handleTouchMove} onTouchEnd={drag.handleTouchEnd}
          onMouseDown={drag.handleMouseDown} />

        <h3 className="font-sans text-3xl text-primary mt-2">{t.inv_add_title}</h3>

        {/* Type chips */}
        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.inv_type}</label>
          <div className="flex flex-wrap gap-2">
            {types.map((tp) => (
              <button key={tp.key} onClick={() => setType(tp.key)}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border font-sans text-xs tracking-wide transition-all duration-300 ${
                  type === tp.key ? "bg-text-primary text-surface border-text-primary font-semibold shadow-[0_0_16px_rgba(247,231,206,0.15)]" : "border-outline/40 text-outline hover:text-primary"
                }`}>
                <span className="material-symbols-outlined text-sm">{tp.icon}</span>{tp.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.inv_symbol}</label>
          <input type="text" value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder={t.inv_symbol_placeholder}
            className="w-full bg-surface border border-outline/30 rounded-xl p-4 font-sans text-sm text-primary focus-glow transition-all duration-300" autoFocus />
        </div>

        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.inv_amount}</label>
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t.inv_amount_placeholder}
            className="w-full bg-surface border border-outline/30 rounded-xl p-4 font-sans text-sm text-primary focus-glow transition-all duration-300" />
        </div>

        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.inv_buy_price}</label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-sans text-lg text-outline">₺</span>
            <input type="number" value={avgBuyPrice} onChange={(e) => setAvgBuyPrice(e.target.value)} placeholder={t.inv_buy_placeholder}
              className="w-full bg-surface border border-outline/30 rounded-xl py-4 pl-10 pr-4 font-sans text-lg text-primary focus-glow transition-all duration-300" />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.inv_current_price}</label>
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 font-sans text-lg text-outline">₺</span>
            <input type="number" value={currentPrice} onChange={(e) => setCurrentPrice(e.target.value)} placeholder={t.inv_current_placeholder}
              className="w-full bg-surface border border-outline/30 rounded-xl py-4 pl-10 pr-4 font-sans text-lg text-primary focus-glow transition-all duration-300" />
          </div>
        </div>

        <div className="flex-grow" />

        <button onClick={handleSave} disabled={!symbol.trim() || !amount || !avgBuyPrice || !currentPrice}
          className="w-full bg-text-primary hover:bg-text-primary/90 disabled:bg-outline/20 disabled:text-outline text-surface font-sans text-xs font-semibold tracking-widest uppercase py-5 rounded-xl transition-all duration-300 shadow-lg hover:shadow-[0_0_24px_rgba(247,231,206,0.2)] active:scale-[0.98] mt-2">
          {t.inv_save}
        </button>
      </div>
    </div>
  );
}
