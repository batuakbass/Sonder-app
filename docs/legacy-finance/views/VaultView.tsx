"use client";

import { useState, useMemo } from "react";
import { useStore, Note } from "@/store/useStore";
import VaultItemRow from "../VaultItemRow";

export default function VaultView() {
  const {
    notes, vaultCategories, activeVaultCategory, setActiveVaultCategory,
    addNote, updateNote, t,
  } = useStore();

  const [searchQuery, setSearchQuery] = useState("");
  const [addText, setAddText] = useState("");
  const [isTaskMode, setIsTaskMode] = useState(true);
  
  // -- Edit State --
  const [editingItem, setEditingItem] = useState<Note | null>(null);

  // Filter notes
  const allCategories = [t.vault_all, ...vaultCategories];
  const filtered = notes
    .filter((n) => activeVaultCategory === t.vault_all || activeVaultCategory === "Tümü" || n.category === activeVaultCategory)
    .filter((n) => !searchQuery || n.title.toLowerCase().includes(searchQuery.toLowerCase()) || n.content.toLowerCase().includes(searchQuery.toLowerCase()));

  // Groups
  const pinned = filtered.filter(n => n.isPinned);
  const unpinned = filtered.filter(n => !n.isPinned);
  
  // Group by category for unpinned
  const groupedUnpinned = useMemo(() => {
    const groups: Record<string, Note[]> = {};
    unpinned.forEach(n => {
      if (!groups[n.category]) groups[n.category] = [];
      groups[n.category].push(n);
    });
    return groups;
  }, [unpinned]);

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addText.trim()) return;
    
    // Default to active category if it's not "All", otherwise "Genel"
    const cat = (activeVaultCategory === t.vault_all || activeVaultCategory === "Tümü") 
                ? (vaultCategories[0] || "Genel") 
                : activeVaultCategory;
                
    addNote(addText.trim(), "", cat, isTaskMode ? "task" : "note");
    setAddText("");
  };

  const handleEditSave = () => {
    if (!editingItem) return;
    updateNote(editingItem.id, { 
      title: editingItem.title, 
      content: editingItem.content 
    });
    setEditingItem(null);
  };

  return (
    <div className="flex flex-col h-full bg-bg page-enter pb-32">
      {/* 1. TOP HEADER */}
      <div className="flex flex-col px-5 pt-6 pb-2 gap-4 sticky top-0 bg-bg/95 backdrop-blur-xl z-20 border-b border-border">
        <div className="flex justify-between items-center">
          <div className="w-8 h-8 rounded-full bg-text-primary/20 flex items-center justify-center overflow-hidden border border-text-primary/30">
            <span className="material-symbols-outlined text-text-primary text-sm">person</span>
          </div>
          <span className="font-sans text-[10px] tracking-[0.3em] font-semibold text-text-primary uppercase">Sondera</span>
          <span className="font-sans text-[10px] tracking-widest text-text-primary/70">TR</span>
        </div>
        
        <div>
          <h1 className="font-sans text-[34px] text-text-primary tracking-tight">{t.vault_title}</h1>
          <p className="font-sans text-xs text-text-secondary mt-1">
            {notes.length} öğe · {notes.filter(n => n.type === 'task' && !n.isCompleted).length} yapılacak
          </p>
        </div>

        {/* 2. SEARCH BAR */}
        <div className="relative mt-2">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 material-symbols-outlined text-text-secondary text-[20px]">search</span>
          <input
            type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.vault_search_placeholder}
            className="w-full bg-surface-raised rounded-xl h-10 pl-10 pr-4 font-sans text-sm text-text-primary placeholder:text-text-secondary/60 focus:outline-none focus:ring-1 focus:ring-secondary/50 transition-all border border-transparent"
          />
        </div>

        {/* 3. CATEGORY CHIPS */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2 mt-2 -mx-5 px-5">
          {allCategories.map((cat) => {
            const isActive = activeVaultCategory === cat;
            return (
              <button
                key={cat}
                onClick={() => setActiveVaultCategory(cat)}
                className={`flex-shrink-0 px-4 h-8 rounded-full font-sans text-[10px] tracking-widest uppercase transition-all duration-300 border ${
                  isActive
                    ? "bg-text-primary text-white border-text-primary font-bold shadow-[0_0_12px_rgba(17,24,39,0.15)]"
                    : "text-text-secondary border-border/30 hover:border-border/60"
                }`}
              >
                {cat}
              </button>
            );
          })}
          <button className="flex-shrink-0 w-8 h-8 rounded-full border border-border/30 flex items-center justify-center text-text-secondary hover:border-border/60 transition-all">
            <span className="material-symbols-outlined text-[14px]">add</span>
          </button>
        </div>
      </div>

      {/* 4. LIST AREA */}
      <div className="flex flex-col flex-1 overflow-y-auto no-scrollbar px-0 relative">
        {notes.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 px-6">
            <span className="material-symbols-outlined text-4xl text-text-secondary/40 mb-4">checklist</span>
            <p className="font-sans text-sm text-text-secondary text-center">{t.vault_empty_hint}</p>
          </div>
        ) : (
          <div className="flex flex-col pb-6">
            {/* Pinned Section */}
            {pinned.length > 0 && (
              <div className="mb-2">
                <div className="px-6 pt-5 pb-2">
                  <span className="font-sans text-[9px] font-bold tracking-[0.15em] uppercase text-text-secondary">
                    SABİTLENMİŞ · {pinned.length}
                  </span>
                </div>
                {pinned.map(item => (
                  <VaultItemRow key={item.id} item={item} onClick={() => setEditingItem(item)} />
                ))}
              </div>
            )}

            {/* Unpinned Grouped by Category */}
            {Object.entries(groupedUnpinned).map(([cat, items]) => (
              <div key={cat} className="mb-2">
                <div className="px-6 pt-5 pb-2">
                  <span className="font-sans text-[9px] font-bold tracking-[0.15em] uppercase text-text-secondary">
                    {cat} · {items.length}
                  </span>
                </div>
                {items.map(item => (
                  <VaultItemRow key={item.id} item={item} onClick={() => setEditingItem(item)} />
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 5. FLOATING ADD INPUT */}
      <div className="fixed bottom-[92px] left-0 w-full px-4 z-40">
        <form 
          onSubmit={handleAddSubmit}
          className="w-full h-14 bg-surface-raised/95 backdrop-blur-xl border border-text-primary/20 shadow-[0_8px_32px_rgba(0,0,0,0.6)] rounded-full flex items-center px-2 gap-2"
        >
          <button 
            type="button"
            onClick={() => setIsTaskMode(!isTaskMode)}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${isTaskMode ? "bg-text-primary/10" : "hover:bg-white/5"}`}
          >
            <span className={`material-symbols-outlined text-[20px] ${isTaskMode ? "text-text-primary icon-filled" : "text-text-secondary"}`}>
              {isTaskMode ? "check_circle" : "notes"}
            </span>
          </button>
          
          <input
            type="text"
            value={addText}
            onChange={(e) => setAddText(e.target.value)}
            placeholder={isTaskMode ? "Yeni yapılacak..." : "Yeni not..."}
            className="flex-1 bg-transparent border-none font-sans text-[15px] text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:ring-0 px-1"
          />
          
          <button 
            type="submit"
            disabled={!addText.trim()}
            className="w-10 h-10 rounded-full bg-text-primary flex items-center justify-center text-text-primary disabled:opacity-50 disabled:bg-[#9CA3AF]/30 transition-all active:scale-95 flex-shrink-0"
          >
            <span className="material-symbols-outlined text-[20px] icon-filled">add</span>
          </button>
        </form>
      </div>

      {/* 6. EDIT BOTTOM SHEET (Inline Modal) */}
      {editingItem && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity" onClick={() => setEditingItem(null)} />
          <div className="relative w-full max-w-[414px] bg-surface-raised border-t border-text-primary/20 rounded-t-[32px] p-6 shadow-float flex flex-col gap-5 animate-in slide-in-from-bottom-full duration-300">
            <div className="w-12 h-1.5 bg-[#D1D5DB] rounded-full mx-auto mb-2" />
            
            <input
              type="text" value={editingItem.title} 
              onChange={(e) => setEditingItem({...editingItem, title: e.target.value})}
              className="w-full bg-transparent border-b border-border/30 pb-3 font-sans text-[17px] font-medium text-text-primary focus:outline-none focus:border-text-primary transition-colors"
            />
            
            <textarea
              value={editingItem.content} 
              onChange={(e) => setEditingItem({...editingItem, content: e.target.value})}
              rows={5}
              placeholder="Not veya detay ekle..."
              className="w-full bg-bg/50 rounded-2xl p-4 font-sans text-sm text-text-primary/80 leading-relaxed resize-none focus:outline-none border border-transparent focus:border-text-primary/30 transition-colors"
            />
            
            <div className="flex justify-end gap-3 mt-2">
              <button onClick={() => setEditingItem(null)} className="px-5 py-3 rounded-xl font-sans text-xs tracking-wide text-text-secondary hover:bg-white/5 transition-colors">
                Kapat
              </button>
              <button onClick={handleEditSave} className="px-6 py-3 rounded-xl bg-text-primary text-white font-sans text-xs tracking-widest uppercase font-bold hover:bg-text-primary/90 shadow-lg shadow-[#111827]/10 active:scale-95 transition-all">
                Kaydet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
