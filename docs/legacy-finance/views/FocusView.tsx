"use client";

import { useState, useEffect } from "react";
import { useStore, FocusTask } from "@/store/useStore";
import { m, AnimatePresence } from "framer-motion";

const TreeSVG = ({ progress }: { progress: number }) => {
  let stage = 1;
  if (progress >= 25 && progress < 50) stage = 2;
  else if (progress >= 50 && progress < 85) stage = 3;
  else if (progress >= 85) stage = 4;

  return (
    <div className="relative w-48 h-48 flex items-end justify-center mb-6">
      <AnimatePresence mode="wait">
        {stage === 1 && (
          <m.svg key="stage1" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.8 }} className="w-10 h-10 text-text-secondary mb-4" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 22 L12 18 C12 18, 10 16, 12 14 C14 16, 12 18, 12 18 Z" />
            <circle cx="12" cy="12" r="2" />
          </m.svg>
        )}
        {stage === 2 && (
          <m.svg key="stage2" initial={{ opacity: 0, scale: 0.8, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.8 }} className="w-20 h-20 text-text-tertiary mb-4" viewBox="0 0 24 24" fill="none">
            <path d="M12 22 L12 12 M12 12 C10 12, 7 10, 7 8 M12 12 C14 12, 17 10, 17 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            <circle cx="7" cy="7" r="2" fill="currentColor" />
            <circle cx="17" cy="7" r="2" fill="currentColor" />
            <circle cx="12" cy="5" r="2" fill="currentColor" />
          </m.svg>
        )}
        {stage === 3 && (
          <m.svg key="stage3" initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }} className="w-32 h-32 text-[#E8C896] mb-2" viewBox="0 0 24 24" fill="none">
            <path d="M12 22 L12 8 M12 15 L7 11 M12 13 L17 9 M12 8 L8 4 M12 8 L16 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            <path d="M7 11 C4 9 4 5 7 5 C10 5 10 9 7 11 Z" fill="currentColor" opacity="0.6" />
            <path d="M17 9 C14 7 14 3 17 3 C20 3 20 7 17 9 Z" fill="currentColor" opacity="0.6" />
            <path d="M12 5 C9 5 9 1 12 1 C15 1 15 5 12 5 Z" fill="currentColor" opacity="0.8" />
          </m.svg>
        )}
        {stage === 4 && (
          <m.svg key="stage4" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="w-48 h-48 text-text-primary" viewBox="0 0 24 24" fill="none">
            <path d="M12 22 L12 8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
            <path d="M12 18 C7 18 3 13 6 8 C8 5 16 5 18 8 C21 13 17 18 12 18 Z" fill="currentColor" opacity="0.9"/>
            <path d="M12 12 C9 12 6 9 8 5 C10 2 14 2 16 5 C18 9 15 12 12 12 Z" fill="currentColor" opacity="0.6"/>
            <path d="M12 7 C10 7 8 5 9 3 C10 1 14 1 15 3 C16 5 14 7 12 7 Z" fill="currentColor" opacity="0.4"/>
          </m.svg>
        )}
      </AnimatePresence>
    </div>
  );
};

