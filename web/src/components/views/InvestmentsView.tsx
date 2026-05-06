"use client";

import { useState } from "react";
import { useStore } from "@/store/useStore";
import { formatMoney } from "@/store/utils";
import { motion, AnimatePresence } from "framer-motion";

const typeIcons: Record<string, string> = {
  gold: "diamond", silver: "hexagon", stock: "show_chart",
  crypto: "currency_bitcoin", forex: "attach_money", other: "category",
};

export default function InvestmentsView() {
  const { investments, setIsInvestmentModalOpen, removeInvestment, updateInvestmentAmount, updateInvestmentPrice, t } = useStore();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editPrice, setEditPrice] = useState("");

  const totalValue = investments.reduce((sum, inv) => sum + inv.amount * inv.currentPrice, 0);
  const totalCost = investments.reduce((sum, inv) => sum + inv.amount * inv.avgBuyPrice, 0);
  const totalPnL = totalValue - totalCost;
  const isProfit = totalPnL >= 0;

  const startEdit = (inv: typeof investments[0]) => {
    setEditingId(inv.id);
    setEditAmount(inv.amount.toString());
    setEditPrice(inv.currentPrice.toString());
  };

  const saveEdit = (id: string) => {
    const amt = parseFloat(editAmount);
    const price = parseFloat(editPrice);
    if (!isNaN(amt) && amt > 0) updateInvestmentAmount(id, amt);
    if (!isNaN(price) && price > 0) updateInvestmentPrice(id, price);
    setEditingId(null);
  };

  return (
    <div className="flex flex-col h-full bg-[#F8F9FA] page-enter pb-32">
      {/* Top Bar */}
      <div className="flex justify-between items-end px-5 pt-8 pb-3 border-b border-[#E5E7EB] sticky top-0 bg-[#F8F9FA]/95 backdrop-blur-xl z-10">
        <div>
          <h2 className="font-sans text-[34px] text-[#111827] tracking-tight leading-none mb-1">{t.inv_title}</h2>
          <p className="font-sans text-[10px] tracking-widest uppercase text-[#6B7280]">{t.inv_subtitle}</p>
        </div>
        <button onClick={() => setIsInvestmentModalOpen(true)} className="text-[#6B7280] hover:text-[#111827] transition-colors">
          <span className="material-symbols-outlined text-[24px]">add_circle</span>
        </button>
      </div>

      <div className="flex flex-col px-5 py-6 gap-8">
        
        {/* Minimal Summary (No Cards) */}
        <section className="flex items-center justify-between py-2">
          <div className="flex flex-col gap-1">
            <span className="font-sans text-[9px] tracking-widest uppercase text-[#6B7280]">{t.inv_total_value}</span>
            <span className="font-sans text-[28px] text-[#111827] leading-none">₺{formatMoney(totalValue)}</span>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="font-sans text-[9px] tracking-widest uppercase text-[#6B7280]">{t.inv_total_pnl}</span>
            <span className={`font-sans text-[20px] leading-none ${isProfit ? "text-emerald-500/70" : "text-rose-500/70"}`}>
              {isProfit ? "+" : ""}₺{formatMoney(totalPnL)}
            </span>
          </div>
        </section>

        {/* Investment Flat List */}
        <section>
          <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] border-b border-[#E5E7EB] pb-2 mb-2">
            Portföy Detayı
          </h3>
          
          {investments.length === 0 ? (
            <div className="text-center text-[#6B7280] font-sans text-sm py-12">Yatırım bulunamadı.</div>
          ) : (
            <div className="flex flex-col">
              {investments.map((inv) => {
                const value = inv.amount * inv.currentPrice;
                const cost = inv.amount * inv.avgBuyPrice;
                const pnl = value - cost;
                const pnlPercent = cost > 0 ? ((pnl / cost) * 100).toFixed(1) : "0";
                const isPosItem = pnl >= 0;
                const isEditing = editingId === inv.id;

                return (
                  <div key={inv.id} className="flex flex-col border-b border-[#E5E7EB] group">
                    
                    {/* Main Row */}
                    <div className="flex items-center justify-between py-4">
                      <div className="flex items-center gap-4">
                        <div className={`w-8 h-8 rounded-full flex items-center justify-center border border-[#E5E7EB] bg-[#F1F5F9] ${isPosItem ? "text-emerald-500/60" : "text-rose-500/60"}`}>
                          <span className="material-symbols-outlined text-[16px]">{typeIcons[inv.type] || "category"}</span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-sans text-[16px] text-[#111827]">{inv.symbol}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-sans text-[11px] text-[#6B7280]">{inv.amount} br</span>
                            <span className="font-sans text-[11px] text-[#6B7280]">·</span>
                            <span className="font-sans text-[11px] text-[#6B7280]">₺{formatMoney(inv.currentPrice)}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-right flex flex-col items-end gap-0.5">
                          <span className="font-sans text-[16px] text-[#111827]">₺{formatMoney(value)}</span>
                          <span className={`font-sans text-[11px] tracking-wide ${isPosItem ? "text-emerald-500/70" : "text-rose-500/70"}`}>
                            {isPosItem ? "+" : ""}{pnlPercent}%
                          </span>
                        </div>
                        
                        <button onClick={() => isEditing ? setEditingId(null) : startEdit(inv)} className="text-[#6B7280] hover:text-[#111827] transition-colors ml-2">
                          <span className="material-symbols-outlined text-[20px]">{isEditing ? "expand_less" : "more_vert"}</span>
                        </button>
                      </div>
                    </div>

                    {/* Inline Editor / Actions (Accordion) */}
                    <AnimatePresence>
                      {isEditing && (
                        <motion.div 
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          className="overflow-hidden"
                        >
                          <div className="flex flex-col gap-3 py-4 bg-[#F1F5F9]/30 px-3 rounded-b-xl mb-2">
                            <div className="flex gap-3">
                              <div className="flex-1 flex flex-col gap-1.5">
                                <label className="font-sans text-[9px] tracking-[0.1em] uppercase text-[#6B7280]">{t.inv_amount}</label>
                                <input type="number" value={editAmount} onChange={(e) => setEditAmount(e.target.value)}
                                  className="w-full bg-[#F8F9FA] border border-[#E5E7EB] rounded-lg px-3 py-2 text-[14px] font-sans text-[#111827] focus:outline-none focus:border-[#111827]/50" />
                              </div>
                              <div className="flex-1 flex flex-col gap-1.5">
                                <label className="font-sans text-[9px] tracking-[0.1em] uppercase text-[#6B7280]">Güncel ₺</label>
                                <input type="number" value={editPrice} onChange={(e) => setEditPrice(e.target.value)}
                                  className="w-full bg-[#F8F9FA] border border-[#E5E7EB] rounded-lg px-3 py-2 text-[14px] font-sans text-[#111827] focus:outline-none focus:border-[#111827]/50" />
                              </div>
                            </div>
                            
                            <div className="flex justify-between items-center mt-2">
                              <button onClick={() => removeInvestment(inv.id)} className="flex items-center gap-1 text-rose-500/60 hover:text-rose-500 transition-colors px-2 py-1">
                                <span className="material-symbols-outlined text-[16px]">delete</span>
                                <span className="font-sans text-[11px] uppercase tracking-widest">Sil</span>
                              </button>
                              <button onClick={() => saveEdit(inv.id)} className="bg-[#111827] text-white px-5 py-2 rounded-lg font-sans text-[11px] tracking-widest uppercase font-semibold active:scale-95 transition-transform">
                                {t.inv_save}
                              </button>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>

                  </div>
                );
              })}
            </div>
          )}
        </section>

      </div>
    </div>
  );
}
