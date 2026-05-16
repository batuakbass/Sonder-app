-- ─── FAZ 6.1: Extended DNA Eksenleri Belgesi ─────────────────────────────────
-- DNA değerleri zaten JSONB içinde saklanıyor; şema değişikliği gerekmez.
-- Bu migration yalnızca extended alanları belgeler (COMMENT).

COMMENT ON TABLE dna_profiles IS
  'DNA JSONB optional fields (FAZ 6.1): dialogueDensity (0-10), narrativeLinearity (0-10), emotionalIntensity (0-10), realismLevel (0-10).';
