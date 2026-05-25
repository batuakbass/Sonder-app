"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { m, AnimatePresence } from "framer-motion";

interface CardActionSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  posterUrl?: string;
  /** İçerik: DNA paneli, durum butonları, puan, kaldır — consumer kendi yapılandırır. */
  children: ReactNode;
}

/**
 * Mobil-first bottom sheet, masaüstünde merkez modal. Portal ile body'ye basılır
 * — böylece kart grid'inin içinde sıkışmaz, scroll/touch event'leri root level
 * çalışır ve DNA radar gibi geniş içerik gerçek alana sahip olur.
 *
 * Performans notları:
 *   - Tek bir backdrop, blur YOK (mobil PWA'da en pahalı CSS).
 *   - Hero poster için object-cover + brightness-50; ayrı blur layer yok.
 *   - Body scroll lock — arka plan grid'i kaymasın.
 *   - overscroll-contain + touch-action: pan-y — scroll trap'i yok.
 */
export default function CardActionSheet({
  open,
  onClose,
  title,
  subtitle,
  posterUrl,
  children,
}: CardActionSheetProps) {
  // ESC ile kapat + body scroll lock
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <m.div
          key="card-action-sheet-root"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[100] flex items-end md:items-center justify-center"
          onClick={(e) => {
            // Portal event'leri React ağacında bubble eder — parent kartın
            // onClick'ine yetişip sheet'i tekrar toggle etmesin
            e.stopPropagation();
            onClose();
          }}
        >
          {/* Backdrop — düz, blur yok (perf) */}
          <div className="absolute inset-0 bg-black/75" />

          {/* Sheet */}
          <m.div
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 32 }}
            className="relative w-full md:w-[440px] md:max-w-[92vw] max-h-[92vh] bg-surface rounded-t-3xl md:rounded-3xl border-t border-border md:border overflow-hidden flex flex-col"
            style={{ boxShadow: "0 -8px 40px rgba(0,0,0,0.4)" }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drag handle (mobil) */}
            <div className="md:hidden flex justify-center pt-2 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-text-tertiary/40" />
            </div>

            {/* Hero — poster bg + title */}
            <div className="relative shrink-0">
              {posterUrl ? (
                <div className="relative h-[180px] md:h-[200px] overflow-hidden">
                  <img
                    src={posterUrl}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover"
                    style={{ filter: "brightness(0.45)" }}
                  />
                  <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-surface to-transparent" />
                  <div className="absolute inset-0 flex items-end p-5">
                    <div className="flex flex-col gap-1 max-w-full">
                      <h2 className="font-sans text-[18px] md:text-[20px] font-bold text-white leading-tight line-clamp-2">
                        {title}
                      </h2>
                      {subtitle && (
                        <p className="font-sans text-[11px] text-white/70 tracking-wide">
                          {subtitle}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="px-5 pt-5 pb-3">
                  <h2 className="font-sans text-[18px] font-bold text-text-primary leading-tight line-clamp-2">
                    {title}
                  </h2>
                  {subtitle && (
                    <p className="font-sans text-[11px] text-text-secondary mt-1 tracking-wide">
                      {subtitle}
                    </p>
                  )}
                </div>
              )}

              {/* Close button */}
              <button
                onClick={onClose}
                className="absolute top-3 right-3 w-9 h-9 rounded-full bg-black/50 hover:bg-black/70 flex items-center justify-center transition-colors z-10"
                aria-label="Kapat"
              >
                <span className="material-symbols-outlined text-white" style={{ fontSize: 20 }}>
                  close
                </span>
              </button>
            </div>

            {/* Scrollable content */}
            <div
              className="flex-1 overflow-y-auto px-5 py-4 [&::-webkit-scrollbar]:w-1 [&::-webkit-scrollbar-thumb]:bg-border/50"
              style={{ overscrollBehavior: "contain", WebkitOverflowScrolling: "touch" }}
            >
              {children}
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
