/** "Save contact": a .vcf with name, role, phone, email, website, socials, card link and an embedded photo. */
import { NextRequest, NextResponse } from "next/server";
import { getPublic } from "@/lib/core";
import { env } from "@/lib/env";

const v = (s: string) => String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");

async function photo(url: string) {
  if (!url) return "";
  try { const r = await fetch(url); if (!r.ok) return ""; const b = Buffer.from(await r.arrayBuffer()); return b.length < 260000 ? b.toString("base64") : ""; } catch { return ""; }
}

export async function GET(_: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const c = await getPublic((await ctx.params).slug);
  if (!c) return new NextResponse("Not found", { status: 404 });
  const [first, ...rest] = c.name.split(" ");
  const p = await photo(c.faceUrl);
  const lines = [
    "BEGIN:VCARD", "VERSION:3.0", `N:${v(rest.join(" "))};${v(first)};;;`, `FN:${v(c.name)}`,
    c.company && `ORG:${v(c.company)}`, c.title && `TITLE:${v(c.title)}`,
    c.phone && `TEL;TYPE=CELL:${v(c.phone)}`, c.email && `EMAIL;TYPE=INTERNET:${v(c.email)}`, c.website && `URL:${v(c.website)}`,
    ...Object.entries(c.socials).map(([k, u]) => `X-SOCIALPROFILE;TYPE=${k}:${v(u)}`),
    ...Object.entries(c.socials).map(([k, u]) => `URL;TYPE=${k}:${v(u)}`),
    `URL;TYPE=HoloCard:${env.appUrl}/c/${c.slug}`,
    c.tagline && `NOTE:${v(c.tagline)}`,
    p && `PHOTO;ENCODING=b;TYPE=JPEG:${p}`, "END:VCARD",
  ].filter(Boolean);
  return new NextResponse(lines.join("\r\n"), { headers: { "Content-Type": "text/vcard; charset=utf-8", "Content-Disposition": `attachment; filename="${c.slug}.vcf"` } });
}
