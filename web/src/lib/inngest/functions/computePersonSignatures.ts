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
    dna: NonNullable<MovieRow["dna"]>;
  }>;
}

interface SpotifyTopArtist {
  id: string;
  name: string;
}

const MAX_DIRECTOR_FETCH = 100;     // En fazla kaç filmin credits'ini çekeriz
const MAX_DIRECTORS_TO_PROCESS = 30; // En fazla kaç director için imza üretiriz
const MAX_TOP_ARTISTS = 30;          // Spotify'dan kaç artist çekeceğiz

/**
 * Rating → affinity weight haritası (2026-05-21).
 *
 * 10 puan verdiğin filmin/dizinin yönetmen + oyuncuları affinity tablosunda
 * lider olsun, 9-8-7-6'ya doğru gerilemesin. Eski karesel formül (r²×0.51)
 * count-bias yapıyordu: 5 film @7 = 5×25=125; 1 film @10 = 51. Yani çok
 * izlenen ortalama actor, en sevilen filmin kahramanını eziyordu.
 *
 * Yeni formül logaritmik değil — kademe halinde rating'i SERT pulluyor:
 *   r=10 → 100
 *   r= 9 →  55
 *   r= 8 →  30
 *   r= 7 →  15
 *   r= 6 →   8
 *
 * Karşılaştırmalar:
 *   - 1 film @10 (=100)  > 6 film @7 (=90)
 *   - 1 film @10 (=100)  > 3 film @8 (=90)
 *   - 2 film @10 (=200)  > 13 film @7 (=195)
 */
export function ratingAffinityWeight(rating: number): number {
  if (rating >= 10) return 100;
  if (rating >= 9) return 55;
  if (rating >= 8) return 30;
  if (rating >= 7) return 15;
  if (rating >= 6) return 8;
  return 0;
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

      // 1. Kullanıcının izlediği rating ≥ 6 + dna != null eserleri çek
      const items = await step.run(`fetch-user-${sourceTable}`, async () => {
        const { data, error } = await sb
          .from(sourceTable)
          .select("tmdb_id, title, rating, dna")
          .eq("user_id", userId)
          .gte("rating", 6)
          .not("dna", "is", null)
          .limit(MAX_DIRECTOR_FETCH);
        if (error || !data) return [];
        return (data as MovieRow[]).filter((m) => m.tmdb_id && m.dna);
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
      const personMap = await step.run("fetch-credits", async () => {
        const map = new Map<number, DirectorAggregate>();
        for (const item of items) {
          if (!item.dna) continue;
          const credits =
            targetScope === "series"
              ? await getSeriesCredits(item.tmdb_id)
              : await getMovieCredits(item.tmdb_id);

          // personType === "director" → tek kişi (movie director / series creator)
          //                "actor"    → top 5 cast
          const people: Array<{ id: number; name: string }> = [];
          if (personType === "director") {
            if (credits.director) people.push(credits.director);
          } else {
            for (const c of credits.cast ?? []) {
              if (c.id && c.name) people.push({ id: c.id, name: c.name });
            }
          }

          for (const person of people) {
            const key = person.id;
            const existing = map.get(key);
            const work = {
              id: String(item.tmdb_id),
              title: item.title,
              rating: item.rating,
              dna: item.dna,
            };
            if (existing) {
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
        // Top N — sıralamayı affinity'ye göre yap (eski work-count sıralaması daha az anlamlı)
        return Array.from(map.values())
          .sort((a, b) => {
            const aff = (w: { rating: number }) => ratingAffinityWeight(w.rating);
            const aScore = a.works.reduce((s, w) => s + aff(w), 0);
            const bScore = b.works.reduce((s, w) => s + aff(w), 0);
            return bScore - aScore;
          })
          .slice(0, MAX_DIRECTORS_TO_PROCESS);
      });

      // 3. Her person için signature hesapla + kaydet + affinity update
      const persisted = await step.run("compute-and-save", async () => {
        const results: Array<{ extId: string; name: string; works: number; affinity: number }> = [];
        for (const dir of personMap) {
          const record: PersonSignatureRecord = computePersonSignature(
            personType,
            String(dir.personId),
            dir.name,
            dir.works,
          );
          if (record.sourceCount === 0) continue;

          await savePersonSignature(record);

          // 2026-05-21 — Rating-DOMİNANT affinity (eski karesel formül yetersizdi):
          //   weight(r=10) = 100
          //   weight(r=9)  = 55
          //   weight(r=8)  = 30
          //   weight(r=7)  = 15
          //   weight(r=6)  = 8
          //   affinity_score = SUM(weight) across user's works for that person
          //
          // Bu sayede: 1 film @10 = ~6 film @7'ye eşit, kullanıcının "favori filmlerinin
          // ekibi" doğal olarak en yükseğe çıkar — sadece çok izlenen değil.
          const affinity = dir.works.reduce(
            (sum, w) => sum + ratingAffinityWeight(w.rating),
            0,
          );
          await updateUserPersonAffinity(
            userId,
            personType,
            String(dir.personId),
            affinity,
            dir.works.length,
            targetScope === "music" ? "music" : targetScope,
          );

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
