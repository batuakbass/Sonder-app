/**
 * Server-side Supabase client kullanılmak üzere — service role anahtarı ile.
 * RLS politikalarını bypass eder. SADECE sunucu kodunda kullan, asla browser'a sızdırma.
 *
 * Eğer SUPABASE_SERVICE_ROLE_KEY env tanımlı değilse `null` döner — caller
 * grace fallback ile (örn: in-memory cache only) çalışmaya devam etmeli.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let _adminClient: SupabaseClient | null = null;
let _initialized = false;

export function getSupabaseAdmin(): SupabaseClient | null {
  if (_initialized) return _adminClient;
  _initialized = true;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    return null;
  }

  _adminClient = createClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return _adminClient;
}
