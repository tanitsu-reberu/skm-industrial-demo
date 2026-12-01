export type TelegramSdk = {
  initData: string; version?: string; ready?: () => void; expand?: () => void; close?: () => void;
  isVersionAtLeast?: (version: string) => boolean;
  BackButton?: { show(): void; hide(): void; onClick(fn: () => void): void; offClick(fn: () => void): void };
};
export function getSdk(): TelegramSdk | null {
  const candidate = (window as Window & { Telegram?: { WebApp?: TelegramSdk } }).Telegram?.WebApp;
  return candidate && typeof candidate.initData === "string" ? candidate : null;
}
export function clientNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export async function waitForSdk(signal: AbortSignal): Promise<TelegramSdk> {
  const deadline = Date.now() + 7000;
  while (Date.now() < deadline) {
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    const sdk = getSdk();
    if (sdk?.initData && sdk.initData.length <= 16384 && (!sdk.isVersionAtLeast || sdk.isVersionAtLeast("6.0"))) {
      sdk.ready?.(); sdk.expand?.(); return sdk;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error("SDK_UNAVAILABLE");
}
