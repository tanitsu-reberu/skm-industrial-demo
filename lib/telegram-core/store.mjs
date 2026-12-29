import { createPostgresPool } from '../postgres-pool.mjs';
import { TelegramError } from './config.mjs';
export function createTelegramStore({ env = process.env, pool, now = () => Date.now() } = {}) {
  if (!pool && !env.POSTGRES_URL) throw new TelegramError('FEATURE_DISABLED');
  const owned = !pool;
  // A connected TCP/SSH bridge may stop returning bytes without closing its
  // socket. Server-side statement_timeout cannot bound that network wait.
  // Pool.query releases the failed client with an error so the next attempt
  // reconnects instead of keeping a silently stuck Telegram worker alive.
  pool ??= createPostgresPool({connectionString: env.POSTGRES_URL, max: 5,
    connectionTimeoutMillis: 5000, query_timeout: 15000, idleTimeoutMillis: 30000}, 'telegram');
  let timeAnchor,clockFrozen=false;
  const observeDbTime = dbTime => {
    const mono=Number(process.hrtime.bigint()/1000000n);
    const anomaly=timeAnchor && Math.abs((dbTime-timeAnchor.db)-(mono-timeAnchor.mono))>60000;
    timeAnchor={db:dbTime,mono};clockFrozen=clockFrozen||!!anomaly;return clockFrozen;
  };
  const store = {
    env, pool, now,
    query: (sql, args) => pool.query(sql, args),
    async transaction(fn) {
      const client = await pool.connect();
      let freezeAt, discard = false;
      try {
        await client.query('BEGIN');
        await client.query("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='15s'");
        const tx = { observeDbTime, recordClockFreeze:now=>{clockFrozen=true;freezeAt=now;}, query: (sql, args) => client.query(sql,args) };
        const result = await fn(tx); await client.query('COMMIT'); return result;
      } catch (error) {
        // A timeout may leave a late query response ahead of ROLLBACK in pg's
        // protocol queue. Never lend an aborted transaction to another caller.
        discard = true;
        await client.query('ROLLBACK').catch(() => {});
        if(freezeAt){
          // Security containment must outlive the rejected business transaction.
          try{
            await client.query('BEGIN');await client.query("SET LOCAL lock_timeout='5s';SET LOCAL statement_timeout='15s'");
            await client.query('UPDATE telegram_auth_state SET time_frozen=true,last_effective_now=greatest(last_effective_now,$1::timestamptz) WHERE singleton',[freezeAt]);
            await client.query('COMMIT');
          }catch{await client.query('ROLLBACK').catch(()=>{});}
        }
        throw error;
      }
      finally { client.release(discard); }
    },
    async ready() {
      const result = await pool.query("SELECT 1 FROM schema_migrations WHERE version='004-telegram-console.sql'");
      if (!result.rowCount) throw new TelegramError('UNAVAILABLE');
    },
    async close() { if (owned) await pool.end(); },
  };
  return store;
}
