/**
 * FAZ 5.5 — Thompson Sampling bandit (lightweight, kütüphanesiz).
 *
 * Her "arm" (örn: bir tag, bir person, bir source kanalı) için
 * Beta(α=successes+1, β=failures+1) dağılımından örnek çekilir; en yüksek örnek
 * seçilir. Bu sayede:
 *   - Çok denenmiş + iyi performans = sık tercih
 *   - Hiç denenmemiş = yüksek varyans, ara sıra patlayarak seçilir → exploration
 */

export interface ArmStats {
  successes: number;
  failures: number;
}

// ─── Beta sampling (rejection sampling, no library) ──────────────────────────
// alpha, beta > 0. Küçük integer α, β için yeterince iyi yaklaşıklık.

function gammaSample(shape: number): number {
  // Marsaglia & Tsang for shape >= 1; küçük shape için boost trick
  if (shape < 1) {
    // boost: Gamma(shape) = Gamma(shape+1) * U^(1/shape)
    const u = Math.random();
    return gammaSample(shape + 1) * Math.pow(u, 1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  while (true) {
    let x: number;
    let v: number;
    do {
      // Box-Muller for standard normal
      const u1 = Math.random() || Number.EPSILON;
      const u2 = Math.random();
      x = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      v = 1 + c * x;
    } while (v <= 0);
    v = v * v * v;
    const u = Math.random();
    if (u < 1 - 0.0331 * x * x * x * x) return d * v;
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) return d * v;
  }
}

/** Beta(α, β) örnek — α, β > 0. */
export function betaSample(alpha: number, beta: number): number {
  const x = gammaSample(alpha);
  const y = gammaSample(beta);
  return x / (x + y);
}

/** Thompson sampling — arms map'inden en yüksek sample'lı arm'ı döner. */
export function thompsonSample(arms: Map<string, ArmStats>): string | null {
  if (arms.size === 0) return null;
  let bestArm: string | null = null;
  let bestSample = -Infinity;
  for (const [armId, stats] of arms) {
    const alpha = Math.max(1e-3, stats.successes + 1);
    const beta = Math.max(1e-3, stats.failures + 1);
    const sample = betaSample(alpha, beta);
    if (sample > bestSample) {
      bestSample = sample;
      bestArm = armId;
    }
  }
  return bestArm;
}

/** N farklı arm seç (replacement YOK). Hatalı seç olursa null'ı atlar. */
export function thompsonSampleN(arms: Map<string, ArmStats>, n: number): string[] {
  const out: string[] = [];
  const remaining = new Map(arms);
  for (let i = 0; i < n && remaining.size > 0; i++) {
    const picked = thompsonSample(remaining);
    if (!picked) break;
    out.push(picked);
    remaining.delete(picked);
  }
  return out;
}

/** Tek arm için reward kaydı (success=1 / failure=0). In-memory. */
export function recordReward(
  armId: string,
  reward: 0 | 1,
  store: Map<string, ArmStats>,
): void {
  const cur = store.get(armId) ?? { successes: 0, failures: 0 };
  if (reward === 1) cur.successes += 1;
  else cur.failures += 1;
  store.set(armId, cur);
}

/**
 * pickExplorationItems<T>: aday item listesinden bandit ile N exploration item seç.
 * armResolver: bir item'ı hangi arm'a haritalayacağını belirler (örn: item.tag).
 */
export function pickExplorationItems<T>(
  allItems: T[],
  armResolver: (item: T) => string,
  stats: Map<string, ArmStats>,
  count: number,
): T[] {
  if (allItems.length === 0 || count <= 0) return [];

  // Arm → ilk eşleşen item (her arm'dan en fazla 1)
  const armToItem = new Map<string, T>();
  for (const item of allItems) {
    const arm = armResolver(item);
    if (!armToItem.has(arm)) armToItem.set(arm, item);
  }

  // Arm stats: stats'da olmayan arm'lara default (0,0) → ilk denemede yüksek varyans
  const armsForSampling = new Map<string, ArmStats>();
  for (const armId of armToItem.keys()) {
    armsForSampling.set(armId, stats.get(armId) ?? { successes: 0, failures: 0 });
  }

  const chosenArms = thompsonSampleN(armsForSampling, Math.min(count, armToItem.size));
  const out: T[] = [];
  for (const arm of chosenArms) {
    const item = armToItem.get(arm);
    if (item) out.push(item);
  }
  return out;
}

/** İçinde-state'i process boyunca tutmak için basit factory. */
export function createBanditStore(): Map<string, ArmStats> {
  return new Map();
}
