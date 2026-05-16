"use client";

import { useCallback, useEffect, useRef } from "react";

// ── Tipler ──────────────────────────────────────────────────────────────────

export type DnaBatchScope = "movie" | "series";

export interface DnaBatchItem {
  tmdbId: number;
  title: string;
  userRating?: number;
  userReview?: string;
  userTags?: string[];
  customLists?: string[];
}

/** Backend job statüsü (Supabase jobs.status) */
export type JobStatus = "queued" | "running" | "completed" | "failed";

/** GET /api/jobs/[jobId] yanıt şekli */
interface JobStatusResponse {
  id: string;
  kind: string;
  status: JobStatus;
  result: JobResult | null;
  errorMessage: string | null;
  timestamps: {
    created: string | null;
    started: string | null;
    finished: string | null;
  };
}

/** Worker'ın ürettiği nihai sonuç şekli (Supabase jobs.result alanı) */
export interface JobResult {
  /** tmdbId → DNA objesi (string anahtar; JSON cast'i sonrası sayı kaybolur) */
  dnas: Record<string, unknown>;
  failedIds: number[];
  processed: number;
  requested: number;
}

export interface JobProgress {
  processed: number;
  requested: number;
}

export interface PollOptions {
  /** Polling aralığı (ms). Sabit. Varsayılan 2000. */
  intervalMs?: number;
  /** Toplam zaman aşımı (ms). Varsayılan 5 dk. */
  timeoutMs?: number;
  /** İlerleme callback'i — her başarılı poll'de çağrılır. */
  onProgress?: (progress: JobProgress) => void;
  /** İptal etmek için harici AbortSignal. */
  signal?: AbortSignal;
}

export interface EnqueueResponse {
  jobId: string;
  status: JobStatus;
}

const DEFAULT_INTERVAL_MS = 2000;
const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000; // 5 dakika

// ── Hata sınıfları ──────────────────────────────────────────────────────────

export class DnaBatchError extends Error {
  constructor(message: string, public readonly code: "ENQUEUE_FAILED" | "POLL_FAILED" | "TIMEOUT" | "JOB_FAILED" | "ABORTED") {
    super(message);
    this.name = "DnaBatchError";
  }
}

// ── Yardımcılar ─────────────────────────────────────────────────────────────

function endpointFor(scope: DnaBatchScope): string {
  return scope === "movie"
    ? "/api/movies/analyze-dna-batch-async"
    : "/api/series/analyze-dna-batch-async";
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DnaBatchError("İşlem iptal edildi.", "ABORTED"));
      return;
    }
    const id = setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      cleanup();
      reject(new DnaBatchError("İşlem iptal edildi.", "ABORTED"));
    };
    const cleanup = () => {
      clearTimeout(id);
      signal?.removeEventListener("abort", onAbort);
    };
    signal?.addEventListener("abort", onAbort);
  });
}

// ── Public hook ─────────────────────────────────────────────────────────────

export interface UseDnaBatchJobApi {
  enqueueDnaBatch: (scope: DnaBatchScope, items: DnaBatchItem[]) => Promise<EnqueueResponse>;
  pollJob: (jobId: string, options?: PollOptions) => Promise<JobResult>;
  /** Hook unmount olursa veya kullanıcı iptal isterse dahili AbortController'ı tetikler. */
  abort: () => void;
}

export function useDnaBatchJob(): UseDnaBatchJobApi {
  // Hook lifetime boyunca aktif olabilecek tüm istekleri/polling'i durdurmak için.
  const controllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  const ensureController = useCallback((): AbortController => {
    if (!controllerRef.current || controllerRef.current.signal.aborted) {
      controllerRef.current = new AbortController();
    }
    return controllerRef.current;
  }, []);

  const enqueueDnaBatch = useCallback(
    async (scope: DnaBatchScope, items: DnaBatchItem[]): Promise<EnqueueResponse> => {
      if (items.length === 0) {
        throw new DnaBatchError("Analiz edilecek öğe yok.", "ENQUEUE_FAILED");
      }
      const ctrl = ensureController();
      let res: Response;
      try {
        res = await fetch(endpointFor(scope), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ items }),
          signal: ctrl.signal,
        });
      } catch (err) {
        if ((err as { name?: string }).name === "AbortError") {
          throw new DnaBatchError("İşlem iptal edildi.", "ABORTED");
        }
        throw new DnaBatchError("Job başlatılamadı (bağlantı hatası).", "ENQUEUE_FAILED");
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new DnaBatchError(body.error || "Job başlatılamadı.", "ENQUEUE_FAILED");
      }
      const data = (await res.json()) as EnqueueResponse;
      return data;
    },
    [ensureController]
  );

  const pollJob = useCallback(
    async (jobId: string, options: PollOptions = {}): Promise<JobResult> => {
      const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const ctrl = ensureController();
      const externalSignal = options.signal;

      // Birleşik abort sinyali — ya hook seviyesinde ya da çağıran tarafından iptal.
      const aborted = (): boolean => ctrl.signal.aborted || externalSignal?.aborted === true;
      const onExternalAbort = () => ctrl.abort();
      externalSignal?.addEventListener("abort", onExternalAbort);

      const started = Date.now();

      try {
        // İlk poll'u küçük bir gecikme sonrası yap — worker'ın pickup süresi.
        await delay(Math.min(intervalMs, 500), ctrl.signal);

        for (;;) {
          if (aborted()) {
            throw new DnaBatchError("İşlem iptal edildi.", "ABORTED");
          }
          if (Date.now() - started > timeoutMs) {
            throw new DnaBatchError("DNA analizi zaman aşımına uğradı (5 dk).", "TIMEOUT");
          }

          let res: Response;
          try {
            res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`, {
              method: "GET",
              signal: ctrl.signal,
              cache: "no-store",
            });
          } catch (err) {
            if ((err as { name?: string }).name === "AbortError") {
              throw new DnaBatchError("İşlem iptal edildi.", "ABORTED");
            }
            // Tek poll hatasında throw değil, bir sonraki interval'da tekrar dene.
            await delay(intervalMs, ctrl.signal);
            continue;
          }

          if (!res.ok) {
            // 404/403 gibi kalıcı hatalar: dur.
            if (res.status === 404 || res.status === 403 || res.status === 401) {
              const body = (await res.json().catch(() => ({}))) as { error?: string };
              throw new DnaBatchError(body.error || "İş bulunamadı.", "POLL_FAILED");
            }
            await delay(intervalMs, ctrl.signal);
            continue;
          }

          const data = (await res.json()) as JobStatusResponse;

          // Progress callback — sonuç henüz yoksa varsayılanlar.
          const requested =
            (data.result?.requested as number | undefined) ?? 0;
          const processed =
            (data.result?.processed as number | undefined) ?? 0;
          options.onProgress?.({ processed, requested });

          if (data.status === "completed") {
            const result = data.result;
            if (!result) {
              // Sonuç yoksa boş kabul et.
              return { dnas: {}, failedIds: [], processed: 0, requested: 0 };
            }
            return result;
          }
          if (data.status === "failed") {
            throw new DnaBatchError(
              data.errorMessage || "DNA analizi başarısız oldu.",
              "JOB_FAILED"
            );
          }

          // queued | running → bekle
          await delay(intervalMs, ctrl.signal);
        }
      } finally {
        externalSignal?.removeEventListener("abort", onExternalAbort);
      }
    },
    [ensureController]
  );

  const abort = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, []);

  return { enqueueDnaBatch, pollJob, abort };
}
