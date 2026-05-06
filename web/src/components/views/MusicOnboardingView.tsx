"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useMusicStore, MusicArtist } from "@/store/useMusicStore";

// Hazır tür listesi — onboarding için
const MUSIC_GENRES = [
  "Jazz", "Blues", "Soul", "R&B", "Funk",
  "Rock", "Indie Rock", "Alternative", "Post-Rock", "Metal",
  "Pop", "Indie Pop", "Dream Pop", "Synth-pop",
  "Hip-Hop", "Rap", "Lo-fi Hip Hop",
  "Electronic", "Ambient", "Techno", "House",
  "Classical", "Neo-Classical", "Soundtrack",
  "Folk", "Country", "Acoustic",
  "Reggae", "Latin", "Afrobeats",
];

type OnboardingStep = 1 | 2 | 3;

export default function MusicOnboardingView() {
  const {
    tasteProfile,
    addFavoriteGenre,
    removeFavoriteGenre,
    addFavoriteArtist,
    removeFavoriteArtist,
    completeOnboarding,
  } = useMusicStore();

  const [step, setStep] = useState<OnboardingStep>(1);

  // Sanatçı arama state'i
  const [artistQuery, setArtistQuery] = useState("");
  const [artistResults, setArtistResults] = useState<MusicArtist[]>([]);
  const [isSearchingArtist, setIsSearchingArtist] = useState(false);
  const [artistSearchError, setArtistSearchError] = useState<string | null>(null);

  // Adım 1: Tür seçimi tamamlandı mı?
  const isStep1Valid = tasteProfile.favoriteGenres.length >= 2;
  // Adım 2: Sanatçı seçimi artık opsiyonel — direkt geçilebilir

  const handleGenreToggle = (genre: string) => {
    if (tasteProfile.favoriteGenres.includes(genre)) {
      removeFavoriteGenre(genre);
    } else {
      addFavoriteGenre(genre);
    }
  };

  const handleArtistSearch = async (q: string) => {
    setArtistQuery(q);
    if (q.length < 2) {
      setArtistResults([]);
      return;
    }
    setIsSearchingArtist(true);
    setArtistSearchError(null);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}&type=artist&limit=6`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Arama başarısız");
      setArtistResults(data.artists || []);
    } catch (err) {
      setArtistSearchError(err instanceof Error ? err.message : "Arama başarısız");
      setArtistResults([]);
    } finally {
      setIsSearchingArtist(false);
    }
  };

  const handleAddArtist = (artist: MusicArtist) => {
    addFavoriteArtist(artist);
    setArtistQuery("");
    setArtistResults([]);
  };

  const handleFinish = () => {
    completeOnboarding();
  };

  // Adım başlıkları
  const stepMeta: Record<OnboardingStep, { title: string; subtitle: string }> = {
    1: {
      title: "Müzik zevkin nerede?",
      subtitle: "En az 2 tür seç. Bunlar AI'ın seni anlaması için ilk ipuçları.",
    },
    2: {
      title: "Favori sanatçıların?",
      subtitle: "İstersen birkaç sanatçı ekle — ya da atla, türler yeterli.",
    },
    3: {
      title: "Hazırsın.",
      subtitle: "AI seninle tanışmak için sabırsızlanıyor.",
    },
  };

  return (
    <div className="flex flex-col min-h-full bg-[#F8F9FA] px-5 pb-32">
      {/* Üst Bar — Logo + Adım Göstergesi */}
      <div className="sticky top-0 bg-[#F8F9FA]/95 backdrop-blur-xl pt-8 pb-5 z-20">
        <div className="flex items-center justify-between mb-6">
          <h2 className="font-sans text-[28px] text-[#111827] tracking-tight leading-none">
            Küratör
          </h2>
          <div className="flex items-center gap-2">
            {([1, 2, 3] as OnboardingStep[]).map((s) => (
              <div
                key={s}
                className={`rounded-full transition-all duration-300 ${
                  s === step
                    ? "w-6 h-2 bg-[#111827]"
                    : s < step
                    ? "w-2 h-2 bg-[#111827]/40"
                    : "w-2 h-2 bg-[#F1F5F9]"
                }`}
              />
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -20 }}
            transition={{ duration: 0.25 }}
          >
            <p className="font-sans text-[10px] tracking-[0.2em] uppercase text-[#6B7280] mb-1">
              Adım {step} / 3
            </p>
            <h3 className="font-sans text-[22px] text-[#111827] leading-tight">
              {stepMeta[step].title}
            </h3>
            <p className="font-sans text-[13px] text-[#6B7280] mt-1 leading-relaxed">
              {stepMeta[step].subtitle}
            </p>
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Adım İçerikleri */}
      <AnimatePresence mode="wait">
        {/* ── Adım 1: Tür Seçimi ── */}
        {step === 1 && (
          <motion.div
            key="step1"
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -30 }}
            transition={{ duration: 0.3 }}
            className="flex flex-col gap-6 pt-4"
          >
            <div className="flex flex-wrap gap-2">
              {MUSIC_GENRES.map((genre, i) => {
                const isSelected = tasteProfile.favoriteGenres.includes(genre);
                return (
                  <motion.button
                    key={genre}
                    initial={{ opacity: 0, scale: 0.85 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: i * 0.018, type: "spring", stiffness: 300 }}
                    onClick={() => handleGenreToggle(genre)}
                    className={`
                      px-4 py-2.5 rounded-xl font-sans text-[12px] tracking-wide transition-all duration-200 border
                      ${isSelected
                        ? "bg-[#111827]/15 text-[#111827] border-[#111827]/35 shadow-[0_0_0_1px_rgba(247,231,206,0.15)]"
                        : "bg-[#F1F5F9] text-[#6B7280] border-[#E5E7EB] hover:text-[#111827] hover:border-[#D1D5DB]"
                      }
                    `}
                  >
                    {genre}
                  </motion.button>
                );
              })}
            </div>

            {/* Seçim sayacı */}
            <div className="flex items-center justify-between py-4 border-t border-[#E5E7EB]">
              <span className="font-sans text-[12px] text-[#6B7280]">
                {tasteProfile.favoriteGenres.length} tür seçildi
                {!isStep1Valid && (
                  <span className="text-[#D1D5DB]"> · en az 2 gerekli</span>
                )}
              </span>
              <button
                onClick={() => setStep(2)}
                disabled={!isStep1Valid}
                className={`
                  flex items-center gap-2 px-5 py-2.5 rounded-xl font-sans text-[12px] tracking-widest uppercase transition-all
                  ${isStep1Valid
                    ? "bg-[#111827] text-white shadow-[0_4px_16px_rgba(17,24,39,0.15)] hover:scale-[1.02] active:scale-[0.98]"
                    : "bg-[#F1F5F9] text-[#6B7280] cursor-not-allowed"
                  }
                `}
              >
                Devam
                <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
              </button>
            </div>
          </motion.div>
        )}

        {/* ── Adım 2: Sanatçı Arama ── */}
        {step === 2 && (
          <motion.div
            key="step2"
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -30 }}
            transition={{ duration: 0.3 }}
            className="flex flex-col gap-5 pt-4"
          >
            {/* Arama Kutusu */}
            <div className="relative">
              <div className="flex items-center gap-3 bg-[#F1F5F9] border border-[#E5E7EB] rounded-xl px-4 py-3 focus-within:border-[#111827]/40 transition-colors">
                <span className="material-symbols-outlined text-[#6B7280] text-[20px]">
                  search
                </span>
                <input
                  type="text"
                  value={artistQuery}
                  onChange={(e) => handleArtistSearch(e.target.value)}
                  placeholder="Sanatçı adı yaz... (örn: Radiohead)"
                  className="flex-1 bg-transparent font-sans text-[14px] text-[#111827] placeholder:text-[#6B7280]/60 focus:outline-none"
                  autoFocus
                />
                {isSearchingArtist && (
                  <span className="material-symbols-outlined text-[#6B7280] text-[18px] animate-spin">
                    progress_activity
                  </span>
                )}
              </div>

              {/* Arama Sonuçları Dropdown */}
              <AnimatePresence>
                {artistResults.length > 0 && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    className="absolute top-full left-0 right-0 mt-1 bg-[#F1F5F9] border border-[#E5E7EB] rounded-xl overflow-hidden z-30 shadow-float"
                  >
                    {artistResults.map((artist) => {
                      const alreadyAdded = tasteProfile.favoriteArtists.some(
                        (a) => a.id === artist.id
                      );
                      return (
                        <button
                          key={artist.id}
                          onClick={() => !alreadyAdded && handleAddArtist(artist)}
                          disabled={alreadyAdded}
                          className={`
                            w-full flex items-center gap-3 px-4 py-3 border-b border-[#E5E7EB] last:border-0 transition-colors text-left
                            ${alreadyAdded
                              ? "opacity-50 cursor-not-allowed"
                              : "hover:bg-[#F1F5F9]"
                            }
                          `}
                        >
                          <div className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0 bg-[#F1F5F9] border border-[#D1D5DB]">
                            {artist.imageUrl ? (
                              <img
                                src={artist.imageUrl}
                                alt={artist.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <span className="material-symbols-outlined text-[#6B7280] text-[16px]">
                                  person
                                </span>
                              </div>
                            )}
                          </div>
                          <span className="font-sans text-[14px] text-[#111827] flex-1 truncate">
                            {artist.name}
                          </span>
                          <span className="material-symbols-outlined text-[18px] text-[#111827] opacity-50">
                            {alreadyAdded ? "check_circle" : "add_circle"}
                          </span>
                        </button>
                      );
                    })}
                  </motion.div>
                )}
              </AnimatePresence>

              {artistSearchError && (
                <p className="font-sans text-[11px] text-rose-500/70 mt-2 px-1">
                  {artistSearchError}
                </p>
              )}
            </div>

            {/* Eklenen Sanatçılar */}
            {tasteProfile.favoriteArtists.length > 0 && (
              <div className="flex flex-col gap-1">
                <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] mb-2">
                  Eklenenler ({tasteProfile.favoriteArtists.length})
                </p>
                {tasteProfile.favoriteArtists.map((artist) => (
                  <motion.div
                    key={artist.id}
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 10 }}
                    layout
                    className="flex items-center gap-3 py-2.5 border-b border-[#E5E7EB]"
                  >
                    <div className="w-8 h-8 rounded-full overflow-hidden flex-shrink-0 bg-[#F1F5F9]">
                      {artist.imageUrl ? (
                        <img
                          src={artist.imageUrl}
                          alt={artist.name}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <span className="material-symbols-outlined text-[#6B7280] text-[14px]">
                            person
                          </span>
                        </div>
                      )}
                    </div>
                    <span className="font-sans text-[14px] text-[#111827] flex-1 truncate">
                      {artist.name}
                    </span>
                    <button
                      onClick={() => removeFavoriteArtist(artist.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-[#6B7280] hover:text-rose-500/70 transition-colors"
                    >
                      <span className="material-symbols-outlined text-[16px]">close</span>
                    </button>
                  </motion.div>
                ))}
              </div>
            )}

            {/* Boş state */}
            {tasteProfile.favoriteArtists.length === 0 && !artistQuery && (
              <div className="py-8 text-center">
                <span className="material-symbols-outlined text-[#D1D5DB] text-[40px] block mb-3">
                  music_note
                </span>
                <p className="font-sans text-[13px] text-[#6B7280]">
                  Henüz sanatçı eklemedin.
                </p>
              </div>
            )}

            {/* Navigasyon */}
            <div className="flex items-center justify-between pt-4 border-t border-[#E5E7EB]">
              <button
                onClick={() => setStep(1)}
                className="flex items-center gap-1.5 text-[#6B7280] hover:text-[#111827] transition-colors"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                <span className="font-sans text-[12px] tracking-widest uppercase">Geri</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setStep(3)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F1F5F9] border border-[#E5E7EB] text-[#6B7280] font-sans text-[12px] tracking-widest uppercase hover:text-[#111827] hover:border-[#D1D5DB] transition-all"
                >
                  Atla
                </button>
                <button
                  onClick={() => setStep(3)}
                  disabled={tasteProfile.favoriteArtists.length === 0}
                  className={`
                    flex items-center gap-2 px-5 py-2.5 rounded-xl font-sans text-[12px] tracking-widest uppercase transition-all
                    ${tasteProfile.favoriteArtists.length > 0
                      ? "bg-[#111827] text-white shadow-[0_4px_16px_rgba(17,24,39,0.15)] hover:scale-[1.02] active:scale-[0.98]"
                      : "bg-[#F1F5F9] text-[#6B7280] cursor-not-allowed"
                    }
                  `}
                >
                  Devam
                  <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* ── Adım 3: Onay ve Tamamlama ── */}
        {step === 3 && (
          <motion.div
            key="step3"
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -30 }}
            transition={{ duration: 0.3 }}
            className="flex flex-col gap-6 pt-4"
          >
            {/* Özet Kartı */}
            <div className="bg-[#F1F5F9] border border-[#E5E7EB] rounded-2xl p-5 flex flex-col gap-5">
              {/* Türler */}
              <div>
                <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] mb-3">
                  Seçilen Türler
                </p>
                <div className="flex flex-wrap gap-2">
                  {tasteProfile.favoriteGenres.map((g) => (
                    <span
                      key={g}
                      className="px-3 py-1 rounded-lg bg-[#111827]/10 border border-[#111827]/20 font-sans text-[11px] text-[#111827]"
                    >
                      {g}
                    </span>
                  ))}
                </div>
              </div>

              {/* Sanatçılar — sadece en az 1 eklenmişse göster */}
              {tasteProfile.favoriteArtists.length > 0 && (
                <>
                  <div className="h-px bg-[#F1F5F9]" />
                  <div>
                    <p className="font-sans text-[10px] tracking-[0.15em] uppercase text-[#6B7280] mb-3">
                      Favori Sanatçılar
                    </p>
                    <div className="flex flex-col gap-2">
                      {tasteProfile.favoriteArtists.map((a) => (
                        <div key={a.id} className="flex items-center gap-3">
                          <div className="w-7 h-7 rounded-full overflow-hidden bg-[#F1F5F9] flex-shrink-0">
                            {a.imageUrl ? (
                              <img src={a.imageUrl} alt={a.name} className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <span className="material-symbols-outlined text-[#6B7280] text-[12px]">person</span>
                              </div>
                            )}
                          </div>
                          <span className="font-sans text-[13px] text-[#111827]">{a.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Başlat Butonu */}
            <motion.button
              onClick={handleFinish}
              whileTap={{ scale: 0.97 }}
              className="w-full py-4 rounded-2xl bg-[#111827] text-white font-sans text-[13px] tracking-[0.2em] uppercase font-semibold shadow-[0_8px_32px_rgba(17,24,39,0.12)] hover:shadow-[0_12px_40px_rgba(17,24,39,0.15)] transition-shadow"
            >
              Keşfetmeye Başla
            </motion.button>

            {/* Geri */}
            <button
              onClick={() => setStep(2)}
              className="flex items-center gap-1.5 text-[#6B7280] hover:text-[#111827] transition-colors self-start"
            >
              <span className="material-symbols-outlined text-[18px]">arrow_back</span>
              <span className="font-sans text-[12px] tracking-widest uppercase">Geri</span>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
