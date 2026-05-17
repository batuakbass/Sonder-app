# Kozmos v2 — Wave 7-14 Verification Checklist

Bu doküman "eventual-petting-marshmellow" planının (Wave 7-14) son doğrulama adımlarını listeler. Test framework'ü henüz kurulmadığı için manuel + curl/HTTP smoke test'leri olarak yazılmıştır. Vitest/Playwright kurulduğunda bu maddeler aynı blueprint ile test dosyalarına dönüştürülebilir.

## A. Database Migration

```bash
# Supabase SQL Editor'da çalıştır:
# web/supabase/migrations/0016_dna_extended_external_and_versioning.sql
```

**Doğrula:**
```sql
SELECT column_name FROM information_schema.columns
WHERE table_name='movies' AND column_name IN ('tmdb_vote_average','imdb_rating','metascore','genres','dna_version');
-- 5 satır dönmeli

SELECT to_regclass('public.user_profile_cache'), to_regclass('public.backfill_progress'), to_regclass('public.background_jobs');
-- 3 tablo NOT NULL dönmeli

SELECT indexname FROM pg_indexes WHERE tablename IN ('movies','series') AND indexname LIKE 'idx_%';
-- idx_movies_imdb_rating, idx_movies_genres, idx_series_genres, idx_movies_user_rating_dna, idx_series_user_rating_dna, ... görünmeli
```

## B. Fonksiyonel Smoke Tests

### 1. Wave 7 — DNA 8-axis analysis

```bash
# Bir film için analyze-dna çağır
curl -X POST http://localhost:3000/api/movies/analyze-dna \
  -H "Content-Type: application/json" \
  -d '{"title":"Inception","year":2010}'

# ✔ Response içinde 8 sayısal alan olmalı:
#   pacing, mood, complexity, visuality, dialogueDensity, narrativeLinearity, emotionalIntensity, realismLevel
```

### 2. Wave 7 — Backfill endpoint (dry run + resume)

```bash
# Dry run — count only
curl -X POST http://localhost:3000/api/admin/backfill-external-ratings \
  -H "Content-Type: application/json" \
  -d '{"scope":"movies","dryRun":true}'

# ✔ {total: N, done: 0, status: "pending"}

# Gerçek çalıştır — küçük batch
curl -X POST http://localhost:3000/api/admin/backfill-external-ratings \
  -d '{"scope":"movies","batchSize":10}'

# ✔ {done: 10, cursor: "...", status: "running"}
# 2. çağrı cursor'dan devam edebilir mi:
curl -X POST http://localhost:3000/api/admin/backfill-external-ratings \
  -d '{"scope":"movies","batchSize":10}'
# ✔ done > 10
```

### 3. Wave 8 — Radar mobile

Chrome DevTools → 375px viewport
- ✔ MovieCard expand → radar label kısaltmaları görünür (Tmp, Krm, Görs, Dlg, Anl, Dyg, Grç, Mood)
- ✔ Eski DNA'lı film (4-axis only) → amber uyarı banner ("Eski DNA — yeniden analiz et")
- ✔ DnaInsightCard "Anchor'larla karşılaştır" → 8 satır karşılaştırma açılır

### 4. Wave 9 — Profile page

```bash
# Browser:
# /profile?tab=movies → 4 sekme render, Filmler aktif
# /profile?tab=series direct link → refresh sonrası Diziler sekmesi açık kalır
```

```bash
# API:
curl -X POST "http://localhost:3000/api/profile/aggregate?scope=movies"

# ✔ 1. çağrı: {cached: false, partial: false, aggregateDna: {...}, topDirectors: [...], ...}
# 2. çağrı (24h içinde):
# ✔ {cached: true, cachedAt: "..."}
```

### 5. Wave 10 — Discover filter + sort

