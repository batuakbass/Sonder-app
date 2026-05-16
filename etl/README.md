# ETL Scripts

## MovieLens 100K -> item_neighbors

Tek seferlik calisan ETL. Dataset 3MB, hesaplama ~2 dakika.

### Kurulum
```bash
cd etl
pip install -r requirements.txt
```

### Calistirma
```bash
export SUPABASE_URL=https://xxx.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=eyJ...
python movielens_to_neighbors.py
```

Windows (PowerShell):
```powershell
$env:SUPABASE_URL = "https://xxx.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "eyJ..."
python movielens_to_neighbors.py
```

### Beklenen sonuc
- ~9000 filmin item_neighbors satiri
- Her satirda top-50 neighbor (TMDB ID + cosine similarity score)
- Calisma suresi: ~2 dakika (indir + hesapla + upload)

### Dogrulama (Supabase SQL Editor)
```sql
SELECT scope, source, COUNT(*) FROM item_neighbors GROUP BY scope, source;
SELECT * FROM item_neighbors WHERE scope='movie' AND item_ext_id='27205'; -- Inception
```
