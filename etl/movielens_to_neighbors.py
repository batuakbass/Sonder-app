"""
MovieLens 25M -> item_neighbors (Supabase) ETL.
# W20: upgraded to ml-25m (was ml-latest-small/9K) — 62K movies coverage

Akis:
1. https://files.grouplens.org/datasets/movielens/ml-25m.zip indir
2. ratings.csv yukle (userId, movieId, rating, timestamp)
3. movies.csv yukle (movieId, title, tmdbId via links.csv)
4. links.csv -> MovieLens movieId -> TMDB id mapping
5. `implicit` (ALS) ile item-item similarity matrix
6. Her TMDB ID icin top-50 neighbor (TMDB id formatinda) hesapla
7. Supabase REST API ile item_neighbors tablosuna batch insert

Kullanim:
  pip install -r requirements.txt
  export SUPABASE_URL=https://...
  export SUPABASE_SERVICE_ROLE_KEY=eyJ...
  # Yeni dataset icin once --reset ile temizle:
  python movielens_to_neighbors.py --reset
  python movielens_to_neighbors.py

NOT: ml-25m.zip ~250MB, ALS hesaplama ~2-4 saat surer.
"""

import os
import io
import sys
import zipfile
import json
import shutil
from pathlib import Path

import pandas as pd
import numpy as np
from scipy.sparse import csr_matrix
import implicit
import requests

# W20: upgraded to ml-25m (was ml-latest-small/9K) — 62K movies coverage
DATASET_URL = "https://files.grouplens.org/datasets/movielens/ml-25m.zip"
DATASET_NAME = "ml-25m"  # zip icerideki klasor adi

SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_KEY = os.environ["SUPABASE_SERVICE_ROLE_KEY"]
DATA_DIR = Path(__file__).parent / "ml-data"
TOP_K = 50


def download_and_extract(reset: bool = False) -> None:
    if DATA_DIR.exists():
        if reset:
            print(f"[reset] {DATA_DIR} siliniyor...")
            shutil.rmtree(DATA_DIR)
        else:
            print(f"[skip] {DATA_DIR} mevcut (--reset ile yeniden indir)")
            return
    print(f"Indiriliyor: {DATASET_URL}  (~250MB, bekleyin...)")
    # Stream download — 250MB+ icin bellek tasarrufu
    extract_root = Path(__file__).parent
    tmp_zip = extract_root / "ml-25m_tmp.zip"
    with requests.get(DATASET_URL, stream=True, timeout=300) as r:
        r.raise_for_status()
        total = int(r.headers.get("content-length", 0))
        downloaded = 0
        with open(tmp_zip, "wb") as f:
            for chunk in r.iter_content(chunk_size=1024 * 1024):  # 1MB chunks
                f.write(chunk)
                downloaded += len(chunk)
                if total:
                    pct = downloaded / total * 100
                    print(f"\r  {pct:.1f}% ({downloaded // 1024 // 1024}MB / {total // 1024 // 1024}MB)", end="", flush=True)
    print()
    print("Cikartiliyor...")
    with zipfile.ZipFile(tmp_zip) as zf:
        zf.extractall(extract_root)
    tmp_zip.unlink()
    # ml-25m/ klasorunu ml-data/ olarak rename et
    inner = extract_root / DATASET_NAME
    if inner.exists():
        inner.rename(DATA_DIR)
    else:
        # Fallback: herhangi ml- ile baslayan klasoru bul
        inner = next(
            p for p in extract_root.iterdir() if p.is_dir() and p.name.startswith("ml-")
        )
        inner.rename(DATA_DIR)
    print(f"Cikartildi: {DATA_DIR}")


def load_data() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    ratings = pd.read_csv(DATA_DIR / "ratings.csv")
    links = pd.read_csv(DATA_DIR / "links.csv")   # movieId, imdbId, tmdbId
    movies = pd.read_csv(DATA_DIR / "movies.csv")
    print(f"Yuklendi: {len(ratings)} rating, {len(movies)} film, {len(links)} link")
    return ratings, links, movies


