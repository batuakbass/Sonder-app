"use client";

import { useState } from "react";
import { useStore } from "@/store/useStore";
import { useDragDismiss } from "./useDragDismiss";

export default function AddNoteModal() {
  const { isNoteModalOpen, setIsNoteModalOpen, addNote, vaultCategories, t } = useStore();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [category, setCategory] = useState("");

  const dismiss = () => setIsNoteModalOpen(false);
  const drag = useDragDismiss(dismiss);

  if (!isNoteModalOpen) return null;

  const handleSave = () => {
    if (title.trim()) {
      addNote(title.trim(), content, category || vaultCategories[0] || "Genel");
      dismiss();
      setTitle(""); setContent(""); setCategory("");
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center">
      <div className="absolute inset-0 bg-surface/80 backdrop-blur-md" style={{ opacity: drag.opacity }} onClick={dismiss} />
      <div
        className="relative w-full max-w-[414px] card-gradient border border-outline/30 rounded-t-[32px] p-8 shadow-[0_-20px_40px_rgba(0,0,0,0.5)] flex flex-col gap-6 h-[85vh] modal-enter"
        style={drag.style}
      >
        {/* Drag Handle */}
        <div
          className="w-12 h-1.5 bg-outline/40 rounded-full mx-auto cursor-grab active:cursor-grabbing select-none"
          onTouchStart={drag.handleTouchStart} onTouchMove={drag.handleTouchMove} onTouchEnd={drag.handleTouchEnd}
          onMouseDown={drag.handleMouseDown}
        />

        <h3 className="font-sans text-3xl text-primary mt-2">{t.vault_new_note}</h3>

        {/* Title */}
        <div className="flex flex-col gap-2">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.vault_note_title_placeholder}</label>
          <input
            type="text" value={title} onChange={(e) => setTitle(e.target.value)}
            placeholder={t.vault_note_title_placeholder}
            className="w-full bg-surface border border-outline/30 rounded-xl p-4 font-sans text-lg text-primary focus-glow transition-all"
            autoFocus
          />
        </div>

        {/* Content — Textarea */}
        <div className="flex flex-col gap-2 flex-1">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">
            {t.vault_note_content_placeholder}
          </label>
          <textarea
            value={content} onChange={(e) => setContent(e.target.value)}
            placeholder={t.vault_note_content_placeholder}
            className="w-full flex-1 bg-surface border border-outline/30 rounded-xl p-4 font-sans text-sm text-primary/90 leading-relaxed resize-none focus-glow transition-all no-scrollbar"
          />
        </div>

        {/* Category Selection */}
        <div className="flex flex-col gap-3">
          <label className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.vault_note_category}</label>
          <div className="flex flex-wrap gap-2">
            {vaultCategories.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-4 py-2.5 rounded-xl border font-sans text-xs tracking-wide transition-all duration-300 ${
                  category === cat
                    ? "bg-text-primary text-surface border-text-primary font-semibold shadow-[0_0_16px_rgba(247,231,206,0.15)]"
                    : "border-outline/40 text-outline hover:text-primary"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Save Button */}
        <button
          onClick={handleSave}
          disabled={!title.trim()}
          className="w-full bg-text-primary hover:bg-text-primary/90 disabled:bg-outline/20 disabled:text-outline text-surface font-sans text-xs font-semibold tracking-widest uppercase py-5 rounded-xl transition-all duration-300 shadow-lg hover:shadow-[0_0_24px_rgba(247,231,206,0.2)] active:scale-[0.98]"
        >
          {t.vault_save}
        </button>
      </div>
    </div>
  );
}
