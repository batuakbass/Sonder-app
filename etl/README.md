# ETL Scripts

<!-- W20: MovieLens 25M dataset kullaniliyor (62K film, ~250MB download, ~2-4 saat ALS compute) -->

## MovieLens 25M -> item_neighbors

ALS tabanli item-item collaborative filtering ETL.
Dataset: ml-25m (~62K film, ~25M rating), indirme ~250MB, hesaplama ~2-4 saat.

### Kurulum
```bash
cd etl
pip install -r requirements.txt
```

### Calistirma

**Ilk calistirma veya dataset degisikligi (ornegin ml-latest-small'dan gec):**
```bash
export SUPABASE_URL=https://xxx.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=eyJ...
python movielens_to_neighbors.py --reset
```
`--reset` mevcut ml-data/ dizinini siler ve ml-25m.zip'i yeniden indirir.

**Normal calistirma (ml-data/ zaten mevcutsa):**
```bash
python movielens_to_neighbors.py
```

Windows (PowerShell):
```powershell
$env:SUPABASE_URL = "https://xxx.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "eyJ..."
python movielens_to_neighbors.py --reset
```

### Tags export (W20 — yeni)

tags.csv'deki kullanici tag'lerini JSONL olarak export eder.
Output: `data/movielens_tags.jsonl` — Supabase'e upload YAPMAZ (v3.1'de eklenecek).

```bash
python movielens_tags_export.py
```

ml-data/ mevcut olmali (once ALS ETL calistir).

### Beklenen sonuc (ml-25m)
- ~50.000+ filmin item_neighbors satiri (ml-latest-small'dan 5x+ artis)
- Her satirda top-50 neighbor (TMDB ID + cosine similarity score)
- source: "movielens-25m"
- Calisma suresi: ~2-4 saat (indirme + ALS hesaplama + Supabase upload)

### Coverage dogrulama

ETL bittikten sonra coverage endpoint ile dogrula:
```bash
curl -H "x-admin-token: $ADMIN_API_TOKEN" https://xxx.supabase.co/api/admin/cf-coverage
# Beklenti: coveragePercent >= 70
```

Supabase SQL Editor:
```sql
SELECT scope, source, COUNT(*) FROM item_neighbors GROUP BY scope, source;
SELECT * FROM item_neighbors WHERE scope='movie' AND item_ext_id='27205'; -- Inception
```

### Env degiskenleri
| Degisken | Aciklama |
|---|---|
| `SUPABASE_URL` | Supabase proje URL'i |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role JWT (RLS bypass) |
| `ADMIN_API_TOKEN` | cf-coverage endpoint auth token (web/.env.local'a ekle) |
