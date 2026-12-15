import { NextRequest, NextResponse } from "next/server";
import { getPublic } from "@/lib/core";

export async function GET(_: NextRequest, ctx: { params: Promise<{ slug: string }> }) {
  const card = await getPublic((await ctx.params).slug);
  const headers = { "Access-Control-Allow-Origin": "*" };
  return card ? NextResponse.json(card, { headers }) : NextResponse.json({ error: "not found" }, { status: 404, headers });
}
