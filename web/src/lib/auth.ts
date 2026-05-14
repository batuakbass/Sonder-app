import { NextRequest } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Spotify gibi entegrasyonlar için: gerçek Supabase user'ı dön ya da null.
 * `requireAuth`'tan farklı olarak guest sentetik user üretmez.
 *
 * `setCookie` parametresi callback route'larında token refresh sırasında
 * cookie güncellenebilsin diye verilir (response cookie writer).
 */
export async function getSupabaseUser(
  request: NextRequest,
  setCookie?: (name: string, value: string, options: CookieOptions) => void
): Promise<{ user: User | null; supabase: SupabaseClient }> {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          if (!setCookie) return;
          cookiesToSet.forEach(({ name, value, options }) =>
            setCookie(name, value, options)
          );
        },
      },
    }
  );

  try {
    const { data: { user } } = await supabase.auth.getUser();
    return { user: user ?? null, supabase };
  } catch {
    return { user: null, supabase };
  }
}

/**
 * API rotalarında Supabase session kontrolü.
 * SITE_PASSWORD middleware'i zaten tüm siteyi koruduğu için,
 * Supabase session yoksa bile geçiş izni verilir (guest user döner).
 * Supabase session varsa gerçek user'ı döndürür.
 */
export async function requireAuth(request: NextRequest): Promise<User | null> {
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll() {},
      },
    }
  );

  try {
    const { data: { user } } = await supabase.auth.getUser();
    // Supabase session varsa gerçek user'ı döndür
    if (user) return user;
  } catch {
    // Supabase hatası — sessiz geç
  }

  // Supabase session yok — SITE_PASSWORD middleware zaten koruyor,
  // bu yüzden guest olarak geçiş izni ver (sahte user objesi)
  return {
    id: "guest-local",
    aud: "authenticated",
    role: "authenticated",
    email: "guest@sondera.app",
    created_at: new Date().toISOString(),
    app_metadata: {},
    user_metadata: {},
  } as User;
}
