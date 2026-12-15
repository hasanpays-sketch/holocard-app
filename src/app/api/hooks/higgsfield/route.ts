/** Higgsfield "job finished" callback. The body isn't trusted: the job status is re-read from the API. */
import { NextRequest, NextResponse } from "next/server";
import { handleHook } from "@/lib/core";

export const maxDuration = 60;
export async function POST(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  try { await handleHook(q.get("c") || "", q.get("k") || "", q.get("t") || ""); } catch (e) { console.error("hf hook", e); }
  return NextResponse.json({ ok: true }); // always 2xx; the scheduled poll catches anything missed
}
