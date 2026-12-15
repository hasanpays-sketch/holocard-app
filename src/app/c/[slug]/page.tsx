import Script from "next/script";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SHELL } from "@/lib/shell";
import { safeJson } from "@/lib/safe-json";
import { countView, getPublic } from "@/lib/core";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | undefined>> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const c = await getPublic((await params).slug);
  if (!c) return { title: "HoloCard", robots: { index: false } };
  const role = [c.title, c.company].filter(Boolean).join(" · ");
  const img = c.faceUrl || c.bodyUrl;
  return {
    title: `${c.name} · HoloCard`, description: role ? `${c.name}, ${role}. Tap to meet my hologram and save my contact.` : `Tap to meet ${c.name}'s hologram and save the contact.`,
    robots: { index: false, follow: false },
    openGraph: { title: `${c.name}: hologram business card`, description: role || "Tap to hear my intro and save my contact.", images: img ? [{ url: img }] : [], type: "profile" },
  };
}

export default async function CardPage({ params, searchParams }: P) {
  const { slug } = await params, sp = await searchParams;
  const card = await getPublic(slug);
  if (!card && !sp.k) notFound();
  if (card && !sp.k) countView(slug).catch(() => {});
  const init = { mode: "card", slug, card, ownerToken: sp.k || "", appUrl: env.appUrl, makeOwnUrl: "/create" };
  return (
    <>
      <div dangerouslySetInnerHTML={{ __html: SHELL }} />
      <script dangerouslySetInnerHTML={{ __html: `window.HOLO_INIT=${safeJson(init)};` }} />
      <Script src="https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js" strategy="afterInteractive" />
      <Script src="/holo/app.js" strategy="afterInteractive" />
    </>
  );
}
