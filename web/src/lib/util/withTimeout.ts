/**
 * withTimeout — bir Promise'i verilen süre içinde tamamlamazsa fallback döner.
 *
 * Telemetri: promise reject edilirse console.warn yayınlar (timeout değil, gerçek hata).
 * Timeout sinyali minimal — fazla log üretmez.
 *
 * @param p       Beklenecek promise
 * @param ms      Maksimum bekleme süresi (milisaniye)
 * @param fallback Timeout veya hata durumunda dönecek değer
 */
export const withTimeout = <T>(p: Promise<T>, ms: number, fallback: T): Promise<T> =>
  Promise.race([
    p.catch((err) => {
      console.warn("[withTimeout] promise rejected", err);
      return fallback;
    }),
    new Promise<T>((r) => setTimeout(() => r(fallback), ms)),
  ]);
