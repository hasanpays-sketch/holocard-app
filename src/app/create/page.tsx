import Script from "next/script";
import type { Metadata } from "next";
import { SHELL } from "@/lib/shell";
import { safeJson } from "@/lib/safe-json";
import { activeOutfits, activeTiers, publicTiers } from "@/lib/core";
import { LIMITS } from "@/lib/config";
import { env, useRazorpay } from "@/lib/env";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Create your HoloCard", description: "One face photo and your voice become a talking hologram business card." };

export default async function Create({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const init = {
    mode: "create", appUrl: env.appUrl, preselect: sp.tier || "", previewSeconds: LIMITS.previewSeconds,
    tiers: publicTiers(await activeTiers()),
    outfits: (await activeOutfits()).map(({ outfitId, label, isDefault }) => ({ outfitId, label, isDefault })),
  };
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: SHELL }} />
      <script dangerouslySetInnerHTML={{ __html: `window.HOLO_INIT=${safeJson(init)};` }} />
      {useRazorpay && <Script src="https://checkout.razorpay.com/v1/checkout.js" strategy="afterInteractive" />}
      <Script src="/holo/app.js" strategy="afterInteractive" />
    </>
  );
}
