// Dış API circuit breaker sağlık kontrolü — izleme araçları için açık endpoint.
// Auth gerektirmez. Tüm kaynaklara ait circuit durumunu ve zaman damgasını döner.

import { NextResponse } from "next/server";
import { getAllCircuitStates } from "@/lib/external/circuitBreaker";

export const dynamic = "force-dynamic";

export async function GET() {
  const sources = getAllCircuitStates();
  return NextResponse.json({
    sources,
    timestamp: new Date().toISOString(),
  });
}