```bash
curl -X POST http://localhost:3000/api/movies/discover \
  -H "Content-Type: application/json" \
  -d '{
    "userDNA": {...},
    "filters": {
      "genres": ["Drama","Thriller"],
      "sort": "imdb",
      "minImdbRating": 7.0
    }
  }'

# ✔ items sadece Drama veya Thriller içerir
# ✔ items[0].imdbRating >= items[1].imdbRating (NULL'lar ortada)
# ✔ items[i].metadata.scoreBreakdown 7 alan + qualityMultiplier içerir
```

### 6. Wave 10 — Why modal

UI'da movie card → (i) info ikonu tıkla:
- ✔ Modal açılır, header poster + title + reason
- ✔ Top 3 score bar görünür (embedding, person, crossDomain... arasından en yüksek 3)
- ✔ "Detaylı skor breakdown" butonu → 7 bar + qualityMultiplier expand olur
- ✔ "Wikipedia özeti" butonu → /api/wikipedia/summary çağrılır, paragraf render olur
- ✔ Empty state: scoreBreakdown null ise "Skor detayı şu an mevcut değil"

### 7. Wave 11 — Music discover

```bash
curl -X POST http://localhost:3000/api/music/discover \
  -H "Content-Type: application/json" \
  -d '{
    "topArtists": [{"name":"Radiohead"}, {"name":"Aphex Twin"}],
    "favoriteTrackIds": []
  }'

# ✔ candidates.length >= 8
# ✔ source field karışık: "ai", "lastfm" (en az 2 farklı)
# ✔ cached: true (idempotent)
```

### 8. Wave 11 — Movie/Series detail page

```bash
# Browser:
# /movies/27205 (Inception) → Poster + meta + Wikipedia paragraf + benzer filmler
# /series/1396 (Breaking Bad) → aynı pattern
```

### 9. Wave 12 — AcousticBrainz fallback

Mock Spotify failure:
- ENV: `SPOTIFY_CLIENT_SECRET=invalid` set et
- POST /api/music/analyze-dna ile bir track gönder
- ✔ Response döner (crash yok); telemetry log'da `source: "acousticbrainz"` (eğer mbid resolve olduysa) veya `source: "none"` (resolve olmadıysa)

### 10. Wave 13 — Algoritma Pulse + Health

```bash
curl http://localhost:3000/api/health/external

# ✔ {tmdb: "closed", gemini: "closed", omdb: "closed"|"open", ...}
# UI'da discover sekmesinde renkli noktalar görünür (yeşil/sarı/gri)
```

## C. Performance Verification

### 11. Embedding batch lookup (W13.1)

Discover request loglarında:
- **Önce:** 50 paralel `getEmbedding()` log satırı
- **Sonra:** 1 `getEmbeddingsBatch()` log satırı

Tahmini hızlanma: ~5×.

### 12. Profile cache hit

```bash
# 1. çağrı (cold)
time curl -X POST "http://localhost:3000/api/profile/aggregate?scope=movies"
# Beklenen: 1-2s

# 2. çağrı (warm)
time curl -X POST "http://localhost:3000/api/profile/aggregate?scope=movies"
# Beklenen: <100ms
```

### 13. Centroid cache 7gün TTL

