"use client";

import { useStore } from "@/store/useStore";

export default function CuratorPlaceholder() {
  const { t } = useStore();

  return (
    <div className="flex flex-col items-center justify-center px-8 py-20 page-enter">
      <div className="w-20 h-20 rounded-full bg-surface-variant border border-outline/30 flex items-center justify-center mb-8">
        <span className="material-symbols-outlined text-3xl text-[#111827]">auto_awesome</span>
      </div>
      <h2 className="font-sans text-3xl text-primary mb-3">{t.curator_title}</h2>
      <p className="font-sans text-[10px] tracking-widest uppercase text-outline mb-8">{t.curator_subtitle}</p>
      <div className="w-12 h-[1px] bg-outline/30 mb-8" />
      <p className="font-sans text-sm text-outline/70 leading-relaxed text-center max-w-[300px]">
        {t.curator_coming_soon}
      </p>
    </div>
  );
}
