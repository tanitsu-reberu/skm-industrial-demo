export type SessionPhase = "booting" | "active" | "checking" | "unsupported" | "anonymous" | "expired" | "locked" | "unavailable" | "logging_out" | "logout_unconfirmed";
export class RequestEpoch {
  private value = 0;
  capture() { return this.value; }
  advance() { this.value += 1; return this.value; }
  current(value: number) { return value === this.value; }
}
export function operationKey() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Older Telegram WebViews expose getRandomValues but not randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function validBody(body: string) {
  const count = Array.from(body).length;
  return body.trim().length > 0 && count <= 12000 && new TextEncoder().encode(body).length <= 48 * 1024;
}
export function canAcknowledge(visible: boolean, active: boolean, expires: string, now: number) {
  return visible && active && Number.isFinite(Date.parse(expires)) && Date.parse(expires) > now;
}
export function safeBotUrl(username?: string | null) {
  return username && /^[A-Za-z0-9_]{5,32}$/.test(username) ? `https://t.me/${username}` : null;
}
export function mergeHistory<T extends { id: string }>(older: T[], current: T[]) {
  const ids = new Set<string>();
  return [...older, ...current].filter(item => { if (ids.has(item.id)) return false; ids.add(item.id); return true; });
}
