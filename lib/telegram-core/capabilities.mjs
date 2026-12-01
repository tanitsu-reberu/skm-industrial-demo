import { hash, opaque } from './crypto.mjs';
import { TelegramError, requireValue } from './config.mjs';
export async function issueCapability(tx, purpose, context, expiresAt) {
  const token = opaque();
  await tx.query('INSERT INTO telegram_capabilities(token_hash,purpose,context,expires_at) VALUES($1,$2,$3,$4)',[hash(token),purpose,context,expiresAt]);
  return token;
}
export async function readCapability(tx, token, purpose, context = {}, consume = false) {
  requireValue(typeof token === 'string' && token.length <= 128);
  const row = (await tx.query('SELECT * FROM telegram_capabilities WHERE token_hash=$1 AND purpose=$2 AND expires_at>clock_timestamp() AND used_at IS NULL FOR UPDATE',[hash(token),purpose])).rows[0];
  if (!row || Object.entries(context).some(([key,value]) => row.context[key] !== value)) throw new TelegramError('FORBIDDEN',403);
  if (consume) await tx.query('UPDATE telegram_capabilities SET used_at=clock_timestamp() WHERE token_hash=$1',[hash(token)]);
  return row.context;
}
export async function rateLimit(tx, subject, purpose, limit = 60) {
  const result = await tx.query(`INSERT INTO telegram_rate_limits(subject,purpose,window_at,attempts) VALUES($1,$2,date_trunc('minute',clock_timestamp()),1)
    ON CONFLICT(subject,purpose) DO UPDATE SET attempts=CASE WHEN telegram_rate_limits.window_at=excluded.window_at THEN telegram_rate_limits.attempts+1 ELSE 1 END,
    window_at=excluded.window_at WHERE telegram_rate_limits.window_at<>excluded.window_at OR telegram_rate_limits.attempts<$3 RETURNING attempts`,[String(subject),purpose,limit]);
  if (!result.rowCount) throw new TelegramError('RATE_LIMITED',429,{retry_after_seconds:60});
}
