-- Eksik kalan RLS'ler.
--
-- Bu tablolar RLS olmadan oluşturulmuştu; tarayıcıya gömülü anon key ile
-- herkes okuyup yazabiliyordu. Sunucu tarafı service role kullandığı için
-- RLS'den etkilenmez. Politikalar yalnızca kullanıcı oturumuyla erişilen
-- tablolar için gerekli.
--
-- Idempotent: tekrar çalıştırmak güvenlidir.

ALTER TABLE public.backfill_progress     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.background_jobs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shown_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_profile_cache    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curated_lists         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.curated_list_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_calendar         ENABLE ROW LEVEL SECURITY;

-- Kişi sayfası (personOverlap.ts) kullanıcı oturumuyla okuyor.
DROP POLICY IF EXISTS "users read own profile cache" ON public.user_profile_cache;
CREATE POLICY "users read own profile cache" ON public.user_profile_cache
  FOR SELECT USING (auth.uid() = user_id);

-- Film/dizi store'ları "Geç" işaretini tarayıcıdan yazıyor.
-- UPDATE ... WHERE için SELECT politikası da gerekir.
DROP POLICY IF EXISTS "users read own shown recs" ON public.shown_recommendations;
CREATE POLICY "users read own shown recs" ON public.shown_recommendations
  FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "users update own shown recs" ON public.shown_recommendations;
CREATE POLICY "users update own shown recs" ON public.shown_recommendations
  FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Admin view'ları sahibinin yetkisiyle çalıştığı için RLS'i atlıyordu.
-- Artık yalnızca service role okuyabilir.
DO $$
DECLARE v TEXT;
BEGIN
  FOREACH v IN ARRAY ARRAY[
    'admin_recommendation_metrics', 'admin_variant_conversion', 'admin_dna_quality'
  ] LOOP
    IF to_regclass('public.' || v) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', v);
    END IF;
  END LOOP;
END $$;
