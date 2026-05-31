/**
 * FAZ 3.4 — Person signatures recompute worker.
 *
 * Bir kullanıcı için ya yönetmen ya da sanatçı imzalarını yeniden hesaplar.
 *
 * Director path:
 *   1. Movies tablosundan rating ≥ 6 + dna != null filmleri çek
 *   2. Her film için TMDB credits → director'ı bul (cached fetch)
 *   3. Director bazında grupla → computePersonSignature → savePersonSignature
 *   4. updateUserPersonAffinity (rating ortalaması, interaction count)
 *
 * Artist path:
 *   1. spotify_connections refresh_token → access_token elde et
 *   2. /me/top/artists?limit=50 al
 *   3. Her artist için MusicBrainz mbid bul (searchMbArtist)
 *   4. Track-level DNA olmadığı için signature boş, sadece affinity güncelle
 *      (Spotify ranking'i interaction proxy)
 */

import { inngest } from "../client";
import type { PersonSignaturesRecomputePayload } from "../types";
import { getSupabaseAdmin } from "@/lib/supabase-admin";
import { getMovieCredits, getSeriesCredits } from "@/lib/external/tmdb";
import { searchMbArtist, getInfluenceGraph } from "@/lib/external/musicbrainz";
import {
  computePersonSignature,
  savePersonSignature,
  updateUserPersonAffinity,
  invalidatePersonCache,
  type PersonSignatureRecord,
} from "@/lib/recommender/personSignature";

interface MovieRow {
  tmdb_id: number;
  title: string;
  rating: number;
  dna: {
    pacing?: number;
    mood?: number;
    complexity?: number;
    visuality?: number;
    dialogueDensity?: number;
    narrativeLinearity?: number;
    emotionalIntensity?: number;
    realismLevel?: number;
    atmosphere?: string[];
    themes?: string[];
    cinematography?: string[];
  } | null;
}

interface DirectorAggregate {
  personId: number;
  name: string;
  works: Array<{
    id: string;
    title: string;
    rating: number;
    /** TMDB cast order index — 0 başrol, yönetmen için her zaman 0 */
    castIndex: number;
    dna: NonNullable<MovieRow["dna"]>;
  }>;
}

interface SpotifyTopArtist {
  id: string;
  name: string;
}

const MAX_DIRECTOR_FETCH = 500;     // Kullanıcının tüm kütüphanesini tarar (~500 eser yeterli)
const MAX_DIRECTORS_TO_PROCESS = 50; // En fazla kaç person için imza üretiriz
const MAX_TOP_ARTISTS = 30;          // Spotify'dan kaç artist çekeceğiz

/**
 * Rating → affinity weight haritası (2026-05-25 revize).
 *
 * Eski sürüm: 10→100, 9→55, 8→30, 7→15, 6→8 (5 kademe).
 * Yeni sürüm: her tam puana özel + yarım puan kademeli düzenli ölçek.
 *
 * Tasarım kriteri:
 *   - 10 verdiğin filmin ekibi tek başına bile lider sıralamada yer alabilsin
 *     (10 puanlık tek eser ≈ 9 puanlık iki esere yakın).
 *   - 9 ile 8 arasındaki uçurum 8 ile 7 arasından daha büyük olsun
 *     (kullanıcı "favori" hissini 9+ ile veriyor).
 *   - 5 ve altı affinity'ye katkı SIFIR (sevmediği eser eki üzerine yazılmasın).
 *
 *   r=10 → 100
 *   r= 9 →  60
 *   r= 8 →  32
 *   r= 7 →  16
 *   r= 6 →   8
 *   r≤ 5 →   0
 */
export function ratingAffinityWeight(rating: number): number {
  if (rating >= 10) return 100;
  if (rating >= 9) return 60;
  if (rating >= 8) return 32;
  if (rating >= 7) return 16;
  if (rating >= 6) return 8;
  return 0;
}

