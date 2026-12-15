/** Demo mode only: receives browser uploads into the local media folder. */
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { useSupabase } from "@/lib/env";
import { localDir, localSigOk } from "@/lib/media";

export async function PUT(req: NextRequest) {
  if (useSupabase) return new NextResponse("Not used", { status: 404 });
  const p = req.nextUrl.searchParams.get("p") || "", s = req.nextUrl.searchParams.get("s") || "";
  if (!localSigOk(p, s) || p.includes("..")) return new NextResponse("Forbidden", { status: 403 });
  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length > 50 * 1024 * 1024) return new NextResponse("Too large", { status: 413 });
  const full = path.join(localDir(), p); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, buf);
  return NextResponse.json({ ok: true });
}
