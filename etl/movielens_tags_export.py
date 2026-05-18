"""
MovieLens 25M tags.csv -> data/movielens_tags.jsonl export.
# W20: tags.csv entegrasyonu — symbolic_features zenginlestirmesi icin

Akis:
1. ml-data/tags.csv oku (userId, movieId, tag, timestamp) — ~700K satir
2. Her movieId icin en sik tag'lerden top 10 hesapla
3. ml-data/links.csv ile movielens_id -> tmdb_id mapping yap
4. Output: data/movielens_tags.jsonl
   Her satir: {"tmdb_id": 123, "movielens_id": 456, "tags": ["dark", "psychological", ...]}

Kullanim:
  python movielens_tags_export.py

NOT: Bu script sadece local dosya olusturur, Supabase'e upload YAPMAZ.
     v3.1'de ayri bir upload script ile symbolic_features tablosuna upsert edilebilir.

Onkosul: ml-data/ dizini mevcut olmali (movielens_to_neighbors.py --reset ile indir).
"""

from __future__ import annotations

import json
from collections import Counter
from pathlib import Path

import pandas as pd

DATA_DIR = Path(__file__).parent / "ml-data"
OUTPUT_DIR = Path(__file__).parent / "data"
OUTPUT_FILE = OUTPUT_DIR / "movielens_tags.jsonl"

TOP_TAGS = 10  # Her film icin kac tag saklanacak


def load_tags() -> pd.DataFrame:
    tags_path = DATA_DIR / "tags.csv"
    if not tags_path.exists():
        raise FileNotFoundError(
            f"{tags_path} bulunamadi. Once movielens_to_neighbors.py calistir."
        )
    print(f"tags.csv yukleniyor: {tags_path}")
    tags = pd.read_csv(tags_path, dtype={"userId": int, "movieId": int, "tag": str})
    print(f"Yuklendi: {len(tags)} tag satiri, {tags['movieId'].nunique()} film")
    return tags


def load_links() -> dict[int, int]:
    links_path = DATA_DIR / "links.csv"
    if not links_path.exists():
        raise FileNotFoundError(
            f"{links_path} bulunamadi. Once movielens_to_neighbors.py calistir."
        )
    links = pd.read_csv(links_path, dtype={"movieId": int})
    # tmdbId NaN olabilir — 0 olarak doldur, sonra filtrele
    ml_to_tmdb: dict[int, int] = dict(
        zip(links["movieId"], links["tmdbId"].fillna(0).astype(int))
    )
    valid = sum(1 for v in ml_to_tmdb.values() if v > 0)
    print(f"links.csv: {len(ml_to_tmdb)} entry, {valid} gecerli tmdb_id")
    return ml_to_tmdb


def compute_top_tags(tags: pd.DataFrame) -> dict[int, list[str]]:
    """Her movieId icin top-N tag listesi dondur."""
    print("Tag frekanslari hesaplaniyor...")
    top_tags: dict[int, list[str]] = {}

    for movie_id, group in tags.groupby("movieId"):
        # Normalize: kucuk harf, bos karakter trim
        tag_list = (
            group["tag"]
            .dropna()
            .str.lower()
            .str.strip()
            .tolist()
        )
        # Bos veya cok kisa tag'leri filtrele
        tag_list = [t for t in tag_list if len(t) >= 2]
        if not tag_list:
            continue
        counter = Counter(tag_list)
        top_tags[int(movie_id)] = [tag for tag, _ in counter.most_common(TOP_TAGS)]

    print(f"Hesaplandi: {len(top_tags)} film icin tag seti")
    return top_tags


def export_jsonl(
    top_tags: dict[int, list[str]],
    ml_to_tmdb: dict[int, int],
) -> int:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    written = 0
    skipped_no_tmdb = 0

    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        for ml_id, tags in top_tags.items():
            tmdb_id = ml_to_tmdb.get(ml_id, 0)
            if not tmdb_id:
                skipped_no_tmdb += 1
                continue
            record = {
                "tmdb_id": tmdb_id,
                "movielens_id": ml_id,
                "tags": tags,
            }
            f.write(json.dumps(record, ensure_ascii=False) + "\n")
            written += 1

    print(f"Output: {OUTPUT_FILE}")
    print(f"Yazildi: {written} satir")
    print(f"Atlandi (tmdb_id yok): {skipped_no_tmdb} film")
    return written


if __name__ == "__main__":
    tags_df = load_tags()
    ml_to_tmdb = load_links()
    top_tags = compute_top_tags(tags_df)
    count = export_jsonl(top_tags, ml_to_tmdb)
    print(f"Bitti — {count} film icin tags export edildi: {OUTPUT_FILE}")
    print()
    print("Sonraki adim (v3.1): Bu dosyayi Supabase symbolic_features tablosuna")
    print("  upsert etmek icin ayri bir upload script kullanilacak.")
