import { headers } from "next/headers";
import Script from "next/script";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Заявки | СКМ Telegram", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";
export default async function TelegramLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  // Remote SDK is monitored by npm run sdk:check-telegram; see deploy/telegram/SDK-PINNING.md.
  return <><Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" nonce={nonce} />{children}</>;
}
