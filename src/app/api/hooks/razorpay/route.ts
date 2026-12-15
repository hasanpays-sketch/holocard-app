/** Razorpay webhook (Dashboard → Webhooks → events: payment.captured, order.paid). Backup for the in-browser confirmation. */
import { NextRequest, NextResponse } from "next/server";
import { verifyWebhook } from "@/lib/payments";
import { db } from "@/lib/store";
import { markPaid } from "@/lib/core";

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get("x-razorpay-signature") || "")) return new NextResponse("bad signature", { status: 400 });
  try {
    const ev = JSON.parse(raw);
    if (ev.event === "payment.captured" || ev.event === "order.paid") {
      const pay = ev.payload?.payment?.entity;
      const orderId = pay?.order_id || ev.payload?.order?.entity?.id;
      const c = orderId ? await db().findCardByOrder(orderId) : null;
      if (c && pay?.status === "captured") await markPaid(c, pay.id);
    }
  } catch (e) { console.error("razorpay hook", e); }
  return NextResponse.json({ ok: true });
}
