import { headers } from "next/headers";
import Script from "next/script";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Заявки | СКМ Telegram", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";
export default async function TelegramLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Reviewed SDK is integrity-pinned. Update the digest together with the release check.
  return <><Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" nonce={nonce} integrity="sha384-Vfd/BDDodKSHihoWEYUp7viIzknmkv8bWNw7o3LJsq4ziOpCagWvXEZLJH5cAgh0" crossOrigin="anonymous" />{children}</>;
}
