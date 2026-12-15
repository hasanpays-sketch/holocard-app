import { NextResponse } from "next/server";
import { UserError } from "./core";

export function ok(data: unknown, headers?: Record<string, string>) { return NextResponse.json({ ok: true, data }, { headers }); }
export function fail(e: unknown) {
  if (e instanceof UserError) return NextResponse.json({ ok: false, error: e.message }, { status: 400 });
  console.error(e);
  return NextResponse.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 500 });
}
