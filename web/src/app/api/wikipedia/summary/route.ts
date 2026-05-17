import { NextResponse } from "next/server";
import { getWikipediaSummary } from "@/lib/external/wikipedia";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const title = searchParams.get("title");
  if (!title) return NextResponse.json({ summary: null, error: "title required" }, { status: 400 });
  try {
    const summary = await getWikipediaSummary(title);
    return NextResponse.json({ summary });
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ summary: null, error: message }, { status: 500 });
  }
}
