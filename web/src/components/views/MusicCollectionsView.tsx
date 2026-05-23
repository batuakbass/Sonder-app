"use client";

import { useState } from "react";
import { m, AnimatePresence } from "framer-motion";
import {
  useMusicStore,
  MusicCollection,
  CollectionContext,
  COLLECTION_CONTEXT_PRESETS,
} from "@/store/useMusicStore";
import DnaRadarChart from "@/components/DnaRadarChart";
import MusicCollectionDetail from "./MusicCollectionDetail";
import MasonryGallery from "@/components/MasonryGallery";

// Kullanıcının kendi bağlamlarını ekleyip çıkarabileceği seçici
const ALL_CONTEXTS = Object.entries(COLLECTION_CONTEXT_PRESETS) as [
  CollectionContext,
  { label: string; icon: string }
][];

export default function MusicCollectionsView() {
  const {
    collections,
    createCollection,
    activeCollectionId,
    setActiveCollectionId,
  } = useMusicStore();

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newContext, setNewContext] = useState<CollectionContext>("deep-work");
  const [customLabel, setCustomLabel] = useState("");
  const [newDescription, setNewDescription] = useState("");

  // Koleksiyon detay görünümü
  if (activeCollectionId) {
    return <MusicCollectionDetail collectionId={activeCollectionId} />;
  }

  const handleCreate = () => {
    if (!newName.trim()) return;
    const id = createCollection({
      name: newName.trim(),
      context: newContext,
      customContextLabel: newContext === "custom" ? customLabel.trim() : undefined,
      description: newDescription.trim() || undefined,
    });
    setNewName("");
    setNewDescription("");
    setCustomLabel("");
    setNewContext("deep-work");
    setShowCreateModal(false);
    setActiveCollectionId(id);
  };

  const getDNASummary = (col: MusicCollection) => {
    if (!col.dna) return "DNA analizi bekleniyor";
    const energy = col.dna.energy <= 3 ? "sakin" : col.dna.energy <= 6 ? "orta" : "enerjik";
    const mood = col.dna.mood <= 3 ? "melankolik" : col.dna.mood <= 6 ? "nötr" : "pozitif";
    const tags = [...(col.dna.atmosphere || []), ...(col.dna.instruments || [])].slice(0, 2);
    return [energy, mood, ...tags].join(" · ");
  };

  return (
    <div className="flex flex-col min-h-full bg-bg pb-32">
      {/* Header */}
      <div className="sticky top-0 bg-bg/95 backdrop-blur-xl z-20 border-b border-border px-5 pt-7 pb-5">
        <div className="flex justify-between items-center">
          <div>
            <h2 className="font-sans text-[28px] text-text-primary tracking-tight leading-none">
              Koleksiyonlar
            </h2>
            <p className="font-sans text-[10px] tracking-[0.2em] uppercase text-text-secondary mt-1">
              {collections.length} koleksiyon
            </p>
          </div>
          <button
            onClick={() => setShowCreateModal(true)}
            className="w-10 h-10 rounded-xl bg-text-primary/10 border border-text-primary/20 flex items-center justify-center text-text-primary hover:bg-text-primary/20 transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">add</span>
          </button>
        </div>
      </div>

      <div className="px-5 pt-5 flex flex-col gap-3">
        {/* Boş state */}
        {collections.length === 0 && (
          <m.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="py-14 flex flex-col items-center gap-4 text-center"
          >
            <div className="w-16 h-16 rounded-full bg-surface-raised border border-border flex items-center justify-center">
              <span className="material-symbols-outlined text-text-secondary text-[28px]">library_music</span>
            </div>
            <div>
              <p className="font-sans text-[18px] text-text-primary mb-1">Henüz koleksiyon yok</p>
              <p className="font-sans text-[12px] text-text-secondary leading-relaxed max-w-[220px]">
                Favori şarkılarını DNA'larına göre gruplandır.
              </p>
            </div>
            <button
              onClick={() => setShowCreateModal(true)}
              className="flex items-center gap-2 px-5 py-3 rounded-xl bg-text-primary text-white font-sans text-[12px] tracking-widest uppercase font-semibold"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              İlk Koleksiyonu Oluştur
            </button>
          </m.div>
        )}

        {/* Koleksiyon Listesi (Masonry) */}
        <AnimatePresence>
          {collections.length > 0 && (
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              <MasonryGallery
                items={collections.map((col, index) => ({
                  id: col.id,
                  img: col.coverArtUrl || "https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?auto=format&fit=crop&q=80&w=600",
                  height: index % 2 === 0 ? 300 : 220,
                  title: col.name,
                  originalItem: col
                }))}
                animateFrom="bottom"
                blurToFocus={true}
                stagger={0.06}
                scaleOnHover={true}
                colorShiftOnHover={true}
                itemClassName="shadow-[0_8px_30px_rgba(17,24,39,0.08)]"
                renderItem={(mItem) => {
                  const col = mItem.originalItem as MusicCollection;
                  const ctx = COLLECTION_CONTEXT_PRESETS[col.context];
                  const trackCount = col.trackIds.length;

                  return (
                    <div 
                      className="w-full h-full relative group"
                      onClick={() => setActiveCollectionId(col.id)}
                    >
                      {/* Arka plan / Kapak */}
                      <div
                        className="absolute inset-0 bg-cover bg-center transition-transform duration-500 group-hover:scale-105"
                        style={{ backgroundImage: `url(${mItem.img})` }}
                      />
                      {/* Karanlık Gradyan */}
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent" />

                      {/* DNA Radar (Eğer varsa kapağın ortasında ufak bir overlay olarak) */}
                      {col.dna && (
                        <div className="absolute top-4 right-4 bg-white/10 backdrop-blur-md rounded-full p-1 opacity-60 group-hover:opacity-100 transition-opacity">
                           <DnaRadarChart dna={col.dna} size={40} showLabels={false} animated={false} />
                        </div>
                      )}

                      {/* İçerik */}
                      <div className="absolute bottom-0 left-0 right-0 p-5 flex flex-col">
                        <span className="font-sans text-[18px] text-white font-bold leading-tight mb-1">
                          {col.name}
                        </span>
                        <span className="font-sans text-[10px] tracking-[0.14em] uppercase text-white/70">
                          {col.context === "custom" ? col.customContextLabel || "Özel" : ctx.label}
                          {trackCount > 0 && ` · ${trackCount} parça`}
                        </span>
                        {col.dna && (
                          <span className="font-sans text-[10px] text-white/50 mt-2 truncate max-w-full">
                            {getDNASummary(col)}
                          </span>
                        )}
                        {!col.dna && trackCount === 0 && (
                          <span className="font-sans text-[10px] text-white/40 mt-2">
                            Şarkı eklemeye başla
                          </span>
                        )}
                      </div>
                    </div>
                  );
                }}
              />
            </m.div>
          )}
        </AnimatePresence>
      </div>

      {/* Koleksiyon Oluşturma Modalı */}
      <AnimatePresence>
        {showCreateModal && (
          <>
            <m.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCreateModal(false)}
              className="fixed inset-0 bg-bg/70 backdrop-blur-sm z-40"
            />
            <m.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", stiffness: 280, damping: 30 }}
              className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[414px] z-50 bg-surface-raised border-t border-border rounded-t-3xl px-5 pt-6 pb-10"
            >
              {/* Tutaç */}
              <div className="w-10 h-1 bg-surface-raised rounded-full mx-auto mb-6" />

              <h3 className="font-sans text-[22px] text-text-primary mb-5 text-center">
                Yeni Koleksiyon
              </h3>

              <div className="flex flex-col gap-4">
                {/* İsim */}
                <div>
                  <label className="font-sans text-[10px] tracking-widest uppercase text-text-secondary block mb-2">
                    Koleksiyon Adı
                  </label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="örn: Gece Çalışma, Sabah Koşusu..."
                    autoFocus
                    className="w-full bg-bg border border-border rounded-xl px-4 py-3 font-sans text-[14px] text-text-primary focus:outline-none focus:border-text-primary/40 placeholder:text-text-secondary/50"
                  />
                </div>

                {/* Bağlam Seçici — Şablonlar + Ekle/Çıkar */}
                <div>
                  <label className="font-sans text-[10px] tracking-widest uppercase text-text-secondary block mb-2">
                    Bağlam
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {ALL_CONTEXTS.map(([key, cfg]) => (
                      <button
                        key={key}
                        onClick={() => setNewContext(key)}
                        className={`
                          flex items-center gap-1.5 px-3 py-2 rounded-xl border font-sans text-[11px] transition-all
                          ${newContext === key
                            ? "bg-text-primary/15 border-text-primary/30 text-text-primary"
                            : "bg-bg border-border text-text-secondary hover:border-[#D1D5DB]"
                          }
                        `}
                      >
                        <span className="material-symbols-outlined text-[14px]">{cfg.icon}</span>
                        {cfg.label}
                      </button>
                    ))}
                  </div>

                  {/* Özel bağlam adı */}
                  {newContext === "custom" && (
                    <m.input
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      type="text"
                      value={customLabel}
                      onChange={(e) => setCustomLabel(e.target.value)}
                      placeholder="Özel bağlam adı..."
                      className="mt-2 w-full bg-bg border border-border rounded-xl px-4 py-3 font-sans text-[13px] text-text-primary focus:outline-none focus:border-text-primary/40 placeholder:text-text-secondary/50"
                    />
                  )}
                </div>

                {/* Açıklama (opsiyonel) */}
                <div>
                  <label className="font-sans text-[10px] tracking-widest uppercase text-text-secondary block mb-2">
                    Açıklama <span className="opacity-50">(opsiyonel)</span>
                  </label>
                  <input
                    type="text"
                    value={newDescription}
                    onChange={(e) => setNewDescription(e.target.value)}
                    placeholder="Bu koleksiyon ne için?"
                    className="w-full bg-bg border border-border rounded-xl px-4 py-3 font-sans text-[13px] text-text-primary focus:outline-none focus:border-text-primary/40 placeholder:text-text-secondary/50"
                  />
                </div>

                {/* Oluştur Butonu */}
                <button
                  onClick={handleCreate}
                  disabled={!newName.trim()}
                  className={`
                    w-full py-4 rounded-2xl font-sans text-[13px] tracking-[0.15em] uppercase font-semibold transition-all
                    ${newName.trim()
                      ? "bg-text-primary text-white shadow-[0_4px_20px_rgba(17,24,39,0.15)] hover:scale-[1.01] active:scale-[0.99]"
                      : "bg-surface-raised text-text-secondary cursor-not-allowed"
                    }
                  `}
                >
                  Oluştur
                </button>
              </div>
            </m.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
