import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import ssh2 from 'ssh2';
import { keyFor } from './crypto.mjs';

export class EgressIdentityError extends Error {
  constructor() { super('EGRESS_IDENTITY_UNAVAILABLE'); this.name = 'EgressIdentityError'; this.code = this.message; }
}
const fail = () => { throw new EgressIdentityError(); };
function context(installationId, generation) {
  if (typeof installationId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(installationId)
      || typeof generation !== 'string' || !/^[1-9][0-9]{0,18}$/.test(generation)
      || BigInt(generation) > 9223372036854775807n) fail();
  return [installationId.toLowerCase(), generation];
}
function decode(value, length) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) fail();
  const b = Buffer.from(value, 'base64url');
  if (b.toString('base64url') !== value || (length != null && b.length !== length)) fail();
  return b;
}
export function validateEgressPublicKey(value) {
  if (typeof value !== 'string' || value.length > 200 || !/^ssh-ed25519 [A-Za-z0-9+/]+={0,2}(?: skm-telegram-egress)?$/.test(value)) fail();
  const encoded = value.split(' ')[1], b = Buffer.from(encoded, 'base64');
  if (b.length !== 51 || b.toString('base64') !== encoded || b.readUInt32BE(0) !== 11
      || b.subarray(4, 15).toString() !== 'ssh-ed25519' || b.readUInt32BE(15) !== 32) fail();
  return `ssh-ed25519 ${encoded}`;
}
export function publicKeyFingerprint(publicKey) {
  const canonical = validateEgressPublicKey(publicKey);
  return 'SHA256:' + createHash('sha256').update(Buffer.from(canonical.split(' ')[1], 'base64')).digest('base64').replace(/=+$/, '');
}
function aad(installationId, generation, publicKey, keyId) {
  return Buffer.from(JSON.stringify([1, ...context(installationId, generation), publicKey, keyId]));
}
function generatedPair() {
  // ssh2 1.17.0 strips significant leading-zero Ed25519 public bytes during
  // DER conversion. Reject malformed candidates; never pad or accept them.
  for (let attempt = 0; attempt < 8; attempt++) {
    let pair, bytes;
    try {
      pair = ssh2.utils.generateKeyPairSync('ed25519', { comment: 'skm-telegram-egress' });
      const publicKey = validateEgressPublicKey(pair.public);
      bytes = Buffer.from(pair.private);
      const parsed = ssh2.utils.parseKey(bytes);
      if (parsed instanceof Error || Array.isArray(parsed) || parsed.type !== 'ssh-ed25519'
          || !parsed.getPublicSSH().equals(Buffer.from(publicKey.split(' ')[1], 'base64'))) fail();
      return { bytes, publicKey };
    } catch { bytes?.fill(0); }
    finally { if (pair) pair.private = null; }
  }
  fail();
}
export function generateEgressIdentity(env, { installationId, generation }) {
  context(installationId, generation);
  let privateBytes, key;
  try {
    const pair = generatedPair();
    const public_key = pair.publicKey;
    privateBytes = pair.bytes;
    const salt = randomBytes(32), iv = randomBytes(12), key_id = randomBytes(16).toString('base64url');
    key = keyFor(env, 'telegram-egress-ssh-key', salt);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(aad(installationId, generation, public_key, key_id));
    const ciphertext = Buffer.concat([cipher.update(privateBytes), cipher.final()]);
    const envelope = { version: 1, key_id, salt: salt.toString('base64url'), iv: iv.toString('base64url'),
      ciphertext: ciphertext.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') };
    return { envelope, public_key, fingerprint: publicKeyFingerprint(public_key), generation };
  } catch { fail(); }
  finally { privateBytes?.fill(0); key?.fill(0); }
}
export function decryptEgressIdentity(env, { installationId, generation, envelope: e, public_key }) {
  let key, clear;
  try {
    const publicKey = validateEgressPublicKey(public_key);
    if (e?.version !== 1) fail();
    decode(e.key_id, 16);
    const cipherBytes = decode(e.ciphertext);
    if (cipherBytes.length < 100 || cipherBytes.length > 16384) fail();
    key = keyFor(env, 'telegram-egress-ssh-key', decode(e.salt, 32));
    const decipher = createDecipheriv('aes-256-gcm', key, decode(e.iv, 12));
    decipher.setAAD(aad(installationId, generation, publicKey, e.key_id));
    decipher.setAuthTag(decode(e.tag, 16));
    clear = Buffer.concat([decipher.update(cipherBytes), decipher.final()]);
    const parsed = ssh2.utils.parseKey(clear);
    if (parsed instanceof Error || Array.isArray(parsed) || parsed.type !== 'ssh-ed25519'
        || !parsed.getPublicSSH().equals(Buffer.from(publicKey.split(' ')[1], 'base64'))) fail();
    const result = clear; clear = null; return result;
  } catch { fail(); }
  finally { clear?.fill(0); key?.fill(0); }
}
export function registrationDto({ installationId, generation, public_key, receiptId }) {
  const [installation_id] = context(installationId, generation);
  if (typeof receiptId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(receiptId)) fail();
  return { installation_id, generation, public_key: validateEgressPublicKey(public_key), receipt_id: receiptId.toLowerCase() };
}
