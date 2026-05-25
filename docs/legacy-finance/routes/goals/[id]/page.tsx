"use client";

import { use } from "react";
import Link from "next/link";
import { useStore } from "@/store/useStore";
import { formatMoney } from "@/store/utils";

export default function GoalDetail({ params }: { params: Promise<{ id: string }> }) {
  const resolvedParams = use(params);
  const { goals, cashBalance, t } = useStore();

  const goal = goals.find((g) => g.id === resolvedParams.id);

  if (!goal) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-20 page-enter">
        <span className="material-symbols-outlined text-outline text-5xl mb-4">search_off</span>
        <p className="font-sans text-sm text-outline">Hedef bulunamadı.</p>
        <Link href="/goals" className="mt-6 font-sans text-xs tracking-widest uppercase text-[#111827] border-b border-[#111827] pb-1">
          ← {t.goals_title}
        </Link>
      </div>
    );
  }

  const percent = Math.min(100, Math.round((cashBalance / goal.targetAmount) * 100));

  return (
    <div className="flex flex-col px-6 py-10 page-enter">
      {/* Header */}
      <div className="flex flex-col gap-5 mb-10">
        <Link href="/goals" className="flex items-center gap-2 text-outline hover:text-primary transition-colors duration-200 w-max">
          <span className="material-symbols-outlined text-sm">arrow_back</span>
          <span className="font-sans text-[10px] tracking-widest uppercase">{t.goals_title}</span>
        </Link>
        <h2 className="font-sans text-4xl text-primary">{goal.title}</h2>
        <p className="font-sans text-sm text-outline/80 leading-loose max-w-sm">
          ₺{formatMoney(goal.targetAmount)} {t.goals_needed}
        </p>
      </div>

      {/* Progress Circle Visual */}
      <div className="relative flex justify-center items-center py-14 border-t border-b custom-divider mb-10">
        <div className="relative w-64 h-64 flex items-center justify-center">
          <svg className="absolute inset-0 w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="48" fill="none" className="stroke-outline/25" strokeWidth="1" />
            <circle
              cx="50" cy="50" r="48" fill="none"
              className="stroke-secondary transition-all duration-1000 ease-out"
              strokeWidth="2"
              strokeDasharray={`${(percent / 100) * 301.59} 301.59`}
            />
          </svg>
          <div className="z-10 text-center flex flex-col items-center">
            <span className="font-sans text-[10px] tracking-widest uppercase text-[#111827] mb-3">{goal.isClaimed ? t.goals_claimed : t.goals_top_priority}</span>
            <div className="font-sans text-3xl text-primary mb-4">₺{formatMoney(goal.targetAmount)}</div>
            <div className="w-8 h-[1px] bg-outline/35 mb-4" />
            <div className="font-sans text-xs text-outline">{percent}%</div>
          </div>
        </div>
        <div className="absolute right-0 bottom-4 font-sans text-[100px] text-surface-variant opacity-40 pointer-events-none select-none tracking-tighter">
          {percent}%
        </div>
      </div>

      {/* Status */}
      <div className="flex justify-center">
        {goal.isClaimed ? (
          <div className="flex items-center gap-3 text-[#111827]">
            <span className="material-symbols-outlined icon-filled">check_circle</span>
            <span className="font-sans text-xl">{t.goals_claimed}</span>
          </div>
        ) : (
          <Link href="/goals" className="font-sans text-xs tracking-widest uppercase text-outline border-b border-outline pb-1 hover:text-[#111827] hover:border-[#111827] transition-colors">
            ← {t.goals_queue}
          </Link>
        )}
      </div>
    </div>
  );
}