/**
 * Rol → ağırlık (2026-05-25).
 *
 * Bir eserdeki "ana karakter" diğer karakterlerden daha çok puan getirsin.
 * Yönetmen / dizi yaratıcısı tam ağırlık (1.0).
 * Cast tablosu TMDB sıralamasında (order) gelir — index 0 başrol.
 *
 *   director / creator   → 1.0
 *   cast index 0 (lead)  → 1.0
 *   cast index 1         → 0.65
 *   cast index 2         → 0.45
 *   cast index 3         → 0.30
 *   cast index 4         → 0.20
 *   cast index ≥ 5       → 0.12
 */
export function roleWeight(role: "director" | "actor", castIndex: number): number {
  if (role === "director") return 1.0;
  if (castIndex <= 0) return 1.0;
  if (castIndex === 1) return 0.65;
  if (castIndex === 2) return 0.45;
  if (castIndex === 3) return 0.30;
  if (castIndex === 4) return 0.20;
  return 0.12;
}

async function getSpotifyAccessTokenServerSide(userId: string): Promise<string | null> {
  const sb = getSupabaseAdmin();
  if (!sb) return null;

  const { data } = await sb
    .from("spotify_connections")
    .select("refresh_token")
    .eq("user_id", userId)
    .maybeSingle();

  if (!data?.refresh_token) return null;

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  try {
    const tokenRes = await fetch("https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: data.refresh_token,
      }),
    });
    if (!tokenRes.ok) return null;
    const tokens = (await tokenRes.json()) as { access_token?: string; refresh_token?: string };

    if (tokens.refresh_token && tokens.refresh_token !== data.refresh_token) {
      await sb.from("spotify_connections").update({ refresh_token: tokens.refresh_token }).eq("user_id", userId);
    }
    return tokens.access_token ?? null;
  } catch {
    return null;
  }
}

