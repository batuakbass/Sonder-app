-- ============================================================
-- KOZMOS APP — FAZ 4: SPOTIFY CONNECTIONS
--
-- Amaç: Spotify bağlantısını Gmail kullanıcısına bağla. Böylece
-- kullanıcı laptop'ta Spotify bağlarsa, telefonda aynı Gmail ile
-- giriş yaptığında Spotify bağlantısı orada da hazır olur.
--
-- Spotify artık kimlik provider'ı DEĞİL — sadece eklenti.
-- Refresh token bu tabloda saklanır, anonim kullanıcılar için
-- cookie tabanlı flow paralel olarak çalışmaya devam eder.
--
-- Çalıştır: Supabase Dashboard → SQL Editor → New Query → Run
-- ============================================================

CREATE TABLE IF NOT EXISTS public.spotify_connections (
  user_id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  spotify_user_id TEXT NOT NULL,
  display_name    TEXT,
  avatar_url      TEXT,
  refresh_token   TEXT NOT NULL,
  scopes          TEXT,
  connected_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at      TIMESTAMPTZ DEFAULT NOW()
);

-- RLS
ALTER TABLE public.spotify_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "spotify_connections_owner" ON public.spotify_connections;
CREATE POLICY "spotify_connections_owner"
  ON public.spotify_connections
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- updated_at otomatik güncelleme
CREATE OR REPLACE FUNCTION public.touch_spotify_connections_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_spotify_connections_updated_at ON public.spotify_connections;
CREATE TRIGGER trg_spotify_connections_updated_at
  BEFORE UPDATE ON public.spotify_connections
  FOR EACH ROW EXECUTE FUNCTION public.touch_spotify_connections_updated_at();
