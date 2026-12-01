import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { dbGet, dbRun, dbTransaction, dbTxGet, dbTxRun } from "@/lib/db";
import { authenticatorCode, resolveAdminTotpSecret } from "@/lib/server-totp.mjs";
export { authenticatorCode } from "@/lib/server-totp.mjs";
export function isAdminAuthenticatorConfigured(email: string) {
  return resolveAdminTotpSecret(email) !== null;
}
export async function verifyAdminAuthenticator(email: string, code: string) {
  const key = resolveAdminTotpSecret(email);
  if (!key || !/^\d{6}$/.test(code)) return false;
  const verify = async (get: typeof dbGet, run: typeof dbRun) => {
    const now = Date.now(), window = Math.floor(now / 300000);
    const attempt = await get<{attempts: number}>(`INSERT INTO admin_totp_state (email, attempt_window, attempts)
      VALUES (?, ?, 1) ON CONFLICT (email) DO UPDATE
      SET attempts = CASE WHEN admin_totp_state.attempt_window = excluded.attempt_window THEN admin_totp_state.attempts + 1 ELSE 1 END,
      attempt_window = excluded.attempt_window WHERE admin_totp_state.attempt_window < excluded.attempt_window
      OR (admin_totp_state.attempt_window = excluded.attempt_window AND admin_totp_state.attempts < 5) RETURNING attempts`, [email,window]);
    if (!attempt) return false;
    const current = Math.floor(now / 30000), input = Buffer.from(code, "ascii");
    const matches = [current,current-1,current+1].filter(step => timingSafeEqual(Buffer.from(authenticatorCode(key,step)),input));
    if (!matches.length) return false;
    const consumed = await run("UPDATE admin_totp_state SET last_step = ? WHERE email = ? AND last_step < ?", [matches[0],email,matches[0]]);
    return consumed.changes === 1;
  };
  if (!process.env.POSTGRES_URL) return verify(dbGet,dbRun);
  return dbTransaction(async tx => {
    await dbTxGet(tx,"SELECT pg_advisory_xact_lock(hashtextextended(?,57065082))",[email]);
    // Telegram never advances this web-only watermark or consumes this budget.
    const accepted = await verify((sql,args) => dbTxGet(tx,sql,args), (sql,args) => dbTxRun(tx,sql,args));
    if (accepted) {
      const state = await dbTxGet<{last_step: number | string}>(tx, "SELECT last_step FROM admin_totp_state WHERE email = ?", [email]);
      await dbTxRun(tx, "INSERT INTO totp_consumptions(subject,key_generation,purpose,step) VALUES(?,?,'web',?) ON CONFLICT DO NOTHING RETURNING step",
        [email,createHash("sha256").update(key).digest("hex"),Number(state!.last_step)]);
    }
    return accepted;
  });
}
