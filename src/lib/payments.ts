/** Razorpay Orders + Checkout. In demo mode a test payment button is shown instead. */
import crypto from "node:crypto";
import { env, useRazorpay } from "./env";

export const paymentsLive = () => useRazorpay;

export async function createOrder(amountRupees: number, receipt: string, notes: Record<string, string>) {
  if (!useRazorpay) {
    if (process.env.DEMO !== "true") throw new Error("Payments are not set up yet.");
    return { id: `demo_order_${Date.now()}`, amount: amountRupees * 100, currency: "INR", demo: true };
  }
  const auth = Buffer.from(`${env.rzpKey}:${env.rzpSecret}`).toString("base64");
  const r = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount: Math.round(amountRupees * 100), currency: "INR", receipt: receipt.slice(0, 40), notes }),
  });
  if (!r.ok) throw new Error(`Payment could not start (${r.status}). Please try again.`);
  const j = await r.json();
  return { id: j.id as string, amount: j.amount as number, currency: "INR", demo: false };
}

const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function verifyCheckout(orderId: string, paymentId: string, signature: string) {
  if (!useRazorpay) return process.env.DEMO === "true" && orderId.startsWith("demo_order_");
  const exp = crypto.createHmac("sha256", env.rzpSecret).update(`${orderId}|${paymentId}`).digest("hex");
  return same(exp, String(signature || ""));
}

export function verifyWebhook(raw: string, signature: string) {
  if (!env.rzpWebhookSecret) return false;
  const exp = crypto.createHmac("sha256", env.rzpWebhookSecret).update(raw).digest("hex");
  return same(exp, String(signature || ""));
}
