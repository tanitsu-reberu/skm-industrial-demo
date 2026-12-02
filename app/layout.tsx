import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
export const dynamic = "force-dynamic";
import { Manrope } from "next/font/google";
import { Header } from "@/components/header";
import { JsonLd } from "@/components/json-ld";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { SiteFooter } from "@/components/site-footer";
import { assetRecoveryScript } from "@/lib/asset-recovery";
import { organizationJsonLd } from "@/lib/structured-data";
import { criticalCss } from "@/lib/critical-css";
import { siteSearchPhrases } from "@/lib/seo";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin", "cyrillic"],
  variable: "--font-skm",
  display: "swap",
  preload: true,
  adjustFontFallback: true,
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "dark",
  themeColor: "#0A0A0A",
};

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://service-skm.ru"),
  title: {
    default: "РЎРљРњ | Р’РµРЅС‚РёР»СЏС†РёСЏ Рё С…РѕР»РѕРґРѕСЃРЅР°Р±Р¶РµРЅРёРµ",
    template: "%s",
  },
  description:
    "РњРѕРЅС‚Р°Р¶, СЂРµРјРѕРЅС‚ Рё РѕР±СЃР»СѓР¶РёРІР°РЅРёРµ РІРµРЅС‚РёР»СЏС†РёРё, С‡РёР»Р»РµСЂРѕРІ Рё С„Р°РЅРєРѕР№Р»РѕРІ РґР»СЏ РєРѕРјРјРµСЂС‡РµСЃРєРёС… Рё РїСЂРѕРјС‹С€Р»РµРЅРЅС‹С… РѕР±СЉРµРєС‚РѕРІ.",
  applicationName: "РЎРљРњ",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48", type: "image/x-icon" },
      { url: "/icon.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  keywords: siteSearchPhrases,
  openGraph: {
    type: "website",
    locale: "ru_RU",
    siteName: "РЎРљРњ",
    title: "РЎРљРњ | Р’РµРЅС‚РёР»СЏС†РёСЏ Рё С…РѕР»РѕРґРѕСЃРЅР°Р±Р¶РµРЅРёРµ",
    description:
      "РњРѕРЅС‚Р°Р¶, СЂРµРјРѕРЅС‚ Рё РѕР±СЃР»СѓР¶РёРІР°РЅРёРµ РІРµРЅС‚РёР»СЏС†РёРё, С‡РёР»Р»РµСЂРѕРІ Рё С„Р°РЅРєРѕР№Р»РѕРІ РґР»СЏ РєРѕРјРјРµСЂС‡РµСЃРєРёС… Рё РїСЂРѕРјС‹С€Р»РµРЅРЅС‹С… РѕР±СЉРµРєС‚РѕРІ.",
    url: "/",
    images: [
      {
        url: "/logo.png",
        alt: "РЎРљРњ - СЃРµСЂРІРёСЃ СЃРёСЃС‚РµРј РІРµРЅС‚РёР»СЏС†РёРё Рё С…РѕР»РѕРґРѕСЃРЅР°Р±Р¶РµРЅРёСЏ",
      },
    ],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const requestHeaders = await headers();
  const miniShell = requestHeaders.get("x-skm-shell") === "telegram";
  return (
    <html lang="ru" className="dark">
      <head>
        <link rel="preload" href="/logo.webp" as="image" type="image/webp" />
        <style nonce={(await headers()).get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: criticalCss }} />
        <script nonce={(await headers()).get("x-nonce") ?? undefined} dangerouslySetInnerHTML={{ __html: assetRecoveryScript }} />
      </head>
      <body
        className={`${manrope.variable} font-sans antialiased`}
        style={{ backgroundColor: "#0a0a0a", color: "#ffffff" }}
      >
        {miniShell ? children : <><div className="flex min-h-screen flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          <Header />
          {children}
          <SiteFooter />
        </div>
        <MobileBottomNav />
        <ServiceWorkerRegistrar />
        <JsonLd data={organizationJsonLd()} /></>}
      </body>
    </html>
  );
}
