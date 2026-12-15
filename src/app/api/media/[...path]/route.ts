/** Demo mode only: serves local media with Range support (needed for video) and CORS. */
import fs from "node:fs";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { localDir } from "@/lib/media";

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp", wav: "audio/wav", mp3: "audio/mpeg", mp4: "video/mp4", webm: "video/webm" };

export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const parts = (await ctx.params).path;
  if (parts.some((x) => x.includes(".."))) return new NextResponse("Bad path", { status: 400 });
  const full = path.join(localDir(), ...parts);
  if (!fs.existsSync(full)) return new NextResponse("Not found", { status: 404 });
  const size = fs.statSync(full).size, type = TYPES[full.split(".").pop() || ""] || "application/octet-stream";
  const base = { "Content-Type": type, "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" };
  const range = req.headers.get("range");
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m && m[1] ? Number(m[1]) : 0, end = m && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    const buf = Buffer.alloc(end - start + 1); const fd = fs.openSync(full, "r"); fs.readSync(fd, buf, 0, buf.length, start); fs.closeSync(fd);
    return new NextResponse(buf, { status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(buf.length) } });
  }
  return new NextResponse(fs.readFileSync(full), { headers: { ...base, "Content-Length": String(size) } });
}
