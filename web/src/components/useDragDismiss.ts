import { useState, useRef, useCallback, useEffect } from "react";

interface UseDragDismissReturn {
  dragY: number;
  isDragging: boolean;
  opacity: number;
  style: React.CSSProperties;
  handleTouchStart: (e: React.TouchEvent) => void;
  handleTouchMove: (e: React.TouchEvent) => void;
  handleTouchEnd: () => void;
  handleMouseDown: (e: React.MouseEvent) => void;
}

export function useDragDismiss(onDismiss: () => void, threshold = 100): UseDragDismissReturn {
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startY = useRef(0);
  const isMouseDragging = useRef(false);
  const currentDragY = useRef(0);

  // Keep ref in sync
  useEffect(() => {
    currentDragY.current = dragY;
  }, [dragY]);

  // Touch handlers
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    startY.current = e.touches[0].clientY;
    setIsDragging(true);
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const delta = e.touches[0].clientY - startY.current;
    if (delta > 0) setDragY(delta);
  }, []);

  const handleTouchEnd = useCallback(() => {
    setIsDragging(false);
    const shouldDismiss = currentDragY.current > threshold;
    setDragY(0);
    if (shouldDismiss) {
      // Defer to avoid setState-during-render
      setTimeout(() => onDismiss(), 0);
    }
  }, [threshold, onDismiss]);

  // Mouse handlers
  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    startY.current = e.clientY;
    isMouseDragging.current = true;
    setIsDragging(true);
  }, []);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isMouseDragging.current) return;
      const delta = e.clientY - startY.current;
      if (delta > 0) setDragY(delta);
    };

    const handleMouseUp = () => {
      if (!isMouseDragging.current) return;
      isMouseDragging.current = false;
      setIsDragging(false);
      const shouldDismiss = currentDragY.current > threshold;
      setDragY(0);
      if (shouldDismiss) {
        // Defer to avoid setState-during-render
        setTimeout(() => onDismiss(), 0);
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [threshold, onDismiss]);

  const opacity = Math.max(0, 1 - dragY / 300);
  const style: React.CSSProperties = {
    transform: `translateY(${dragY}px)`,
    transition: isDragging ? "none" : "transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)",
  };

  return {
    dragY, isDragging, opacity, style,
    handleTouchStart, handleTouchMove, handleTouchEnd,
    handleMouseDown,
  };
}
