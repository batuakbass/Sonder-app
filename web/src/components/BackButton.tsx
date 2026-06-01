"use client";

import { useRouter } from "next/navigation";

/**
 * Detay sayfalarında "Geri" — tarayıcı geçmişi varsa bir önceki ekrana döner,
 * yoksa fallback'e (varsayılan ana sayfa) gider. Sunucu bileşeni detay sayfaları
 * bunu kullanır; eskiden sabit `<Link href="/">` ile hep ana sayfaya atıyordu.
 */
export default function BackButton({
  fallback = "/",
  label = "Geri",
  className = "inline-flex items-center gap-1 text-xs text-text-tertiary hover:text-text-primary transition-colors",
}: {
  fallback?: string;
  label?: string;
  className?: string;
}) {
  const router = useRouter();

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push(fallback);
    }
  };

  return (
    <button type="button" onClick={handleBack} className={className}>
      <span className="material-symbols-outlined text-[16px]">arrow_back</span>
      {label}
    </button>
  );
}
