"use client";

import { useState } from "react";
import { useStore } from "@/store/useStore";
import { useDragDismiss } from "./useDragDismiss";

export default function AddGoalModal() {
  const { isGoalModalOpen, setIsGoalModalOpen, addGoal, t } = useStore();
  const [title, setTitle] = useState("");
  const [targetAmount, setTargetAmount] = useState("");

  const dismiss = () => setIsGoalModalOpen(false);
  const drag = useDragDismiss(dismiss);

  if (!isGoalModalOpen) return null;

  const handleSave = () => {
    const val = parseFloat(targetAmount);
    if (title.trim() && !isNaN(val) && val > 0) {
      addGoal(title.trim(), val);
      dismiss();
      setTitle(""); setTargetAmount("");
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center">
      <div className="absolute inset-0 bg-surface/80 backdrop-blur-md" style={{ opacity: drag.opacity }} onClick={dismiss} />
      <div className="relative w-full max-w-[414px] card-gradient border border-outline/30 rounded-t-[32px] p-8 shadow-[0_-20px_40px_rgba(0,0,0,0.5)] flex flex-col gap-7 modal-enter" style={drag.style}>
        <div className="w-12 h-1.5 bg-outline/40 rounded-full mx-auto cursor-grab active:cursor-grabbing select-none"
          onTouchStart={drag.handleTouchStart} onTouchMove={drag.handleTouchMove} onTouchEnd={drag.handleTouchEnd}
          onMouseDown={drag.handleMouseDown} />

        <h3 className="font-sans text-3xl text-primary mt-2">{t.goals_add_title}</h3>

        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.goals_add_name}</label>
          <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t.goals_add_name_placeholder}
            className="w-full bg-surface border border-outline/30 rounded-xl p-4 font-sans text-sm text-primary focus-glow transition-all duration-300" autoFocus />
        </div>

        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.goals_add_price}</label>
          <div className="relative">
            <span className="absolute left-5 top-1/2 -translate-y-1/2 font-sans text-xl text-outline">₺</span>
            <input type="number" value={targetAmount} onChange={(e) => setTargetAmount(e.target.value)} placeholder="0"
              className="w-full bg-surface border border-outline/30 rounded-xl py-4 pl-12 pr-4 text-xl font-sans text-primary focus-glow transition-all duration-300" />
          </div>
        </div>

        <button onClick={handleSave}
          disabled={!title.trim() || !targetAmount || parseFloat(targetAmount) <= 0}
          className="w-full bg-text-primary hover:bg-text-primary/90 disabled:bg-outline/20 disabled:text-outline text-surface font-sans text-xs font-semibold tracking-widest uppercase py-5 rounded-xl transition-all duration-300 shadow-lg hover:shadow-[0_0_24px_rgba(247,231,206,0.2)] active:scale-[0.98] mt-4">
          {t.goals_add_save}
        </button>
      </div>
    </div>
  );
}
