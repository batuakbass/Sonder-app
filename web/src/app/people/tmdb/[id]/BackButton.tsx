"use client";

import { useRouter } from "next/navigation";

export default function BackButton() {
  const router = useRouter();

  const handleBack = () => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  };

  return (
    <button
      type="button"
      onClick={handleBack}
      className="inline-flex items-center gap-1 text-xs text-text-tertiary hover:text-text-primary transition-colors"
    >
      <span className="material-symbols-outlined text-[16px]">arrow_back</span>
      Geri
    </button>
  );
}
