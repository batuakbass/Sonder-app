"use client";

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { m, type Easing } from 'framer-motion';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const useMedia = (queries: string[], values: number[], defaultValue: number): number => {
  const get = () => {
    if (typeof window === 'undefined') return defaultValue;
    const match = queries.findIndex(q => window.matchMedia(q).matches);
    return values[match] !== undefined ? values[match] : defaultValue;
  };

  const [value, setValue] = useState<number>(get);

  useEffect(() => {
    const handler = () => setValue(get);
    queries.forEach(q => window.matchMedia(q).addEventListener('change', handler));
    return () => queries.forEach(q => window.matchMedia(q).removeEventListener('change', handler));
  }, [queries]);

  return value;
};

const useMeasure = <T extends HTMLElement>() => {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  return [ref, size] as const;
};

const preloadImages = async (urls: string[]): Promise<void> => {
  await Promise.all(
    urls.map(
      src =>
        new Promise<void>(resolve => {
          const img = new Image();
          img.src = src;
          img.onload = img.onerror = () => resolve();
        })
    )
  );
};

export interface MasonryItem {
  id: string;
  img: string;
  url?: string;
  height: number;
  title?: string;
  [key: string]: any;
}

interface GridItem extends MasonryItem {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MasonryGalleryProps {
  items: MasonryItem[];
  ease?: Easing;
  duration?: number;
  stagger?: number;
  animateFrom?: 'bottom' | 'top' | 'left' | 'right' | 'center' | 'random';
  scaleOnHover?: boolean;
  hoverScale?: number;
  blurToFocus?: boolean;
  colorShiftOnHover?: boolean;
  className?: string;
  itemClassName?: string;
  renderItem?: (item: MasonryItem) => React.ReactNode;
  /** Responsive kolon konfigürasyonu — varsayılanlar geriye uyumlu. Keşfet telefonda
   *  tek kolon (büyük, alt alta) için bunları override eder. */
  columnsQueries?: string[];
  columnsValues?: number[];
  columnsDefault?: number;
}

export const MasonryGallery: React.FC<MasonryGalleryProps> = ({
  items,
  ease = 'easeOut' as Easing,
  duration = 0.6,
  stagger = 0.05,
  animateFrom = 'bottom',
  scaleOnHover = true,
  hoverScale = 0.95,
  blurToFocus = true,
  colorShiftOnHover = false,
  className,
  itemClassName,
  renderItem,
  columnsQueries = ['(min-width: 1500px)', '(min-width: 1000px)', '(min-width: 600px)', '(min-width: 400px)'],
  columnsValues = [5, 4, 3, 2],
  columnsDefault = 1,
}) => {
  const columns = useMedia(columnsQueries, columnsValues, columnsDefault);

  const [containerRef, { width }] = useMeasure<HTMLDivElement>();
  const [imagesReady, setImagesReady] = useState(false);
  const seenIds = useRef(new Set<string>());

  const getEntryPosition = (item: GridItem): { x: number; y: number } => {
    let direction: string = animateFrom;
    if (animateFrom === 'random') {
      const dirs = ['top', 'bottom', 'left', 'right'];
      direction = dirs[Math.floor(Math.random() * dirs.length)];
    }
    const containerRect = containerRef.current?.getBoundingClientRect();
    switch (direction) {
      case 'top': return { x: item.x, y: -200 };
      case 'bottom': return { x: item.x, y: (typeof window !== 'undefined' ? window.innerHeight : 800) + 200 };
      case 'left': return { x: -200, y: item.y };
      case 'right': return { x: (typeof window !== 'undefined' ? window.innerWidth : 1200) + 200, y: item.y };
      case 'center': return {
        x: containerRect ? containerRect.width / 2 - item.w / 2 : item.x,
        y: containerRect ? containerRect.height / 2 - item.h / 2 : item.y,
      };
      default: return { x: item.x, y: item.y + 100 };
    }
  };

  useEffect(() => {
    preloadImages(items.map(i => i.img)).then(() => setImagesReady(true));
  }, [items]);

  const { grid, containerHeight } = useMemo(() => {
    if (!width || items.length === 0) return { grid: [] as GridItem[], containerHeight: 0 };

    const colHeights = new Array(columns).fill(0);
    const gap = 16;
    const totalGaps = (columns - 1) * gap;
    const columnWidth = (width - totalGaps) / columns;

    const gridItems = items.map(child => {
      const col = colHeights.indexOf(Math.min(...colHeights));
      const x = col * (columnWidth + gap);
      const height = (child.height / 400) * columnWidth;
      const y = colHeights[col];
      colHeights[col] += height + gap;
      return { ...child, x, y, w: columnWidth, h: height };
    });

    return { grid: gridItems, containerHeight: Math.max(...colHeights) };
  }, [columns, items, width]);

  return (
    <div
      ref={containerRef}
      className={cn('relative w-full', className)}
      style={{ height: containerHeight, minHeight: '400px' }}
    >
      {imagesReady && grid.map((item, index) => {
        const isNew = !seenIds.current.has(item.id);
        if (isNew) seenIds.current.add(item.id);
        const entry = isNew ? getEntryPosition(item) : null;

        return (
          <m.div
            key={item.id}
            initial={isNew ? {
              x: entry!.x,
              y: entry!.y,
              width: item.w,
              height: item.h,
              opacity: 0,
              ...(blurToFocus ? { filter: 'blur(20px)' } : {}),
            } : false}
            animate={{
              x: item.x,
              y: item.y,
              width: item.w,
              height: item.h,
              opacity: 1,
              ...(blurToFocus ? { filter: 'blur(0px)' } : {}),
            }}
            transition={isNew
              ? { duration: 1.2, delay: index * stagger, ease: 'easeOut' }
              : { duration, ease }
            }
            whileHover={scaleOnHover ? { scale: hoverScale } : undefined}
            className={cn(
              'absolute overflow-hidden cursor-pointer rounded-2xl transition-shadow shadow-md hover:shadow-2xl hover:shadow-text-primary/10 group',
              itemClassName
            )}
            style={{
              willChange: 'transform, width, height, opacity, filter',
              border: '1px solid rgba(255,255,255,0.4)',
            }}
            onClick={() => {
              if (!renderItem && item.url) window.open(item.url, '_blank', 'noopener');
            }}
          >
            {renderItem ? renderItem(item) : (
              <>
                <div
                  className="w-full h-full bg-cover bg-center bg-no-repeat"
                  style={{ backgroundImage: `url(${item.img})` }}
                >
                  {colorShiftOnHover && (
                    <div className="absolute inset-0 bg-gradient-to-tr from-black/40 to-black/10 opacity-0 group-hover:opacity-30 pointer-events-none transition-opacity" />
                  )}
                </div>
                {item.title && (
                  <div className="absolute bottom-0 left-0 right-0 p-4 pt-12 bg-gradient-to-t from-black/80 via-black/40 to-transparent opacity-0 hover:opacity-100 transition-opacity duration-300">
                    <p className="text-white text-[11px] font-bold uppercase tracking-[0.1em]">{item.title}</p>
                  </div>
                )}
              </>
            )}
          </m.div>
        );
      })}
    </div>
  );
};

export default MasonryGallery;
