-- Wave 19: user streaming providers preferences
-- Auth users tablosuna direkt ALTER yerine ayrı tablo (auth.users'a dokunmamak best practice)
-- Defansif: eğer user_preferences zaten farklı şemayla varsa, eksik kolonları ekle.

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id UUID PRIMARY KEY,
  streaming_providers TEXT[] DEFAULT '{}',
  region TEXT DEFAULT 'TR',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Tablo önceden var olabilir (IF NOT EXISTS yukarıyı atlatır); eksik kolonları garantile.
ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS streaming_providers TEXT[] DEFAULT '{}';
ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS region TEXT DEFAULT 'TR';
ALTER TABLE user_preferences
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_user_prefs_providers
  ON user_preferences USING GIN(streaming_providers);
