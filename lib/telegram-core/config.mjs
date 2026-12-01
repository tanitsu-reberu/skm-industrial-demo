export const ORIGIN = 'https://service-skm.ru';
export const MAILBOX = 'i@ooo-skmoscow.ru';
export class TelegramError extends Error {
  constructor(code = 'UNAVAILABLE', status = 503, details = {}) {
    super(code); this.name = 'TelegramError'; this.code = code; this.status = status; this.details = details;
  }
}
export function requireValue(condition, code = 'VALIDATION_ERROR', status = 422) {
  if (!condition) throw new TelegramError(code, status);
}
export const iso = value => value == null ? null : new Date(value).toISOString();
export const enabled = env => env.SKM_TELEGRAM_ENABLED === 'true';
export function qualifiedRoot(env) {
  const root = env.SKM_TELEGRAM_ROOT_KEY;
  if (env.SKM_TELEGRAM_ROOT_QUALIFIED !== 'true' || typeof root !== 'string'
      || !/^[A-Za-z0-9_-]{43}$/.test(root)) return false;
  const bytes = Buffer.from(root, 'base64url');
  try { return bytes.length === 32 && bytes.toString('base64url') === root; }
  finally { bytes.fill(0); }
}
export async function readTelegramConfig(store, tx = store) {
  return (await tx.query('SELECT * FROM telegram_config WHERE singleton = true')).rows[0];
}
export async function readTelegramReadiness(store) {
  const config = await readTelegramConfig(store);
  const worker = (await store.query('SELECT lease_until FROM telegram_worker_state WHERE singleton = true')).rows[0];
  const blockers = [];
  const clock=(await store.query('SELECT time_frozen FROM telegram_auth_state WHERE singleton')).rows[0];
  if(clock?.time_frozen)blockers.push('CLOCK_FROZEN');
  if (!qualifiedRoot(store.env)) blockers.push('ROOT_KEY_UNQUALIFIED');
  if (!enabled(store.env)) blockers.push('ENVIRONMENT_DISABLED');
  if (!config?.verified) blockers.push('BOT_UNVERIFIED');
  if (!(await store.query('SELECT 1 FROM telegram_owner WHERE singleton = true')).rowCount) blockers.push('OWNER_UNBOUND');
  const workerAvailable = !!worker?.lease_until && new Date(worker.lease_until) > new Date();
  const mailReady = store.env.SKM_TELEGRAM_MAIL_READY === 'true';
  if (!mailReady) blockers.push('MAIL_NOT_READY');
  if (!workerAvailable) blockers.push('WORKER_UNAVAILABLE');
  return { ready: blockers.length === 0, root_key_qualified: qualifiedRoot(store.env), environment_enabled: enabled(store.env), worker_available: workerAvailable, mail_ready: mailReady, blocking_codes: blockers };
}
