import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { analyzeDnaBatchFn } from "@/lib/inngest/functions/analyzeDnaBatch";
import { computePersonSignaturesFn } from "@/lib/inngest/functions/computePersonSignatures";
import { embedItemFn } from "@/lib/inngest/functions/embedItem";
import { recomputeUserCentroidFn } from "@/lib/inngest/functions/recomputeUserCentroid";

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [
    analyzeDnaBatchFn,
    computePersonSignaturesFn,
    embedItemFn,
    recomputeUserCentroidFn,
  ],
});
