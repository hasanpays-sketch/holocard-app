import crypto from "node:crypto";
import { cookies } from "next/headers";
import { env } from "./env";

const COOKIE = "hc_admin";
const sig = () => crypto.createHmac("sha256", env.adminPassword || "x").update("holocard-admin-v1").digest("hex");
export async function isAdmin() { if (!env.adminPassword) return false; return (await cookies()).get(COOKIE)?.value === sig(); }
export async function login(password: string) {
  if (!env.adminPassword || password.length !== env.adminPassword.length || !crypto.timingSafeEqual(Buffer.from(password), Buffer.from(env.adminPassword))) return false;
  (await cookies()).set(COOKIE, sig(), { httpOnly: true, secure: env.appUrl.startsWith("https"), sameSite: "lax", maxAge: 60 * 60 * 24 * 14, path: "/" });
  return true;
}
