"use client";

import { useEffect, useRef, useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicTrack } from "@/store/useMusicStore";

interface MiniAudioPlayerProps {
  track: MusicTrack;
}

export default function MiniAudioPlayer({ track }: MiniAudioPlayerProps) {
  const { isPlaying, setIsPlaying, activeTrack, setActiveTrack } = useMusicStore();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  const isThisTrackActive = activeTrack?.id === track.id;

  // Ses yönetimi
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isThisTrackActive && isPlaying) {
      setIsLoading(true);
      audio.play().catch(() => setIsPlaying(false)).finally(() => setIsLoading(false));
    } else {
      audio.pause();
    }
  }, [isThisTrackActive, isPlaying, setIsPlaying]);

  // Progress tracking
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => {
      setProgress((audio.currentTime / audio.duration) * 100 || 0);
    };
    const onLoadedMetadata = () => {
      setDuration(audio.duration);
      setIsLoading(false);
    };
    const onEnded = () => {
      setProgress(0);
      setIsPlaying(false);
    };

    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("loadedmetadata", onLoadedMetadata);
    audio.addEventListener("ended", onEnded);

    return () => {
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("loadedmetadata", onLoadedMetadata);
      audio.removeEventListener("ended", onEnded);
    };
  }, [setIsPlaying]);

  const handleToggle = () => {
    if (!track.previewUrl) return;

    if (!isThisTrackActive) {
      // Farklı bir parçayı çalmaya başla
      setActiveTrack(track);
    } else {
      setIsPlaying(!isPlaying);
    }
  };

  const formatTime = (secs: number) => {
    if (!secs || isNaN(secs)) return "0:00";
    const m = Math.floor(secs / 60);
    const s = Math.floor(secs % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const currentTime = duration ? (progress / 100) * duration : 0;
  const isActive = isThisTrackActive && isPlaying;

  return (
    <div className="flex flex-col gap-2">
      <audio
        ref={audioRef}
        src={track.previewUrl || ""}
        preload="none"
      />

      {/* Play/Pause Butonu */}
      <button
        onClick={handleToggle}
        disabled={!track.previewUrl}
        className={`
          flex items-center gap-2.5 px-3 py-2.5 rounded-[12px] transition-all duration-300
          ${track.previewUrl
            ? isActive
              ? "bg-text-primary text-white shadow-md"
              : "bg-black/[0.04] hover:bg-black/[0.08] text-text-primary"
            : "opacity-40 cursor-not-allowed bg-black/[0.02] text-text-tertiary"
          }
        `}
      >
        <AnimatePresence mode="wait">
          {isLoading && isThisTrackActive ? (
            <m.div
              key="loading"
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
            >
               <span className="material-symbols-outlined text-[16px] animate-spin">progress_activity</span>
            </m.div>
          ) : (
            <m.div
              key={isActive ? "pause" : "play"}
              initial={{ opacity: 0, scale: 0.7 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.7 }}
            >
              {isActive
                ? <span className="material-symbols-outlined icon-filled text-[16px]">pause</span>
                : <span className="material-symbols-outlined icon-filled text-[16px]">play_arrow</span>
              }
            </m.div>
          )}
        </AnimatePresence>
        <span className="font-sans text-[11px] font-semibold tracking-wide uppercase">
          {track.previewUrl
            ? isActive
              ? "Duraklatıldı"
              : isThisTrackActive && !isPlaying
                ? "Devam Et"
                : "30s Önizleme"
            : "Önizleme Yok"
          }
        </span>

        {/* Aktif dalga animasyonu */}
        {isActive && (
          <m.div
            className="flex items-center gap-[3px] ml-auto"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
          >
            {[0, 1, 2].map((i) => (
              <m.div
                key={i}
                className="w-[2.5px] bg-white rounded-full"
                animate={{
                  height: ["6px", "14px", "6px"],
                }}
                transition={{
                  duration: 0.6,
                  repeat: Infinity,
                  delay: i * 0.15,
                  ease: "easeInOut",
                }}
              />
            ))}
          </m.div>
        )}
      </button>

      {/* Progress Bar — sadece aktif parçada göster */}
      <AnimatePresence>
        {isThisTrackActive && duration > 0 && (
          <m.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="flex items-center gap-2.5 px-1"
          >
            <span className="font-sans text-[10px] text-text-tertiary font-medium tabular-nums w-6">
              {formatTime(currentTime)}
            </span>
            <div className="flex-1 h-[3px] bg-black/[0.06] rounded-full overflow-hidden relative">
              <m.div
                className="absolute top-0 left-0 h-full bg-text-primary rounded-full"
                style={{ width: `${progress}%` }}
                transition={{ duration: 0.1 }}
              />
            </div>
            <span className="font-sans text-[10px] text-text-tertiary font-medium tabular-nums w-6 text-right">
              {formatTime(duration)}
            </span>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