async function fetchSpotifyTopArtists(accessToken: string, limit: number): Promise<SpotifyTopArtist[]> {
  try {
    const res = await fetch(
      `https://api.spotify.com/v1/me/top/artists?time_range=medium_term&limit=${limit}`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { items?: Array<{ id: string; name: string }> };
    return (data.items ?? []).map((a) => ({ id: a.id, name: a.name }));
  } catch {
    return [];
  }
}

export const computePersonSignaturesFn = inngest.createFunction(
  {
    id: "compute-person-signatures",
    retries: 1,
    concurrency: { limit: 3 },
    triggers: [{ event: "person.signatures.recompute" }],
  },
  async ({ event, step }) => {
    const { jobId, userId, personType, scope } =
      event.data as PersonSignaturesRecomputePayload;
    // 2026-05-21: scope yoksa eski davranışı koru → "movies"
    const targetScope: "movies" | "series" | "music" =
      scope === "series" ? "series" : scope === "music" ? "music" : "movies";
    const sb = getSupabaseAdmin();

    await step.run("mark-running", async () => {
      if (sb) {
        await sb
          .from("jobs")
          .update({ status: "running", started_at: new Date().toISOString() })
          .eq("id", jobId);
      }
    });

    if (!sb) {
      return { ok: false, reason: "supabase-admin-unavailable" };
    }

    if (personType === "director" || personType === "actor") {
      const sourceTable = targetScope === "series" ? "series" : "movies";

      // 1. Kullanıcının izlediği rating ≥ 6 eserleri çek.
      //    DNA != null filtresi YOK (affinity için DNA gerekmez, signature DNA olmayanları skip eder)
      //    Sıralama rating desc: limit'e takılırsa en sevilen eserler garantili dahil
      const items = await step.run(`fetch-user-${sourceTable}`, async () => {
        const { data, error } = await sb
          .from(sourceTable)
          .select("tmdb_id, title, rating, dna")
          .eq("user_id", userId)
          .gte("rating", 6)
          .order("rating", { ascending: false })
          .limit(MAX_DIRECTOR_FETCH);
        if (error || !data) return [];
        return (data as MovieRow[]).filter((m) => m.tmdb_id);
      });

      if (items.length === 0) {
        await step.run("persist-empty", async () => {
          await sb
            .from("jobs")
            .update({
              status: "completed",
              result: { processed: 0, scope: targetScope, reason: "no-eligible-items" },
              finished_at: new Date().toISOString(),
            })
            .eq("id", jobId);
        });
        return { ok: true, processed: 0, scope: targetScope };
      }

      // 2. Her eser için TMDB credits → person map
      //    movies → getMovieCredits   (director or top cast)
      //    series → getSeriesCredits  (creator or top cast)
      //    DNA opsiyonel; signature builder DNA'sızları skip eder
      const personMap = await step.run("fetch-credits", async () => {
        const emptyDna = {} as NonNullable<MovieRow["dna"]>;
        const map = new Map<number, DirectorAggregate>();
        for (const item of items) {
          const credits =
            targetScope === "series"
              ? await getSeriesCredits(item.tmdb_id)
              : await getMovieCredits(item.tmdb_id);

          // personType === "director" → tek kişi (movie director / series creator)
          //                "actor"    → top 5 cast (cast order index'i ile)
          const people: Array<{ id: number; name: string; castIndex: number }> = [];
          if (personType === "director") {
            if (credits.director) {
              people.push({ ...credits.director, castIndex: 0 });
            }
          } else {
            const castList = credits.cast ?? [];
            for (let i = 0; i < castList.length; i++) {
              const c = castList[i];
              if (c.id && c.name) people.push({ id: c.id, name: c.name, castIndex: i });
            }
          }

          for (const person of people) {
            const key = person.id;
            const existing = map.get(key);
            const work = {
              id: String(item.tmdb_id),
              title: item.title,
              rating: item.rating,
              castIndex: person.castIndex,
              dna: item.dna ?? emptyDna,
            };
            if (existing) {
              // Aynı kişi birden çok eser → her eseri ekle (her eserin kendi castIndex'i olur)
              existing.works.push(work);
            } else {
              map.set(key, {
                personId: person.id,
                name: person.name,
                works: [work],
              });
            }
          }
        }
        // Top N — sıralamayı role-weighted affinity'ye göre yap
        const computeScore = (agg: DirectorAggregate): number =>
          agg.works.reduce(
            (s, w) =>
              s +
              ratingAffinityWeight(w.rating) *
                roleWeight(personType as "director" | "actor", w.castIndex),
            0,
          );
        return Array.from(map.values())
          .sort((a, b) => computeScore(b) - computeScore(a))
          .slice(0, MAX_DIRECTORS_TO_PROCESS);
      });

      // 3. Her person için affinity update (her zaman) + signature kaydet (DNA varsa)
      const persisted = await step.run("compute-and-save", async () => {
        const results: Array<{ extId: string; name: string; works: number; affinity: number }> = [];
        for (const dir of personMap) {
          // 2026-05-25 — Rating × Role weighted affinity:
          //   rating_weight(r=10) = 100, r=9 = 60, r=8 = 32, r=7 = 16, r=6 = 8
          //   role_weight(director) = 1.0
          //   role_weight(actor)    = 1.0 / 0.65 / 0.45 / 0.30 / 0.20 / 0.12 (cast index'e göre)
          //   affinity_score = SUM(rating_weight × role_weight) for that person
          //
          // Bu sayede: 1 film @10'da başrol oynayan oyuncu (100), 4 film @7'de
          // 3. karakter olan oyuncudan (4×16×0.45=29) daha yüksek çıkar.
          // Yönetmen tarafında: 1 film @10 = 100, 5 film @9 = 300 → çok izlenen
          // yönetmen lider olur. Tek 10 puanlık eserin yönetmeni "favori" sayılır.
          const affinity = dir.works.reduce(
            (sum, w) =>
              sum +
              ratingAffinityWeight(w.rating) *
                roleWeight(personType as "director" | "actor", w.castIndex),
            0,
          );
          if (affinity > 0) {
            await updateUserPersonAffinity(
              userId,
              personType,
              String(dir.personId),
              affinity,
              dir.works.length,
              targetScope === "music" ? "music" : targetScope,
            );
          }

          // Signature — sadece DNA olan eserlerden hesaplanır; yoksa skip
          const record: PersonSignatureRecord = computePersonSignature(
            personType,
            String(dir.personId),
            dir.name,
            dir.works,
          );
          if (record.sourceCount > 0) {
            await savePersonSignature(record);
          }

          results.push({
            extId: String(dir.personId),
            name: dir.name,
            works: dir.works.length,
            affinity,
          });
        }
        return results;
      });

      await step.run("persist-result", async () => {
        await sb
          .from("jobs")
          .update({
            status: "completed",
            result: {
              personType,
              scope: targetScope,
              processed: persisted.length,
              itemsScanned: items.length,
              persons: persisted.slice(0, 20),
            },
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId);
      });

      return { ok: true, processed: persisted.length, scope: targetScope };
    }

    // ---- ARTIST PATH ----
    const accessToken = await step.run("get-spotify-token", async () => {
      return await getSpotifyAccessTokenServerSide(userId);
    });

    if (!accessToken) {
      await step.run("persist-no-spotify", async () => {
        await sb
          .from("jobs")
          .update({
            status: "failed",
            error: "Spotify hesabı bağlı değil veya token yenilenemedi.",
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId);
      });
      return { ok: false, reason: "no-spotify-token" };
    }

    const topArtists = await step.run("fetch-top-artists", async () => {
      return await fetchSpotifyTopArtists(accessToken, MAX_TOP_ARTISTS);
    });

    if (topArtists.length === 0) {
      await step.run("persist-empty-artists", async () => {
        await sb
          .from("jobs")
          .update({
            status: "completed",
            result: { processed: 0, reason: "no-top-artists" },
            finished_at: new Date().toISOString(),
          })
          .eq("id", jobId);
      });
      return { ok: true, processed: 0 };
    }

    // Her artist için MusicBrainz mbid bul, influence graph çek, signature kaydet (boş)
    // Affinity score = (totalArtists - rank) / totalArtists × 10  (top-1 → 10, son → ~0)
    const persisted = await step.run("save-artist-signatures", async () => {
      const results: Array<{ extId: string; name: string }> = [];
      const total = topArtists.length;
      for (let i = 0; i < topArtists.length; i++) {
        const artist = topArtists[i];
        const rank = i + 1;
        const affinity = ((total - i) / total) * 10;

        const mb = await searchMbArtist(artist.name);
        const extId = mb?.id ?? `spotify:${artist.id}`; // fallback: spotify id

        const influences = mb?.id ? await getInfluenceGraph(mb.id) : [];

        // Track-level DNA olmadığından signature numerik kısmı boş
        const record: PersonSignatureRecord = {
          personType: "artist",
          extId,
          name: artist.name,
          signature: {
            dominantAtmosphere: [],
            dominantThemes: [],
            dominantCinematography: [],
          },
          works: [],
          influences: influences.map((inf) => ({
            extId: inf.extId,
            type: inf.type,
            score: inf.score,
          })),
          sourceCount: 0,
        };
        await savePersonSignature(record);
        await updateUserPersonAffinity(userId, "artist", extId, affinity, rank);

        results.push({ extId, name: artist.name });
      }
      return results;
    });

    await step.run("persist-artist-result", async () => {
      await sb
        .from("jobs")
        .update({
          status: "completed",
          result: {
            personType,
            processed: persisted.length,
            artists: persisted.slice(0, 20),
          },
          finished_at: new Date().toISOString(),
        })
        .eq("id", jobId);
    });

    return { ok: true, processed: persisted.length };
  },
);

// ─────────────────────────────────────────────────────────────────────────────
// SYNC helper — Inngest dışında, doğrudan API route'tan çağrılır
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Senkron person signatures recompute.
 *
 * Inngest event/job kuyruğunu bypass eder: kullanıcı "Yeniden Hesapla" butonuna
 * basınca recompute Inngest delay'i yüzünden bekliyor, sonra cache eski data
 * dönüyor. Bu helper aynı işi tek HTTP request içinde yapıp affinity tablosunu
 * günceller, person cache'i invalide eder.
 *
 * Tek user için tipik süre: ~1-3sn (TMDB credits 7-gün cached → çoğu hit).
 */
export async function runPersonSignaturesRecomputeSync(
  userId: string,
  personType: "director" | "actor",
  scope: "movies" | "series",
): Promise<{ ok: boolean; processed: number; itemsScanned: number; reason?: string }> {
  const sb = getSupabaseAdmin();
  if (!sb) return { ok: false, processed: 0, itemsScanned: 0, reason: "no-supabase" };

  const sourceTable = scope === "series" ? "series" : "movies";

  // 1. İlgili eserleri çek — DNA filtresi YOK (affinity için DNA gerekmez).
  //    Signature kısmı DNA'sı olmayanları sessizce skip eder.
  //    Sıralama rating-desc + 500 üst limit: en sevilen filmler garantili dahil.
  const { data, error } = await sb
    .from(sourceTable)
    .select("tmdb_id, title, rating, dna")
    .eq("user_id", userId)
    .gte("rating", 6)
    .order("rating", { ascending: false })
    .limit(MAX_DIRECTOR_FETCH);
  if (error || !data) return { ok: false, processed: 0, itemsScanned: 0, reason: "fetch-failed" };

  const items = (data as MovieRow[]).filter((m) => m.tmdb_id);
  if (items.length === 0) {
    return { ok: true, processed: 0, itemsScanned: 0, reason: "no-eligible-items" };
  }

  // 2. Credits çek → person aggregate (DNA opsiyonel — affinity için gerekmez)
  // Boş DNA placeholder'ı, signature builder DNA olmayanları zaten validWorks filtresinde atıyor
  const emptyDna = {} as NonNullable<MovieRow["dna"]>;
  const map = new Map<number, DirectorAggregate>();
  for (const item of items) {
    const credits =
      scope === "series"
        ? await getSeriesCredits(item.tmdb_id)
        : await getMovieCredits(item.tmdb_id);

    const people: Array<{ id: number; name: string; castIndex: number }> = [];
    if (personType === "director") {
      if (credits.director) people.push({ ...credits.director, castIndex: 0 });
    } else {
      const castList = credits.cast ?? [];
      for (let i = 0; i < castList.length; i++) {
        const c = castList[i];
        if (c.id && c.name) people.push({ id: c.id, name: c.name, castIndex: i });
      }
    }

    for (const person of people) {
      const work = {
        id: String(item.tmdb_id),
        title: item.title,
        rating: item.rating,
        castIndex: person.castIndex,
        dna: item.dna ?? emptyDna,
      };
      const existing = map.get(person.id);
      if (existing) existing.works.push(work);
      else map.set(person.id, { personId: person.id, name: person.name, works: [work] });
    }
  }

  const computeScore = (agg: DirectorAggregate): number =>
    agg.works.reduce(
      (s, w) => s + ratingAffinityWeight(w.rating) * roleWeight(personType, w.castIndex),
      0,
    );
  const topPersons = Array.from(map.values())
    .sort((a, b) => computeScore(b) - computeScore(a))
    .slice(0, MAX_DIRECTORS_TO_PROCESS);

  // 3. Affinity her zaman güncellenir (DNA gerekmez); signature ancak DNA varsa
  let processed = 0;
  for (const dir of topPersons) {
    const affinity = computeScore(dir);
    // Affinity = 0 ise yazma (5 altı puanlar kalmış olamaz çünkü ≥6 filtresi var,
    // ama yine de güvenlik için)
    if (affinity <= 0) continue;

    await updateUserPersonAffinity(
      userId,
      personType,
      String(dir.personId),
      affinity,
      dir.works.length,
      scope,
    );

    // Signature — sadece DNA olan eserlerden hesaplanır; yoksa skip
    const record: PersonSignatureRecord = computePersonSignature(
      personType,
      String(dir.personId),
      dir.name,
      dir.works,
    );
    if (record.sourceCount > 0) {
      await savePersonSignature(record);
    }
    processed++;
  }

  // 4. Cache invalidate
  invalidatePersonCache(userId);

  return { ok: true, processed, itemsScanned: items.length };
}
