"use client";

import { useState } from "react";
import { useStore } from "@/store/useStore";
import { useDragDismiss } from "./useDragDismiss";

export default function EntryModal() {
  const {
    isEntryModalOpen, setIsEntryModalOpen, addExpense, t,
    mainCategories, subCategories,
    addMainCategory, removeMainCategory,
    addSubCategory, removeSubCategory,
  } = useStore();

  const [amount, setAmount] = useState("");
  const [mainCategory, setMainCategory] = useState("");
  const [subCategory, setSubCategory] = useState("");
  const [note, setNote] = useState("");
  const [newCatInput, setNewCatInput] = useState("");
  const [showNewCat, setShowNewCat] = useState(false);
  const [newSubInput, setNewSubInput] = useState("");
  const [showNewSub, setShowNewSub] = useState(false);
  const [editingCats, setEditingCats] = useState(false);
  const [editingSubs, setEditingSubs] = useState(false);

  const dismiss = () => setIsEntryModalOpen(false);
  const drag = useDragDismiss(dismiss);

  if (!isEntryModalOpen) return null;

  const handleSave = () => {
    const val = parseFloat(amount);
    if (!isNaN(val) && val > 0 && mainCategory) {
      addExpense(val, mainCategory, subCategory || undefined, note || undefined);
      dismiss();
      setAmount(""); setMainCategory(""); setSubCategory(""); setNote("");
    }
  };

  const handleAddCat = () => {
    if (newCatInput.trim()) { addMainCategory(newCatInput.trim()); setNewCatInput(""); setShowNewCat(false); }
  };
  const handleAddSub = () => {
    if (newSubInput.trim()) { addSubCategory(newSubInput.trim()); setNewSubInput(""); setShowNewSub(false); }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center">
      <div className="absolute inset-0 bg-surface/80 backdrop-blur-md" style={{ opacity: drag.opacity }} onClick={dismiss} />

      <div
        className="relative w-full max-w-[414px] card-gradient border border-outline/30 rounded-t-[32px] p-8 shadow-[0_-20px_40px_rgba(0,0,0,0.5)] flex flex-col gap-6 h-[88vh] overflow-y-auto no-scrollbar modal-enter"
        style={drag.style}
      >
        {/* Drag Handle */}
        <div
          className="w-12 h-1.5 bg-outline/40 rounded-full mx-auto cursor-grab active:cursor-grabbing select-none"
          onTouchStart={drag.handleTouchStart} onTouchMove={drag.handleTouchMove} onTouchEnd={drag.handleTouchEnd}
          onMouseDown={drag.handleMouseDown}
        />

        <h3 className="font-sans text-3xl text-primary mt-2">{t.entry_title}</h3>

        {/* Amount */}
        <div className="relative">
          <span className="absolute left-5 top-1/2 -translate-y-1/2 font-sans text-3xl text-outline">₺</span>
          <input type="number" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t.entry_amount_placeholder}
            className="w-full bg-surface border border-outline/30 rounded-2xl py-5 pl-14 pr-5 text-4xl font-sans text-primary focus-glow transition-all duration-300" autoFocus />
        </div>

        {/* Main Categories — editable */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.entry_main_category}</label>
            <button onClick={() => setEditingCats(!editingCats)} className="text-outline hover:text-text-primary transition-colors">
              <span className="material-symbols-outlined text-xs">{editingCats ? "check" : "edit"}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {mainCategories.map((cat) => (
              <div key={cat} className="relative">
                <button onClick={() => !editingCats && setMainCategory(cat)}
                  className={`px-4 py-2.5 rounded-xl border font-sans text-xs tracking-wide transition-all duration-300 ${
                    mainCategory === cat ? "bg-text-primary text-surface border-text-primary font-semibold shadow-[0_0_16px_rgba(247,231,206,0.15)]" : "border-outline/40 text-outline hover:text-primary"
                  }`}>
                  {cat}
                </button>
                {editingCats && (
                  <button onClick={() => removeMainCategory(cat)}
                    className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-red-500/80 text-white flex items-center justify-center text-[10px] shadow-md">✕</button>
                )}
              </div>
            ))}
            {!showNewCat ? (
              <button onClick={() => setShowNewCat(true)} className="px-3 py-2.5 rounded-xl border border-dashed border-outline/30 text-outline hover:text-text-primary hover:border-text-primary transition-all text-xs">+</button>
            ) : (
              <div className="flex items-center gap-1">
                <input type="text" value={newCatInput} onChange={(e) => setNewCatInput(e.target.value)} placeholder="Yeni..."
                  className="w-20 bg-surface border border-outline/30 rounded-lg px-2 py-1.5 text-xs text-primary focus-glow" autoFocus
                  onKeyDown={(e) => e.key === "Enter" && handleAddCat()} />
                <button onClick={handleAddCat} className="text-text-primary"><span className="material-symbols-outlined text-sm">check</span></button>
              </div>
            )}
          </div>
        </div>

        {/* Sub-Categories — editable chips */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.entry_sub_category}</label>
            <button onClick={() => setEditingSubs(!editingSubs)} className="text-outline hover:text-text-primary transition-colors">
              <span className="material-symbols-outlined text-xs">{editingSubs ? "check" : "edit"}</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {subCategories.map((cat) => (
              <div key={cat} className="relative">
                <button onClick={() => !editingSubs && setSubCategory(subCategory === cat ? "" : cat)}
                  className={`px-3 py-2 rounded-lg border font-sans text-[11px] tracking-wide transition-all duration-300 ${
                    subCategory === cat ? "bg-outline text-primary border-outline font-medium" : "border-outline/30 text-outline/80 hover:text-primary"
                  }`}>
                  {cat}
                </button>
                {editingSubs && (
                  <button onClick={() => removeSubCategory(cat)}
                    className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-500/80 text-white flex items-center justify-center text-[8px] shadow-md">✕</button>
                )}
              </div>
            ))}
            {!showNewSub ? (
              <button onClick={() => setShowNewSub(true)} className="px-3 py-2 rounded-lg border border-dashed border-outline/30 text-outline hover:text-text-primary hover:border-text-primary transition-all text-[11px]">+</button>
            ) : (
              <div className="flex items-center gap-1">
                <input type="text" value={newSubInput} onChange={(e) => setNewSubInput(e.target.value)} placeholder="Yeni..."
                  className="w-20 bg-surface border border-outline/30 rounded-lg px-2 py-1.5 text-[11px] text-primary focus-glow" autoFocus
                  onKeyDown={(e) => e.key === "Enter" && handleAddSub()} />
                <button onClick={handleAddSub} className="text-text-primary"><span className="material-symbols-outlined text-sm">check</span></button>
              </div>
            )}
          </div>
        </div>

        {/* Note */}
        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.entry_note}</label>
          <input type="text" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t.entry_note_placeholder}
            className="w-full bg-surface border border-outline/30 rounded-xl p-4 font-sans text-sm text-primary focus-glow transition-all duration-300" />
        </div>

        <div className="flex-grow" />

        <button onClick={handleSave}
          disabled={!amount || isNaN(parseFloat(amount)) || parseFloat(amount) <= 0 || !mainCategory}
          className="w-full bg-text-primary hover:bg-text-primary/90 disabled:bg-outline/20 disabled:text-outline text-surface font-sans text-xs font-semibold tracking-widest uppercase py-5 rounded-xl transition-all duration-300 shadow-lg hover:shadow-[0_0_24px_rgba(247,231,206,0.2)] active:scale-[0.98] mt-2">
          {t.entry_save}
        </button>
      </div>
    </div>
  );
}
