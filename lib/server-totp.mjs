import { createHmac, timingSafeEqual } from 'node:crypto';
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function resolveAdminTotpSecret(email, env = process.env) {
  try {
    const values = JSON.parse(env.ADMIN_TOTP_SECRETS ?? '{}');
    const value = values && Object.hasOwn(values, email) ? values[email] : null;
    return typeof value === 'string' && /^[A-Z2-7]{32}$/.test(value) ? value : null;
  } catch { return null; }
}
export function authenticatorCode(secret, step) {
  if (!/^[A-Z2-7]{32}$/.test(secret) || !Number.isSafeInteger(step) || step < 0) throw new Error('Invalid TOTP input');
  let bits = 0, value = 0;
  const key = [];
  for (const character of secret) {
    value = (value << 5) | alphabet.indexOf(character); bits += 5;
    if (bits >= 8) { bits -= 8; key.push((value >>> bits) & 255); }
  }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', Buffer.from(key)).update(counter).digest();
  return ((digest.readUInt32BE(digest.at(-1) & 15) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
}
export function assessTotpCode(secret, code, now, consumed = []) {
  if (!secret) return { kind: 'unavailable' };
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return { kind: 'invalid_format' };
  const current = Math.floor(new Date(now).getTime() / 30000);
  const matches = [];
  for (let step = Math.max(0, current - 10); step <= current + 1; step++) {
    if (timingSafeEqual(Buffer.from(authenticatorCode(secret, step)), Buffer.from(code))) matches.push(step);
  }
  let retainedMatch = false;
  for (const step of new Set(consumed)) {
    if (Number.isSafeInteger(step) && step >= 0 && step >= current - 8640 && step <= current + 1) {
      retainedMatch = timingSafeEqual(Buffer.from(authenticatorCode(secret, step)), Buffer.from(code)) || retainedMatch;
    }
  }
  if (retainedMatch || matches.some(step => consumed.includes(step))) return { kind: 'recognized_replay' };
  const fresh = matches.filter(step => step >= current - 1);
  if (matches.some(step => step < current - 1)) return { kind: 'recognized_expired_code' };
  if (fresh.length > 1) return { kind: 'recognized_replay' };
  return fresh.length === 1 ? { kind: 'accepted', step: fresh[0] } : { kind: 'wrong_numeric' };
}
