"use client";

import MusicPlayer, { type Track } from '@/components/ui/music-player-widget';
import Link from 'next/link';

const tracks: Track[] = [
  {
    title: 'Southern Roots Boogie',
    artist: 'Falconer',
    cover: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&q=80&w=600',
    src: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
  },
  {
    title: 'Sax Party',
    artist: 'Ofer Koren',
    cover: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&q=80&w=600',
    src: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-2.mp3',
  },
  {
    title: 'Nonsense',
    artist: 'Raw',
    cover: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=600',
    src: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-3.mp3',
  },
];

export default function MusicDemoPage() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 md:p-12 relative overflow-hidden page-enter">
      {/* Back Button */}
      <Link
        href="/"
        className="absolute top-6 left-6 flex items-center gap-2 px-4 py-2.5 rounded-xl border border-black/5 hover:border-black/10 bg-white/70 backdrop-blur-md text-[#6B7280] hover:text-[#111827] text-xs font-semibold uppercase tracking-wider transition-all shadow-[0_2px_8px_rgba(0,0,0,0.02)] z-50"
      >
        <span className="material-symbols-outlined text-[16px]">arrow_back</span>
        Sondera'ya Dön
      </Link>

      <div className="absolute top-20 text-center max-w-md px-4 pointer-events-none mb-12">
        <span className="font-sans text-[10px] tracking-[0.25em] uppercase text-[#6B7280] font-semibold">
          Sondera Premium
        </span>
        <h1 className="font-sans text-[36px] font-bold text-[#111827] tracking-tight leading-none mt-2">
          Müzik Deneyimi
        </h1>
        <p className="font-sans text-[12px] text-[#6B7280] leading-relaxed mt-2.5">
          Görsel frekans ekolayzırı, akıllı geçiş sesleri ve 3D dönebilen interaktif plak kapağı.
        </p>
      </div>

      {/* Main Music Player Component */}
      <div className="mt-28 md:mt-24 relative z-10 flex items-center justify-center">
        <MusicPlayer tracks={tracks} crossOrigin="anonymous" />
      </div>

      <div className="absolute bottom-6 text-center text-[10px] text-[#86868b] tracking-wider uppercase font-medium pointer-events-none">
        Klavye Kısayolları: Boşluk (Oynat/Dur) · Shift+Sağ/Sol (Sonraki/Önceki) · s (Karıştır) · l (Döngü)
      </div>
    </div>
  );
}
