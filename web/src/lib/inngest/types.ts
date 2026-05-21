export interface AnalyzeDnaBatchPayload {
  jobId: string;
  userId: string;
  scope: "movie" | "series";
  items: Array<{
    tmdbId: number;
    title: string;
    userRating?: number;
    userReview?: string;
    userTags?: string[];
    customLists?: string[];
  }>;
}

export interface PersonSignaturesRecomputePayload {
  jobId: string;
  userId: string;
  personType: "director" | "artist" | "actor";
  /**
   * 2026-05-21: hangi domain'den affinity hesaplanacağı.
   *   - "movies" (varsayılan): movies tablosundan
   *   - "series": series tablosundan (creators + cast)
   *   - "music": Spotify path (artist için)
   * Eski payload'larda yoksa "movies" kabul edilir → geriye dönük uyumlu.
   */
  scope?: "movies" | "series" | "music";
}

export interface EmbedItemPayload {
  jobId?: string;
  scope: "movie" | "series" | "music" | "book" | "person";
  extId: string;
  /** Önceden hazırlanmış metin; yoksa worker scope'a göre DB'den çekip kendi üretir. */
  text?: string;
}

export interface CentroidRecomputePayload {
  jobId?: string;
  userId: string;
  scope: "movie" | "series" | "music" | "book";
}

export interface LibraryImportedPayload {
  userId: string;
  scope: "movies" | "series" | "music";
  /** Number of items added in this import batch (optional, informational). */
  count?: number;
}

export interface CanonicalTagsBackfillPayload {
  jobId?: string;
  mediaType?: "movie" | "series" | "all";
  limit?: number;
  dryRun?: boolean;
}

/** Inngest event registry (typed events). */
export type Events = {
  "dna.batch.requested": { data: AnalyzeDnaBatchPayload };
  "person.signatures.recompute": { data: PersonSignaturesRecomputePayload };
  "embed.item.requested": { data: EmbedItemPayload };
  "centroid.recompute.requested": { data: CentroidRecomputePayload };
  "library.imported": { data: LibraryImportedPayload };
  "canonical.tags.backfill.requested": { data: CanonicalTagsBackfillPayload };
};