- discover endpoint'i 2. çağrıda → log'da "[centroidCache] hit" görünmeli
- rateMovie/rateSeries action → `invalidateCentroid` çağrılmalı (Wave 9'da entegrasyon — şu an manuel)

### 14. Inngest cron

```bash
# Inngest dev server'da:
npx inngest-cli@latest dev

# Browser http://localhost:8288 → profile-aggregate-nightly fonksiyonu görünür
# Manuel tetikle → background_jobs tablosuna satır eklendi mi kontrol et:
psql -c "SELECT id, user_id, kind, status, created_at FROM background_jobs WHERE kind='profile-aggregate' ORDER BY created_at DESC LIMIT 5;"
```

## D. Disaster Recovery Scenarios

### 15. Gemini quota exhausted

Mock:
```bash
# ENV: AI_USAGE_DAILY_LIMIT=0 set et (force exhaustion)
curl -X POST http://localhost:3000/api/movies/discover -d '{...}'

# ✔ Response source: "cold-start-fallback"
# ✔ UI'da banner "Bugün AI kotamız doldu, manuel öneriler gösteriliyor" görünür (eğer eklendi)
```

### 16. TMDB 503 / circuit open

Mock: TMDB endpoint'i unreachable hostname'e yönlendir.
- ✔ /api/movies/batch-resolve → 5+ fail sonrası circuit açılır
- ✔ /api/health/external → tmdb: "open"
- ✔ discover endpoint hâlâ çalışır (TMDB skip, AI + cached candidates)

### 17. Supabase pool exhausted

Mock: 100+ paralel request gönder (limit aşılsın).
- ✔ Bazı request'ler 500 alabilir AMA centroidCache (in-memory) hâlâ servis veriyor
- ✔ İkinci dalga request'lerinde cache hit'ler başarılı döner

### 18. Partial backfill resume

Yukarıda B.2'de test edildi.

### 19. Concurrent recompute race

```bash
# 2 paralel istek:
curl -X POST /api/people/recompute -d '{"personType":"director"}' &
curl -X POST /api/people/recompute -d '{"personType":"director"}' &
wait

# ✔ background_jobs tablosunda 2 satır (her ikisi de queued/running/success), duplicate iş yapmıyor
# ✔ atomic increment veya dedup logic çalışıyor
```

### 20. DNA v1→v2 migration

- Eski filmde `dna_version=1` ve sadece 4 axis var
- ✔ Radar render olur, 4 yeni axis default 5.0
- ✔ DnaInsightCard üstünde amber uyarı banner

### 21. Wikipedia opensearch fail → REST fallback

Mock: OpenSearch endpoint'i timeout.
- ✔ getWikipediaSummary("Inception") hâlâ summary döner (REST endpoint'inden)
- ✔ Cache 72h TTL

### 22. AcousticBrainz schema drift

```bash
# 5+ drift recordSchemaDrift çağrısı tetiklendiğinde:
# Sonraki audioFeaturesUnified çağrısı → AB skip, source: "none" veya Spotify
```

### 23. Profile aggregate partial fail

- Mock: getUserTopPersons fonksiyonunu 10s delay ile çağır
- ✔ /api/profile/aggregate → 8s timeout → partial: true, failures: ["topActors"]
- ✔ Diğer alanlar (aggregateDna, letterboxdStats vb.) populated

### 24. Cold-start user (no library)

- Yeni kullanıcı (movies/series boş)
- ✔ /profile?tab=movies → 4 sekme render olur, "Henüz yeterli veri yok" empty state
- ✔ 500 hatası yok

## E. Build Verification

```bash
cd Kozmos-App/web
npx tsc --noEmit
# ✔ Exit 0

npm run build
# ✔ Exit 0, .next/ üretilir
```

## F. Wave Completion Matrix

| Wave | Status | Critical Files |
|---|---|---|
| W7 — DNA 8-axis + Migration 0016 + Backfill | ✅ | migrations/0016, analyze-dna routes, calibration, dnaValidator, universalDna |
| W8 — Radar 7→8 + DnaInsightCard | ✅ | MovieDnaRadarChart, SeriesDnaRadarChart, DnaInsightCard, TagCloud |
| W9 — Profile page | ✅ | api/profile/aggregate, app/profile/page, profile/* components, letterboxdStats, aggregate helper |
| W10 — Discover filter/sort + Why modal | ✅ | discover routes, discoverPipeline.applyFilters/scoreBreakdown, RecommendationReasonModal, CuratorViews filter bar |
| W11 — Music discover + Wikipedia | ✅ | music/discover, wikipedia (dual bucket + 72h), movies/[id], series/[id] |
| W12 — AcousticBrainz B-plan | ✅ | audioFeaturesUnified |
| W13 — Backend perf & resilience | ✅ | withTimeout, centroidCache, embeddings batch, OMDb cacheOrFetch, ai/router fallback, jobs/track, schemaDrift.getDriftRate, Inngest nightly cron |
| W14 — Polish + verify | ✅ | Curator favori fix (rating ≥ 8), cf-debug endpoint, this doc |
