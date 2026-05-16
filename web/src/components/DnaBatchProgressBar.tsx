"use client";

import { m } from "framer-motion";

export type DnaBatchStatus = "queued" | "running" | "completed" | "failed";

export interface DnaBatchProgressBarProps {
  processed: number;
  total: number;
  failedCount: number;
  status: DnaBatchStatus;
  /** Opsiyonel hata mesajı; failed durumunda gösterilir. */
  errorMessage?: string;
}

function statusLabel(status: DnaBatchStatus, processed: number, total: number, failedCount: number): string {
  if (status === "queued") return "DNA analizi sıraya alındı...";
  if (status === "running") {
    return total > 0
      ? `DNA analizi: ${processed}/${total}`
      : "DNA analizi çalışıyor...";
  }
  if (status === "completed") {
    const success = Math.max(0, processed - failedCount);
    return failedCount > 0
      ? `Tamamlandı (${success} başarılı, ${failedCount} başarısız)`
      : `Tamamlandı (${success} başarılı)`;
  }
  if (status === "failed") return "Analiz başarısız oldu.";
  return "";
}

function barColor(status: DnaBatchStatus): string {
  if (status === "failed") return "bg-rose-500";
  if (status === "completed") return "bg-emerald-500";
  return "bg-gradient-to-r from-emerald-500 to-[#111827]";
}

export default function DnaBatchProgressBar({
  processed,
  total,
  failedCount,
  status,
  errorMessage,
}: DnaBatchProgressBarProps) {
  const safeTotal = total > 0 ? total : 0;
  const pct = safeTotal === 0
    ? status === "completed" ? 100 : status === "queued" ? 5 : 10
    : Math.min(100, Math.round((processed / safeTotal) * 100));

  return (
    <div className="w-full p-3 bg-[#F8F9FA] rounded-xl border border-[#E5E7EB]">
      <div className="flex items-center justify-between mb-2">
        <p className="font-sans text-[11px] text-[#374151]">
          {statusLabel(status, processed, safeTotal, failedCount)}
        </p>
        {safeTotal > 0 && (
          <p className="font-sans text-[10px] text-[#9CA3AF]">
            %{pct}
          </p>
        )}
      </div>
      <div className="w-full bg-[#E5E7EB] rounded-full h-1.5 overflow-hidden">
        <m.div
          className={`${barColor(status)} h-full rounded-full`}
          initial={false}
          animate={{ width: `${pct}%` }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>
      {status === "failed" && errorMessage && (
        <p className="mt-2 font-sans text-[10px] text-rose-500">{errorMessage}</p>
      )}
    </div>
  );
}