def build_similarity(
    ratings: pd.DataFrame,
) -> tuple[implicit.als.AlternatingLeastSquares, dict[int, int]]:
    user_cat = ratings["userId"].astype("category")
    item_cat = ratings["movieId"].astype("category")

    user_ids = user_cat.cat.codes.values
    item_ids = item_cat.cat.codes.values
    # internal index -> original movieId
    item_id_map: dict[int, int] = dict(enumerate(item_cat.cat.categories))

    n_users = int(user_ids.max()) + 1
    n_items = int(item_ids.max()) + 1

    matrix = csr_matrix(
        (ratings["rating"].astype(np.float32).values, (user_ids, item_ids)),
        shape=(n_users, n_items),
    )
    print(
        f"Sparse matrix: {matrix.shape}, "
        f"density {matrix.nnz / (n_users * n_items):.4%}"
    )

    # W20: factors 64→96, iterations 15→20 (ml-25m daha buyuk latent space)
    model = implicit.als.AlternatingLeastSquares(
        factors=96, regularization=0.01, iterations=20, use_gpu=False
    )
    # implicit >= 0.6 user-item matrix (rows=users) bekler
    model.fit(matrix)
    return model, item_id_map


def compute_neighbors(
    model: implicit.als.AlternatingLeastSquares,
    item_id_map: dict[int, int],
    links: pd.DataFrame,
) -> list[dict]:
    # MovieLens movieId -> TMDB id mapping (NaN -> 0)
    ml_to_tmdb: dict[int, int] = dict(
        zip(links["movieId"], links["tmdbId"].fillna(0).astype(int))
    )

    neighbors_rows: list[dict] = []
    for internal_idx, ml_movie_id in item_id_map.items():
        tmdb_id = ml_to_tmdb.get(ml_movie_id, 0)
        if not tmdb_id:
            continue
        try:
            similar_internal, scores = model.similar_items(internal_idx, N=TOP_K + 1)
        except Exception as exc:
            print(f"  [warn] similar_items({internal_idx}): {exc}")
            continue

        neighbors = []
        for ni, score in zip(similar_internal[1:], scores[1:]):  # [0] kendisi
            n_ml_id = item_id_map.get(int(ni))
            if n_ml_id is None:
                continue
            n_tmdb = ml_to_tmdb.get(n_ml_id, 0)
            if n_tmdb and n_tmdb != tmdb_id:
                neighbors.append(
                    {"ext_id": str(n_tmdb), "score": round(float(score), 4)}
                )
        if neighbors:
            neighbors_rows.append(
                {
                    "scope": "movie",
                    "item_ext_id": str(tmdb_id),
                    "neighbors": neighbors,
                    "source": "movielens-25m",  # W20: was movielens-100k
                }
            )

    print(f"Hesaplandi: {len(neighbors_rows)} film icin neighbor seti")
    return neighbors_rows


def upload_to_supabase(rows: list[dict], batch_size: int = 500) -> None:
    url = f"{SUPABASE_URL}/rest/v1/item_neighbors"
    headers = {
        "apikey": SUPABASE_KEY,
        "Authorization": f"Bearer {SUPABASE_KEY}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates",  # upsert
    }
    inserted = 0
    for i in range(0, len(rows), batch_size):
        batch = rows[i : i + batch_size]
        r = requests.post(url, headers=headers, json=batch, timeout=60)
        if r.status_code >= 300:
            print(f"[error] batch {i}: {r.status_code} {r.text[:200]}")
        else:
            inserted += len(batch)
            print(f"  Upload: {inserted}/{len(rows)}")
    print(f"Toplam: {inserted}/{len(rows)} satir yazildi")


if __name__ == "__main__":
    reset = "--reset" in sys.argv
    if reset:
        print("[reset] ml-data dizini sifirlanacak ve dataset yeniden indirilecek.")
    download_and_extract(reset=reset)
    ratings, links, movies = load_data()
    model, item_id_map = build_similarity(ratings)
    rows = compute_neighbors(model, item_id_map, links)
    upload_to_supabase(rows)
    print("Bitti")
