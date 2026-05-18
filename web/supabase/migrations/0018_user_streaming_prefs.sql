-- Auth users tablosuna direkt ALTER yerine ayrı tablo (auth.users'a dokunmamak best practice)
CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY,
  streaming_providers TEXT[] DEFAULT '{}',
  region TEXT DEFAULT 'TR',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_prefs_providers
  ON user_preferences USING GIN(streaming_providers);
