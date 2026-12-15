/** Checks unfinished videos. Call every few minutes (Supabase pg_cron, Vercel Cron or any uptime pinger) with ?key=CRON_SECRET. */
import { NextRequest, NextResponse } from "next/server";
import { pollAll } from "@/lib/core";
import { env } from "@/lib/env";

export const maxDuration = 60;
export async function GET(req: NextRequest) {
  const key = req.nextUrl.searchParams.get("key") || req.headers.get("authorization")?.replace("Bearer ", "") || "";
  if (!env.cronSecret || key !== env.cronSecret) return new NextResponse("forbidden", { status: 403 });
  return NextResponse.json({ checked: await pollAll() });
}
