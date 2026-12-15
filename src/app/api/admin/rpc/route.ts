import { NextRequest, NextResponse } from "next/server";
import * as core from "@/lib/core";
import { db } from "@/lib/store";
import { isAdmin } from "@/lib/admin-auth";
import { ok, fail } from "@/lib/http";
import type { Outfit, Tier } from "@/lib/config";

export const maxDuration = 60;
const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const cleanTier = (t: any): Tier => ({ tierId: s(t.tierId, 30).toLowerCase().replace(/[^a-z0-9-]/g, "-"), name: s(t.name, 60), price: Math.max(1, Math.round(Number(t.price) || 0)), mrp: Number(t.mrp) || undefined,
  features: s(t.features, 800), video: !!t.video, faq: !!t.faq, nfc: !!t.nfc, highlight: !!t.highlight, sortOrder: Number(t.sortOrder) || 0, active: !!t.active, character: !!t.character });
const cleanOutfit = (o: any): Outfit => ({ outfitId: s(o.outfitId, 40).toLowerCase().replace(/[^a-z0-9-]/g, "-"), label: s(o.label, 40), promptMen: s(o.promptMen, 400), promptWomen: s(o.promptWomen, 400),
  promptNeutral: s(o.promptNeutral, 400), sortOrder: Number(o.sortOrder) || 0, active: !!o.active, isDefault: !!o.isDefault });

const handlers: Record<string, (p: any) => Promise<unknown>> = {
  list: (p) => core.adminList(String(p.filter || "")),
  refresh: (p) => core.adminRefresh(p.slug),
  approve: (p) => core.adminApprove(p.slug),
  regenerate: (p) => core.adminRegenerate(p.slug, p.key, p.note || ""),
  start: (p) => core.adminStart(p.slug),
  nfc: (p) => core.adminSetNfc(p.slug, p.status),
  labStart: (p) => core.labStart(p),
  labCheck: (p) => core.labCheck(p.job),
  catalog: async () => ({ tiers: await db().getTiers(), outfits: await db().getOutfits() }),
  saveTiers: async (p) => { const t = (p.tiers || []).map(cleanTier).filter((x: Tier) => x.tierId && x.name); if (!t.some((x: Tier) => x.active)) throw new core.UserError("Keep at least one plan active."); await db().saveTiers(t); return true; },
  saveOutfits: async (p) => { const o = (p.outfits || []).map(cleanOutfit).filter((x: Outfit) => x.outfitId && x.label && x.promptNeutral); if (!o.some((x: Outfit) => x.active)) throw new core.UserError("Keep at least one outfit active."); await db().saveOutfits(o); return true; },
};

export async function POST(req: NextRequest) {
  if (!(await isAdmin())) return NextResponse.json({ ok: false, error: "Please log in." }, { status: 401 });
  try { const { type, payload } = await req.json(); const h = handlers[type]; if (!h) throw new core.UserError("Unknown request"); return ok(await h(payload || {})); }
  catch (e) { return fail(e); }
}
