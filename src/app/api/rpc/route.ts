/** One endpoint for everything the visitor's browser calls. */
import { NextRequest } from "next/server";
import * as core from "@/lib/core";
import { signedUpload } from "@/lib/media";
import { ok, fail } from "@/lib/http";

const handlers: Record<string, (p: any) => Promise<unknown>> = {
  uploadUrl: (p) => signedUpload(String(p.kind || ""), String(p.mimeType || "")),
  saveLead: (p) => core.saveLead(p.lead, p.existing),
  generateLook: (p) => core.generateLook(p.slug, p.token, p.choice),
  lookStatus: (p) => core.lookStatus(p.slug, p.token),
  checkout: (p) => core.createCheckout(p.draft, p.tierId, p.existing),
  confirmPayment: (p) => core.confirmPayment(String(p.orderId || ""), String(p.paymentId || ""), String(p.signature || "")),
  saveVideo: (p) => core.saveVideo(p.slug, p.token, p.videoUrl),
  cardOwner: (p) => core.cardForOwner(String(p.slug || ""), String(p.token || "")),
};

export async function POST(req: NextRequest) {
  try {
    const { type, payload } = await req.json();
    const h = handlers[type];
    if (!h) return fail(new core.UserError("Unknown request"));
    return ok(await h(payload || {}));
  } catch (e) { return fail(e); }
}
