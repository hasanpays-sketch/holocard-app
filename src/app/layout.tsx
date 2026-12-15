import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  metadataBase: new URL(env.appUrl),
  title: "HoloCard: your business card as a talking hologram",
  description: "Turn one photo and your voice into a hologram business card. Share it by link, QR code or NFC tap.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#04080c" };

const PIXEL = process.env.NEXT_PUBLIC_META_PIXEL_ID, GTAG = process.env.NEXT_PUBLIC_GOOGLE_TAG_ID, ADS = process.env.NEXT_PUBLIC_GOOGLE_ADS_PURCHASE_LABEL;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
        <link rel="stylesheet" href="/holo/app.css" />
      </head>
      <body>
        {children}
        {PIXEL && <Script id="px" strategy="afterInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${PIXEL}');fbq('track','PageView');`}</Script>}
        {GTAG && <><Script src={`https://www.googletagmanager.com/gtag/js?id=${GTAG}`} strategy="afterInteractive" /><Script id="gt" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());gtag('config','${GTAG}');${GTAG.startsWith("AW-") && ADS ? `window.HOLO_ADS='${GTAG}/${ADS}';` : ""}`}</Script></>}
      </body>
    </html>
  );
}
