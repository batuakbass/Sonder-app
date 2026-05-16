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
  personType: "director" | "artist";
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

/** Inngest event registry (typed events). */
export type Events = {
  "dna.batch.requested": { data: AnalyzeDnaBatchPayload };
  "person.signatures.recompute": { data: PersonSignaturesRecomputePayload };
  "embed.item.requested": { data: EmbedItemPayload };
  "centroid.recompute.requested": { data: CentroidRecomputePayload };
};
