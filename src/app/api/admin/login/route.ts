import { NextRequest, NextResponse } from "next/server";
import { login } from "@/lib/admin-auth";

export async function POST(req: NextRequest) {
  const { password } = await req.json().catch(() => ({ password: "" }));
  await new Promise((r) => setTimeout(r, 400)); // slow down guessing
  return (await login(String(password || ""))) ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: "Wrong password" }, { status: 401 });
}
