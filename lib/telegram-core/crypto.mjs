import { createHash, createHmac, hkdfSync, randomBytes, createCipheriv, createDecipheriv, timingSafeEqual } from 'node:crypto';
import { TelegramError, qualifiedRoot, requireValue } from './config.mjs';
export const hash = value => createHash('sha256').update(value).digest('hex');
export const opaque = () => randomBytes(32).toString('base64url');
export const canonical = values => JSON.stringify(values);
export function decodeOpaque(value, length = 32) {
  requireValue(typeof value === 'string' && /^[A-Za-z0-9_-]+$/.test(value));
  const bytes = Buffer.from(value, 'base64url');
  requireValue(bytes.length === length && bytes.toString('base64url') === value);
  return bytes;
}
export function keyFor(env, purpose, salt = 'service-skm:telegram:v1') {
  if (!qualifiedRoot(env)) throw new TelegramError('ROOT_KEY_UNQUALIFIED');
  const root = decodeOpaque(env.SKM_TELEGRAM_ROOT_KEY);
  try { return Buffer.from(hkdfSync('sha256', root, salt, `service-skm:${purpose}:v1`, 32)); }
  finally { root.fill(0); }
}
export function mac(env, purpose, values) {
  return createHmac('sha256', keyFor(env, purpose)).update(canonical(values)).digest('base64url');
}
export function same(a, b) {
  const x = Buffer.from(a ?? ''), y = Buffer.from(b ?? '');
  return x.length === y.length && timingSafeEqual(x, y);
}
export function encryptToken(env, token, installation, generation) {
  requireValue(typeof token === 'string' && /^\d{5,20}:[A-Za-z0-9_-]{20,180}$/.test(token));
  const salt = randomBytes(32), iv = randomBytes(12), key_id = opaque().slice(0, 16);
  const aad = canonical([1, installation, key_id, String(generation)]);
  const key = keyFor(env, 'telegram-bot-token', salt);
  try {
    const cipher = createCipheriv('aes-256-gcm', key, iv); cipher.setAAD(Buffer.from(aad));
    const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
    return { version: 1, key_id, salt: salt.toString('base64url'), iv: iv.toString('base64url'), ciphertext: ciphertext.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') };
  } finally { key.fill(0); }
}
export function decryptToken(env, config) {
  const e = config.envelope;
  try {
    requireValue(e?.version === 1);
    const key = keyFor(env, 'telegram-bot-token', decodeOpaque(e.salt));
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, decodeOpaque(e.iv, 12));
      decipher.setAAD(Buffer.from(canonical([1, config.installation_id, e.key_id, String(config.token_generation)])));
      decipher.setAuthTag(decodeOpaque(e.tag, 16));
      return Buffer.concat([decipher.update(Buffer.from(e.ciphertext, 'base64url')), decipher.final()]).toString('utf8');
    } finally { key.fill(0); }
  } catch { throw new TelegramError('UNAVAILABLE'); }
}
export function bootstrapPayload(env, nonce, installation, generation) {
  const signature = Buffer.from(mac(env, 'telegram-bootstrap', [nonce.toString('base64url'), installation, String(generation)]), 'base64url').subarray(0,16);
  return 'b_' + Buffer.concat([nonce, signature]).toString('base64url');
}
export function parseBootstrap(env, payload, installation, generation) {
  requireValue(typeof payload === 'string' && /^b_[A-Za-z0-9_-]{43}$/.test(payload));
  const decoded = decodeOpaque(payload.slice(2));
  requireValue(same(payload, bootstrapPayload(env, decoded.subarray(0,16), installation, generation)));
  return decoded.subarray(0,16);
}
