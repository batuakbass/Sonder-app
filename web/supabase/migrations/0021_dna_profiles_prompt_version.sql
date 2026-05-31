-- 2026-05-31 (Task A — ertelenen parça): dna_profiles cache'ine prompt_version.
--
-- Sorun: dna_profiles (kullanıcı-sinyali olmayan paylaşılan DNA cache'i) prompt
-- sürümünü saklamıyordu. DNA prompt'u (calibration.ts PROMPT_VERSION) güncellenince
-- eski prompt'la üretilmiş DNA cache'te sonsuza kadar takılı kalıyordu — yeni
-- kalibrasyon hiç uygulanmıyordu.
--
-- Çözüm: prompt_version kolonu. Analiz cache-okuması artık yalnız GÜNCEL sürümü
-- kabul eder; eski/NULL sürümlü satırlar görüldüğünde bir kez yeniden analiz edilip
-- güncel sürümle yazılır (lazy invalidation — toplu maliyet yok).
--
-- Yalnız movies/series cache satırları damgalanır (book DNA ayrı prompt kullanır;
-- onun satırları NULL kalır ve sürüm filtrelemesine girmez).

ALTER TABLE public.dna_profiles
  ADD COLUMN IF NOT EXISTS prompt_version TEXT;

-- Sürüm-bazlı cache aramasını hızlandır (media_type + external_id + prompt_version).
CREATE INDEX IF NOT EXISTS idx_dna_profiles_media_ext_ver
  ON public.dna_profiles (media_type, external_id, prompt_version);