export default function FocusView() {
  const { focusTasks, focusSessions, addFocusTask, activeTimerMode, setActiveTimerMode, addFocusSession } = useStore();
  
  const [timeLeft, setTimeLeft] = useState(25 * 60);
  const [totalTime, setTotalTime] = useState(25 * 60);
  const [elapsedTime, setElapsedTime] = useState(0);
  const [isRunning, setIsRunning] = useState(false);
  
  const [selectedTaskId, setSelectedTaskId] = useState<string>("");
  const [showTaskSelector, setShowTaskSelector] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState("");
  const [newTaskCategory, setNewTaskCategory] = useState<FocusTask["category"]>("Ders");
  
  const [showCustomTime, setShowCustomTime] = useState(false);
  const [customMins, setCustomMins] = useState("30");

  const [showStats, setShowStats] = useState(false);

  const activeTasks = focusTasks.filter(t => !t.isCompleted);
  const selectedTask = activeTasks.find(t => t.id === selectedTaskId);

  // BUGFIX: interval updates ONLY local states
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isRunning) {
      interval = setInterval(() => {
        if (activeTimerMode === "timer") {
          setTimeLeft((prev) => prev - 1);
        } else {
          setElapsedTime((prev) => prev + 1);
        }
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isRunning, activeTimerMode]);

  // BUGFIX: Separate useEffect for handling timer completion (no render-loop conflicts)
  useEffect(() => {
    if (activeTimerMode === "timer" && isRunning && timeLeft <= 0) {
      setIsRunning(false);
      addFocusSession(Math.round(totalTime / 60), selectedTask);
      setTimeLeft(totalTime);
    }
  }, [timeLeft, isRunning, activeTimerMode, totalTime, selectedTask, addFocusSession]);

  const toggleTimer = () => setIsRunning(!isRunning);
  
  const resetTimer = () => {
    setIsRunning(false);
    if (activeTimerMode === "timer") {
      setTimeLeft(totalTime);
    } else {
      setElapsedTime(0);
    }
  };

  const handleStopwatchFinish = () => {
    setIsRunning(false);
    if (elapsedTime > 60) {
      addFocusSession(Math.round(elapsedTime / 60), selectedTask);
    }
    setElapsedTime(0);
  };

  const setDuration = (mins: number) => {
    if (isRunning) return;
    const secs = mins * 60;
    setTotalTime(secs);
    setTimeLeft(secs);
    setShowCustomTime(false);
  };

  const setCustomDuration = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = parseInt(customMins);
    if (!isNaN(mins) && mins > 0) {
      setDuration(mins);
    }
  };

  const formatTime = (seconds: number) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, "0");
    const s = (seconds % 60).toString().padStart(2, "0");
    return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
  };

  const handleAddTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (newTaskTitle.trim()) {
      addFocusTask(newTaskTitle.trim(), newTaskCategory);
      setNewTaskTitle("");
    }
  };

  const progress = activeTimerMode === "timer" 
    ? ((totalTime - timeLeft) / totalTime) * 100
    : Math.min((elapsedTime / 3600) * 100, 100);

  // Stats View Renderer
  if (showStats) {
    const totalMins = focusSessions.reduce((acc, s) => acc + s.durationMinutes, 0);
    const totalHrs = (totalMins / 60).toFixed(1);
    
    const catData: Record<string, number> = {};
    focusSessions.forEach(s => {
      const cat = s.category || "Diğer";
      catData[cat] = (catData[cat] || 0) + s.durationMinutes;
    });

    const catColors: Record<string, string> = {
      "Ders": "bg-[#4B88DF]", "Proje": "bg-text-primary", "Kitap": "bg-[#40C08B]", "Kodlama": "bg-[#9A60E6]", "Diğer": "bg-[#6A7185]"
    };

    return (
      <m.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="flex flex-col h-full bg-bg page-enter pb-32">
        <div className="flex justify-between items-center px-5 pt-8 pb-3 border-b border-border sticky top-0 bg-bg/95 backdrop-blur-xl z-20">
          <button onClick={() => setShowStats(false)} className="text-text-secondary flex items-center gap-1 hover:text-text-primary transition-colors">
            <span className="material-symbols-outlined text-[20px]">arrow_back</span>
          </button>
          <h2 className="font-sans text-[22px] text-text-primary absolute left-1/2 -translate-x-1/2">Odak Geçmişi</h2>
          <div className="w-10"></div>
        </div>

        <div className="flex flex-col px-5 py-6 gap-8">
          <section className="flex flex-col items-center justify-center py-8 bg-surface-raised/50 border border-border rounded-3xl">
            <span className="font-sans text-[11px] uppercase tracking-[0.2em] text-text-secondary mb-3">Toplam Odak</span>
            <span className="font-sans text-[56px] leading-none text-text-primary mb-2">{totalHrs} <span className="text-[20px] text-text-secondary">saat</span></span>
            <span className="font-sans text-[13px] text-text-secondary bg-surface-raised px-4 py-1.5 rounded-full">{focusSessions.length} Oturum</span>
          </section>

          <section>
            <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary border-b border-border pb-2 mb-5">Kategori Dağılımı</h3>
            {totalMins > 0 ? (
              <>
                <div className="w-full h-2.5 rounded-full bg-surface-raised flex overflow-hidden mb-5">
                  {Object.entries(catData).map(([cat, mins]) => (
                      <div key={cat} style={{ width: `${(mins / totalMins) * 100}%` }} className={`h-full ${catColors[cat] || "bg-gray-500"} transition-all duration-1000`} />
                  ))}
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-3">
                  {Object.entries(catData).map(([cat, mins]) => (
                    <div key={cat} className="flex items-center gap-2">
                      <div className={`w-2.5 h-2.5 rounded-full ${catColors[cat] || "bg-gray-500"}`} />
                      <span className="font-sans text-[13px] text-text-primary">{cat}</span>
                      <span className="font-sans text-[11px] text-text-secondary">({Math.round((mins / totalMins)*100)}%)</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-sm text-text-secondary text-center py-4">Kayıtlı veri bulunamadı.</div>
            )}
          </section>

          <section>
            <h3 className="font-sans text-[10px] tracking-[0.15em] uppercase text-text-secondary border-b border-border pb-2 mb-2">Oturumlar</h3>
            <div className="flex flex-col">
              {focusSessions.length === 0 ? (
                <div className="py-8 text-center text-text-secondary text-sm font-sans">Henüz odak oturumu yok.</div>
              ) : (
                focusSessions.map((session) => (
                  <div key={session.id} className="flex items-center justify-between py-4 border-b border-border">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-sans text-[16px] text-text-primary">{session.taskTitle || "Serbest Odaklanma"}</span>
                      <div className="flex items-center gap-2">
                        <span className="font-sans text-[10px] uppercase tracking-widest text-text-secondary flex items-center gap-1">
                          <span className={`w-1.5 h-1.5 rounded-full ${catColors[session.category || "Diğer"]}`} />
                          {session.category || "Diğer"}
                        </span>
                        <span className="font-sans text-[10px] text-text-secondary">·</span>
                        <span className="font-sans text-[10px] text-text-secondary">{new Date(session.date).toLocaleDateString("tr-TR", { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'})}</span>
                      </div>
                    </div>
                    <span className="font-sans text-[20px] text-[#E8C896]">{session.durationMinutes} dk</span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </m.div>
    );
  }

  // Main View Renderer
  return (
    <div className="flex flex-col h-full bg-bg page-enter pb-32">
      <div className="flex flex-col px-5 pt-8 pb-3 border-b border-border sticky top-0 bg-bg/95 backdrop-blur-xl z-20 gap-4">
        <div className="flex justify-between items-end">
          <div>
            <h2 className="font-sans text-[34px] text-text-primary tracking-tight leading-none mb-1">Odak</h2>
            <p className="font-sans text-[10px] tracking-[0.2em] uppercase text-text-secondary">Büyüyen Orman</p>
          </div>
          
          <div className="flex items-center gap-3">
            <button onClick={() => !isRunning && setShowStats(true)} disabled={isRunning} className="w-10 h-10 flex items-center justify-center rounded-xl text-text-secondary hover:text-text-primary bg-surface-raised border border-border disabled:opacity-50">
               <span className="material-symbols-outlined text-[20px]">bar_chart</span>
            </button>
            <div className="flex bg-surface-raised p-1 rounded-xl border border-border">
              <button disabled={isRunning} onClick={() => setActiveTimerMode("timer")} className={`px-3 py-1.5 rounded-lg font-sans text-[11px] tracking-widest uppercase transition-colors ${activeTimerMode === "timer" ? "bg-bg text-text-primary shadow-md" : "text-text-secondary"} ${isRunning && 'opacity-50'}`}>Timer</button>
              <button disabled={isRunning} onClick={() => setActiveTimerMode("stopwatch")} className={`px-3 py-1.5 rounded-lg font-sans text-[11px] tracking-widest uppercase transition-colors ${activeTimerMode === "stopwatch" ? "bg-bg text-text-primary shadow-md" : "text-text-secondary"} ${isRunning && 'opacity-50'}`}>Sayaç</button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col items-center px-5 py-6 gap-8">
        <div className="w-full max-w-sm relative z-10">
          {!showTaskSelector ? (
            <button onClick={() => !isRunning && setShowTaskSelector(true)} disabled={isRunning} className={`w-full py-4 px-5 rounded-2xl border border-border flex items-center justify-between transition-colors ${isRunning ? 'opacity-50 cursor-not-allowed' : 'hover:bg-surface-raised bg-bg'}`}>
              <div className="flex items-center gap-3 truncate">
                <span className="material-symbols-outlined text-text-secondary text-[20px]">psychology</span>
                <span className="font-sans text-[15px] text-text-primary truncate">{selectedTask ? selectedTask.title : "Serbest Odaklanma"}</span>
              </div>
              {!isRunning && <span className="material-symbols-outlined text-text-secondary text-[20px]">expand_more</span>}
            </button>
          ) : (
            <div className="w-full bg-surface-raised border border-border rounded-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
              <div className="flex justify-between items-center p-4 border-b border-border">
                <span className="font-sans text-[11px] tracking-[0.15em] uppercase text-text-secondary">Odak Görevi Seç</span>
                <button onClick={() => setShowTaskSelector(false)} className="text-text-secondary hover:text-text-primary"><span className="material-symbols-outlined text-[20px]">close</span></button>
              </div>
              <div className="max-h-48 overflow-y-auto">
                <button onClick={() => { setSelectedTaskId(""); setShowTaskSelector(false); }} className={`w-full text-left px-5 py-4 border-b border-border/50 font-sans text-[15px] hover:bg-bg transition-colors ${selectedTaskId === "" ? "text-text-primary" : "text-text-primary"}`}>Serbest Odaklanma (Görev Yok)</button>
                {activeTasks.map(task => (
                  <button key={task.id} onClick={() => { setSelectedTaskId(task.id); setShowTaskSelector(false); }} className={`w-full flex justify-between items-center px-5 py-4 border-b border-border/50 hover:bg-bg transition-colors ${selectedTaskId === task.id ? "text-text-primary" : "text-text-primary"}`}>
                    <span className="font-sans text-[15px] truncate">{task.title}</span>
                    <span className="font-sans text-[10px] uppercase tracking-widest text-text-secondary">{task.category}</span>
                  </button>
                ))}
              </div>
              <form onSubmit={handleAddTask} className="flex flex-col p-3 bg-bg/50 gap-2">
                <div className="flex gap-2">
                  <input type="text" value={newTaskTitle} onChange={(e) => setNewTaskTitle(e.target.value)} placeholder="Yeni Görev..." className="flex-1 bg-surface-raised border border-border rounded-lg px-3 py-2 text-[13px] font-sans text-text-primary focus:outline-none focus:border-text-primary/50" />
                  <select value={newTaskCategory} onChange={(e) => setNewTaskCategory(e.target.value as any)} className="bg-surface-raised border border-border rounded-lg px-2 py-2 text-[12px] font-sans text-text-secondary focus:outline-none">
                    <option value="Ders">Ders</option>
                    <option value="Proje">Proje</option>
                    <option value="Kitap">Kitap</option>
                    <option value="Kodlama">Kod</option>
                  </select>
                </div>
                <button type="submit" disabled={!newTaskTitle.trim()} className="bg-surface-raised text-text-primary py-2 rounded-lg font-sans text-[11px] tracking-widest uppercase hover:bg-text-primary hover:text-text-primary transition-colors disabled:opacity-50">Ekle</button>
              </form>
            </div>
          )}
        </div>

        <TreeSVG progress={progress} />

        <div className="flex flex-col items-center">
          <span className="font-sans text-[72px] tracking-tight text-text-primary tabular-nums leading-none mb-3 drop-shadow-lg">
            {formatTime(activeTimerMode === "timer" ? timeLeft : elapsedTime)}
          </span>
          <span className="font-sans text-[11px] tracking-[0.3em] uppercase text-text-secondary">
            {isRunning ? (activeTimerMode === "timer" ? "Odaklanılıyor" : "Süre Akıyor") : "Hazır"}
          </span>
        </div>

        <div className="flex items-center gap-8 mt-2">
          {activeTimerMode === "timer" ? (
            <button onClick={resetTimer} className="w-14 h-14 rounded-full border border-border flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface-raised transition-all"><span className="material-symbols-outlined text-[24px]">replay</span></button>
          ) : (
            <button onClick={handleStopwatchFinish} disabled={!isRunning && elapsedTime === 0} className="w-14 h-14 rounded-full border border-border flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-surface-raised transition-all disabled:opacity-50"><span className="material-symbols-outlined text-[24px]">stop</span></button>
          )}
          <button onClick={toggleTimer} className={`w-20 h-20 rounded-full flex items-center justify-center transition-all ${isRunning ? "bg-surface-raised border border-border text-text-primary" : "bg-text-primary text-white shadow-lg shadow-[#111827]/15 hover:bg-[#374151] hover:scale-105"}`}>
            <span className="material-symbols-outlined text-[36px] icon-filled">{isRunning ? "pause" : "play_arrow"}</span>
          </button>
        </div>

        {activeTimerMode === "timer" && (
          <div className="flex flex-col items-center gap-4 mt-4">
            <div className="flex flex-wrap justify-center gap-3">
              {[15, 25, 50, 90].map(mins => (
                <button key={mins} onClick={() => setDuration(mins)} disabled={isRunning} className={`px-5 py-2.5 rounded-full font-sans text-[13px] transition-colors border ${totalTime === mins * 60 && !showCustomTime ? "bg-surface-raised text-text-primary border-border/40" : "bg-transparent text-text-secondary border-border hover:text-text-primary hover:border-border/30"} ${isRunning && "opacity-50 cursor-not-allowed"}`}>{mins} dk</button>
              ))}
              <button onClick={() => !isRunning && setShowCustomTime(!showCustomTime)} disabled={isRunning} className={`px-5 py-2.5 rounded-full font-sans text-[13px] transition-colors border ${showCustomTime ? "bg-surface-raised text-text-primary border-border/40" : "bg-transparent text-text-secondary border-border"} ${isRunning && "opacity-50 cursor-not-allowed"}`}>Özel</button>
            </div>
            <AnimatePresence>
              {showCustomTime && (
                <m.form initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} onSubmit={setCustomDuration} className="flex items-center gap-2 mt-2">
                  <input type="number" value={customMins} onChange={(e) => setCustomMins(e.target.value)} min="1" max="300" className="w-20 bg-surface-raised border border-border rounded-lg px-3 py-2 text-center text-[15px] font-sans text-text-primary focus:outline-none" />
                  <span className="font-sans text-[12px] text-text-secondary">dk</span>
                  <button type="submit" className="ml-2 bg-text-primary text-white px-4 py-2 rounded-lg font-sans text-[11px] uppercase tracking-widest font-semibold">Uygula</button>
                </m.form>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
}
