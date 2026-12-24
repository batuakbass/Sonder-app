import { NextRequest, NextResponse } from "next/server";
import { createServerClient, type CookieOptions } from "@supabase/ssr";
import type { SupabaseClient, User } from "@supabase/supabase-js";

/**
 * Spotify gibi entegrasyonlar için: gerçek Supabase user'ı dön ya da null.
 * Supabase client'ı da döndürür; yalnızca user gerekiyorsa `requireAuth` kullan.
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
 * API rotalarında zorunlu oturum kontrolü.
 * Geçerli bir Supabase session'ı yoksa `null` döner; çağıran rota 401 vermelidir.
 *
 * SITE_PASSWORD middleware'i `/api/*` yollarını kapsamaz, bu yüzden burada
 * misafir kullanıcıya izin verilmez: rotalar AI kotası harcıyor ve
 * service-role ile veritabanına yazıyor.
 */
export async function requireAuth(request: NextRequest): Promise<User | null> {
  const { user } = await getSupabaseUser(request);
  return user;
}

type AdminCheck =
  | { user: User; response: null }
  | { user: null; response: NextResponse };

/**
 * Oturum + ADMIN_EMAILS allowlist kontrolü.
 * ADMIN_EMAILS tanımlı değilse herkes reddedilir (fail-closed).
 */
export async function requireAdmin(request: NextRequest): Promise<AdminCheck> {
  const user = await requireAuth(request);
  if (!user) {
    return {
      user: null,
      response: NextResponse.json({ error: "Yetkilendirme gerekli." }, { status: 401 }),
    };
  }

  const admins = (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (!user.email || !admins.includes(user.email.toLowerCase())) {
    return {
      user: null,
      response: NextResponse.json({ error: "Yetkisiz." }, { status: 403 }),
    };
  }
  return { user, response: null };
}
