import Script from "next/script";
import type { Metadata } from "next";
import { isAdmin } from "@/lib/admin-auth";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "HoloCard admin", robots: { index: false } };

export default async function Admin() {
  const ok = await isAdmin();
  return (
    <>
      <link rel="stylesheet" href="/holo/admin.css" />
      {ok ? <div id="adminRoot" /> : (
        <form id="login" className="login">
          <h1>HoloCard admin</h1>
          {!env.adminPassword && <p className="bad">Set ADMIN_PASSWORD in the app settings first.</p>}
          <input type="password" name="password" placeholder="Password" autoComplete="current-password" required />
          <button className="b p">Log in</button><p className="bad" id="loginErr"></p>
        </form>
      )}
      <Script src="/holo/admin.js" strategy="afterInteractive" />
    </>
  );
}
