"use client";

import { useRef } from "react";
import { m, useMotionValue } from "framer-motion";
import { Note, useStore } from "@/store/useStore";

interface Props {
  item: Note;
  onClick: () => void;
}

export default function VaultItemRow({ item, onClick }: Props) {
  const { toggleNotePin, removeNote, toggleTaskCompletion } = useStore();
  const containerRef = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);

  // Drag eşikleri
  const handleDragEnd = (e: any, info: any) => {
    const offset = info.offset.x;
    if (offset > 80) {
      toggleNotePin(item.id);
    } else if (offset < -80) {
      removeNote(item.id);
    }
  };

  const isTask = item.type === "task";

  return (
    <div className="relative w-full border-b border-outline/10 bg-transparent overflow-hidden group">
      {/* Background Swipe Actions */}
      <div className="absolute inset-y-0 left-0 flex items-center justify-start px-6">
        <span className="material-symbols-outlined text-text-primary opacity-60">push_pin</span>
      </div>
      <div className="absolute inset-y-0 right-0 flex items-center justify-end px-6">
        <span className="material-symbols-outlined text-red-500 opacity-60">delete</span>
      </div>

      <m.div
        ref={containerRef}
        drag="x"
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.4}
        onDragEnd={handleDragEnd}
        style={{ x }}
        className="relative bg-surface w-full flex items-center px-5 py-3 gap-3 min-h-[56px] z-10"
      >
        {/* Checkbox (Task vs Note) */}
        {isTask ? (
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              toggleTaskCompletion(item.id);
            }}
            className={`flex-shrink-0 w-5 h-5 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
              item.isCompleted ? "bg-text-primary/20 border-text-primary" : "border-outline/40 hover:border-text-primary/60"
            }`}
          >
            {item.isCompleted && (
              <span className="material-symbols-outlined text-text-primary text-[14px] font-bold icon-filled pointer-events-none">check</span>
            )}
          </button>
        ) : (
          <div className="flex-shrink-0 w-5 h-5 rounded-full border border-outline/20 flex items-center justify-center">
            {/* Note indicator (empty circle or slight dot) */}
          </div>
        )}

        {/* Content */}
        <button onClick={onClick} className="flex-1 text-left min-w-0 flex flex-col justify-center">
          <span className={`font-sans text-[15px] truncate transition-all duration-300 ${
            isTask && item.isCompleted ? "text-outline/40 line-through" : "text-text-primary"
          }`}>
            {item.title}
          </span>
          {item.content && (
            <span className={`font-sans text-[11px] truncate mt-0.5 transition-all duration-300 ${
              isTask && item.isCompleted ? "text-outline/30 line-through" : "text-text-secondary"
            }`}>
              {item.content.length > 50 ? item.content.slice(0, 50) + "..." : item.content}
            </span>
          )}
        </button>

        {/* Pin Icon */}
        {item.isPinned && (
          <span className="material-symbols-outlined text-text-primary text-[14px] icon-filled ml-2 flex-shrink-0">push_pin</span>
        )}
      </m.div>
    </div>
  );
}
