"use client";

import { useStore } from "@/store/useStore";
import { formatMoney } from "@/store/utils";
import { motion } from "framer-motion";

export default function GoalsView() {
  const { goals, cashBalance, reorderGoals, claimTopGoal, setIsGoalModalOpen, t } = useStore();

  const activeGoals = goals.filter((g) => !g.isClaimed);
  const claimedGoals = goals.filter((g) => g.isClaimed);

  const moveUp = (index: number) => {
    if (index > 0) reorderGoals(index, index - 1);
  };

  const moveDown = (index: number) => {
    if (index < activeGoals.length - 1) reorderGoals(index, index + 1);
  };

  const topGoal = activeGoals.length > 0 ? activeGoals[0] : null;
  const isTopGoalFunded = topGoal ? cashBalance >= topGoal.targetAmount : false;
  const topGoalProgress = topGoal ? Math.min(100, (cashBalance / topGoal.targetAmount) * 100) : 0;

  return (
    <div className="flex flex-col h-full bg-[#F8F9FA] page-enter pb-32">
      {/* Top Bar */}
      <div className="flex justify-between items-end px-5 pt-8 pb-3 border-b border-[#E5E7EB] sticky top-0 bg-[#F8F9FA]/95 backdrop-blur-xl z-10">
        <div>
          <h2 className="font-sans text-[34px] text-[#111827] tracking-tight leading-none mb-1">{t.goals_title}</h2>
          <p className="font-sans text-[10px] tracking-widest uppercase text-[#6B7280]">{t.goals_subtitle}</p>
        </div>
        <button
          onClick={() => setIsGoalModalOpen(true)}
          className="text-[#6B7280] hover:text-[#111827] transition-colors"
        >
          <span className="material-symbols-outlined text-[24px]">add_circle</span>
        </button>
      </div>

      <div className="flex flex-col px-5 py-6 gap-10">
        
        {/* Top Priority Goal */}
        {topGoal && (
          <section>
            <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#111827] mb-3 flex items-center gap-2">
              <span className="material-symbols-outlined text-[14px] icon-filled">star</span>
              {t.goals_top_priority}
            </h3>
            
            <div className="flex flex-col gap-4 py-6 border-y border-[#E5E7EB]">
              <div className="flex justify-between items-start">
                <div className="flex flex-col gap-1">
                  <span className="font-sans text-[26px] text-[#111827] leading-none">{topGoal.title}</span>
                  <span className="font-sans text-[11px] text-[#6B7280] tracking-wide">
                    ₺{formatMoney(topGoal.targetAmount)} {t.goals_needed}
                  </span>
                </div>
              </div>

              {/* Minimal Progress Bar */}
              <div className="w-full h-[2px] bg-[#F1F5F9] overflow-hidden mt-2">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${topGoalProgress}%` }}
                  transition={{ duration: 1, ease: "easeOut" }}
                  className="h-full bg-[#111827]"
                />
              </div>

              <button
                onClick={claimTopGoal}
                disabled={!isTopGoalFunded}
                className={`w-full py-4 mt-2 font-sans text-[11px] tracking-[0.2em] uppercase font-semibold transition-all duration-300 active:scale-[0.98] rounded-lg ${
                  isTopGoalFunded
                    ? "bg-[#111827] text-white hover:bg-[#374151]"
                    : "bg-[#F1F5F9] text-[#6B7280]/50 cursor-not-allowed"
                }`}
              >
                {isTopGoalFunded ? t.goals_claim : t.goals_insufficient}
              </button>
            </div>
          </section>
        )}

        {/* Reorderable Queue (Flat List) */}
        <section>
          <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] border-b border-[#E5E7EB] pb-2 mb-2">
            {t.goals_queue}
          </h3>
          
          {activeGoals.length <= 1 && topGoal == null ? (
            <div className="text-center text-[#6B7280] text-sm py-8">{t.goals_no_active}</div>
          ) : (
            <div className="flex flex-col">
              {activeGoals.map((goal, index) => {
                if (index === 0) return null; // Skip top goal
                return (
                  <div key={goal.id} className="flex items-center justify-between py-4 border-b border-[#E5E7EB] group">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-sans text-[16px] text-[#111827]">{goal.title}</span>
                      <span className="font-sans text-[12px] text-[#6B7280]">₺{formatMoney(goal.targetAmount)}</span>
                    </div>
                    <div className="flex items-center gap-4">
                      <button onClick={() => moveUp(index)} className="text-[#6B7280] hover:text-[#111827] transition-colors">
                        <span className="material-symbols-outlined text-[20px]">expand_less</span>
                      </button>
                      <button onClick={() => moveDown(index)} className="text-[#6B7280] hover:text-[#111827] transition-colors">
                        <span className="material-symbols-outlined text-[20px]">expand_more</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Claimed Goals (Flat List) */}
        {claimedGoals.length > 0 && (
          <section>
            <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] border-b border-[#E5E7EB] pb-2 mb-2">
              {t.goals_claimed}
            </h3>
            <div className="flex flex-col">
              {claimedGoals.map((goal) => (
                <div key={goal.id} className="flex items-center justify-between py-4 border-b border-[#E5E7EB] opacity-50">
                  <div className="flex items-center gap-3">
                    <span className="material-symbols-outlined text-[#111827] text-[18px] icon-filled">check_circle</span>
                    <span className="font-sans text-[16px] text-[#111827] line-through">{goal.title}</span>
                  </div>
                  <span className="font-sans text-[12px] text-[#6B7280]">₺{formatMoney(goal.targetAmount)}</span>
                </div>
              ))}
            </div>
          </section>
        )}

      </div>
    </div>
  );
}
