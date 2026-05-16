import { getSupabaseAdmin } from "@/lib/supabase-admin";

const DAILY_CAP = parseInt(process.env.AI_USER_DAILY_CAP || "50", 10);

export interface QuotaCheckResult {
  allowed: boolean;
  remaining: number;
  cap: number;
  /** Eğer reddedildiyse, kullanıcıya gösterilecek mesaj. */
  reason?: string;
}

/**
 * Atomic increment + cap check.
 * Supabase yoksa veya hata olursa: izin ver (kota devre dışı).
 *
 * Kullanım:
 *   const q = await checkAndIncrementQuota(user.id);
 *   if (!q.allowed) return NextResponse.json({ error: q.reason }, { status: 429 });
 *   // ... callGemini ...
 */
export async function checkAndIncrementQuota(userId: string): Promise<QuotaCheckResult> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    return { allowed: true, remaining: DAILY_CAP, cap: DAILY_CAP };
  }

  try {
    const { data, error } = await sb.rpc("increment_ai_usage", { p_user_id: userId });
    if (error) {
      // RPC fail → izin ver (kota katmanı down olduğunda kullanıcıyı blokla)
      return { allowed: true, remaining: DAILY_CAP, cap: DAILY_CAP };
    }
    const callCount = typeof data === "number" ? data : 0;
    if (callCount > DAILY_CAP) {
      return {
        allowed: false,
        remaining: 0,
        cap: DAILY_CAP,
        reason: `Günlük yapay zeka limitin (${DAILY_CAP}) doldu. Yarın UTC 00:00'da sıfırlanır.`,
      };
    }
    return { allowed: true, remaining: DAILY_CAP - callCount, cap: DAILY_CAP };
  } catch {
    return { allowed: true, remaining: DAILY_CAP, cap: DAILY_CAP };
  }
}

/** Read-only check (increment ETMEZ). Telemetri/admin için. */
export async function getQuotaStatus(userId: string): Promise<{ used: number; remaining: number; cap: number }> {
  const sb = getSupabaseAdmin();
  if (!sb) return { used: 0, remaining: DAILY_CAP, cap: DAILY_CAP };
  try {
    const today = new Date().toISOString().split("T")[0];
    const { data } = await sb
      .from("ai_usage")
      .select("call_count")
      .eq("user_id", userId)
      .eq("date", today)
      .maybeSingle();
    const used = data?.call_count ?? 0;
    return { used, remaining: Math.max(0, DAILY_CAP - used), cap: DAILY_CAP };
  } catch {
    return { used: 0, remaining: DAILY_CAP, cap: DAILY_CAP };
  }
}
