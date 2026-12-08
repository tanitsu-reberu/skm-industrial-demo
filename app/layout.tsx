import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
export const dynamic = "force-dynamic";
import { Manrope } from "next/font/google";
import { Header } from "@/components/header";
import { SiteAnalytics } from "@/components/site-analytics";
import { JsonLd } from "@/components/json-ld";
import { MobileBottomNav } from "@/components/mobile-bottom-nav";
import { ServiceWorkerRegistrar } from "@/components/service-worker-registrar";
import { SiteFooter } from "@/components/site-footer";
import { Snowfall } from "@/components/snowfall";
import { getSiteSettings } from "@/lib/site-settings";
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
    default: "СКМ | Вентиляция и холодоснабжение",
    template: "%s",
  },
  description:
    "Монтаж, ремонт и обслуживание вентиляции, чиллеров и фанкойлов для коммерческих и промышленных объектов.",
  applicationName: "СКМ",
  verification: {
    yandex: "16f707bea1533ee3",
    google: "c7v8ayrrAtiHezHYsdvkkxnWo5Sn8pMWwjfSypj9R0M",
  },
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
    siteName: "СКМ",
    title: "СКМ | Вентиляция и холодоснабжение",
    description:
      "Монтаж, ремонт и обслуживание вентиляции, чиллеров и фанкойлов для коммерческих и промышленных объектов.",
    url: "/",
    images: [
      {
        url: "/logo.png",
        alt: "СКМ - сервис систем вентиляции и холодоснабжения",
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
  const settings = await getSiteSettings();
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
        {miniShell ? children : <>
          {settings.snowEnabled ? <Snowfall intensity={settings.snowIntensity} /> : null}
          <div className="relative z-10 flex min-h-screen flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
            <Header winterEnabled={settings.snowEnabled} />
            {children}
            <SiteFooter winterEnabled={settings.snowEnabled} />
          </div>
          <MobileBottomNav />
          <ServiceWorkerRegistrar />
          <SiteAnalytics nonce={requestHeaders.get("x-nonce") ?? ""} />
          <JsonLd data={organizationJsonLd()} />
        </>}
      </body>
    </html>
  );
}
