"use client";

import Link from "next/link";
import { useStore } from "@/store/useStore";
import { formatMoney } from "@/store/utils";

function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate().toString().padStart(2, "0")}.${(d.getMonth() + 1).toString().padStart(2, "0")}.${d.getFullYear()}`;
}

export default function AllTransactionsLedger() {
  const transactions = useStore((s) => s.transactions);
  const t = useStore((s) => s.t);

  return (
    <div className="flex flex-col px-6 py-10 page-enter">
      <div className="flex flex-col gap-5 mb-10">
        <Link href="/" className="flex items-center gap-2 text-outline hover:text-primary transition-colors duration-200 w-max">
          <span className="material-symbols-outlined text-sm">arrow_back</span>
          <span className="font-sans text-[10px] tracking-widest uppercase">{t.ledger_back}</span>
        </Link>
        <h2 className="font-sans text-4xl text-primary">{t.journal_all_title}</h2>
        <p className="font-sans text-[10px] tracking-widest uppercase text-outline">{t.ledger_combined}</p>
      </div>

      <div className="flex flex-col">
        {transactions.length === 0 ? (
          <div className="text-center py-12 text-outline font-sans text-sm">{t.ledger_no_transactions}</div>
        ) : (
          transactions.map((tx) => {
            const isIncome = tx.type === "income";
            return (
              <div key={tx.id} className="flex items-start justify-between py-5 border-b custom-divider">
                <div className="flex flex-col gap-1.5 flex-1 min-w-0">
                  <p className="font-sans text-[15px] text-primary truncate">{tx.note || tx.mainCategory}</p>
                  <p className="font-sans text-[10px] tracking-widest uppercase text-outline">
                    {tx.subCategory ? `${tx.mainCategory} › ${tx.subCategory}` : tx.mainCategory}
                  </p>
                  <p className="font-sans text-[11px] text-outline/60">{formatDate(tx.date)}</p>
                </div>
                <div className="flex flex-col items-end gap-1.5 ml-4 flex-shrink-0">
                  <p className={`font-sans text-lg tracking-tight ${isIncome ? "text-emerald-400/90" : "text-red-400/80"}`}>
                    {isIncome ? "+" : "-"} ₺{formatMoney(tx.amount)}
                  </p>
                  <p className="font-sans text-[10px] text-outline/50">
                    Bakiye: ₺{formatMoney(tx.balanceAfter)}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
