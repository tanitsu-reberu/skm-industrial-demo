import { randomUUID } from 'node:crypto';
import { resolveAdminTotpSecret, assessTotpCode } from '../server-totp.mjs';
import { hash, mac } from './crypto.mjs';
import { TelegramError, enabled, iso } from './config.mjs';
export async function authRows(tx) {
  const config = (await tx.query('SELECT * FROM telegram_config WHERE singleton FOR SHARE')).rows[0];
  const owner = (await tx.query('SELECT * FROM telegram_owner WHERE singleton FOR SHARE')).rows[0];
  const state = (await tx.query('SELECT *,clock_timestamp() AS db_now FROM telegram_auth_state WHERE singleton FOR UPDATE')).rows[0];
  if (!config || !state) throw new TelegramError();
  const dbNow = new Date(state.db_now).getTime(), previous = new Date(state.last_effective_now).getTime();
  const now = new Date(Math.max(dbNow, previous));
  if (previous - dbNow > 60000 || tx.observeDbTime?.(dbNow)) {state.time_frozen = true;tx.recordClockFreeze?.(now);}
  await tx.query('UPDATE telegram_auth_state SET last_effective_now=$1,time_frozen=$2 WHERE singleton',[now,state.time_frozen]);
  return {config,owner,state,now};
}
export function assertAuthorization(store, rows, context) {
  const {config,owner,state,now} = rows;
  if (!owner || !context || String(owner.user_id)!==String(context.owner_id)) throw new TelegramError('AUTH_REQUIRED',401);
  if (state.locked_until && new Date(state.locked_until)>now) throw new TelegramError('LOCKED',403,{locked_until:iso(state.locked_until)});
  if (!enabled(store.env) || !config.enabled || !config.verified) throw new TelegramError('FEATURE_DISABLED');
  if (state.time_frozen) throw new TelegramError('UNAVAILABLE');
  if (!state.session_id || state.session_id!==context.session_id || String(state.auth_generation)!==String(context.auth_generation)
      || String(config.token_generation)!==String(context.token_generation) || String(owner.binding_generation)!==String(context.binding_generation)
      || !state.expires_at || new Date(state.expires_at)<=now) throw new TelegramError('AUTH_EXPIRED',401,{auth_expires_at:iso(state.expires_at)});
  return {...context,installation_id:config.installation_id,bot_id:config.bot_id==null?null:String(config.bot_id),auth_expires_at:iso(state.expires_at),now};
}
export async function requireTelegramAuthorization(store, context, tx) {
  const run = async db => assertAuthorization(store, await authRows(db), context);
  return tx ? run(tx) : store.transaction(run);
}
export async function revokeAuthorization(tx) {
  await tx.query('UPDATE telegram_auth_state SET session_id=NULL,authorized_at=NULL,expires_at=NULL,auth_generation=auth_generation+1 WHERE singleton');
  await tx.query('UPDATE telegram_mini_sessions SET revoked_at=clock_timestamp() WHERE revoked_at IS NULL');
  await tx.query('UPDATE telegram_auth_challenges SET consumed_at=clock_timestamp() WHERE consumed_at IS NULL');
  await tx.query('UPDATE telegram_remote_messages SET cleanup_pending=true WHERE personal');
  await tx.query("UPDATE contact_reply_jobs SET state='cancelled',error_code='AUTH_REVOKED' WHERE state IN ('draft','queued','retry_wait','claimed')");
}
export async function logoutTelegram(store, context) {
  return store.transaction(async tx => {
    const {owner,state} = await authRows(tx);
    if (!owner || String(owner.user_id)!==String(context?.owner_id)) throw new TelegramError('AUTH_REQUIRED',401);
    if(context.session_id){
      const receipt=(await tx.query("SELECT 1 FROM telegram_capabilities WHERE token_hash=$1 AND purpose='logout_receipt' AND expires_at>clock_timestamp()",[hash(JSON.stringify([context.session_id,context.auth_generation,context.owner_id]))])).rowCount;
      if(receipt)return {revoked:true};
    }
    if (context.session_id && (state.session_id!==context.session_id || String(state.auth_generation)!==String(context.auth_generation))) throw new TelegramError('AUTH_REQUIRED',401);
    await revokeAuthorization(tx);
    if(context.session_id)await tx.query("INSERT INTO telegram_capabilities(token_hash,purpose,context,expires_at) VALUES($1,'logout_receipt',$2,clock_timestamp()+interval '1 day') ON CONFLICT DO NOTHING",[hash(JSON.stringify([context.session_id,context.auth_generation,context.owner_id])),{session_id:context.session_id,auth_generation:context.auth_generation,owner_id:context.owner_id}]);
    return {revoked:true};
  });
}
export async function createBotAuthChallenge(store, identity) {
  return store.transaction(async tx => {
    const {config,owner,state,now} = await authRows(tx);
    if (!owner || String(owner.user_id)!==String(identity.user_id) || String(owner.chat_id)!==String(identity.chat_id)) return {kind:'not_owner'};
    if (!enabled(store.env) || !config.enabled || !config.verified || state.time_frozen) return {kind:'unavailable'};
    if (state.locked_until && new Date(state.locked_until)>now) return {kind:'locked',locked_until:iso(state.locked_until)};
    await tx.query('UPDATE telegram_auth_challenges SET consumed_at=$1 WHERE consumed_at IS NULL',[now]);
    const id=randomUUID();
    await tx.query(`INSERT INTO telegram_auth_challenges(id,owner_id,chat_id,auth_generation,token_generation,expires_at)
      VALUES($1,$2,$3,$4,$5,$6)`,[id,owner.user_id,owner.chat_id,state.auth_generation,config.token_generation,new Date(+now+90000)]);
    return {kind:'challenge',id,expires_at:iso(+now+90000)};
  });
}
export async function assessBotAuthChallenge(store, input) {
  return store.transaction(async tx => {
    // Same subject lock precedes both web watermark and Telegram decision.
    const ownerSnapshot=(await tx.query('SELECT email FROM telegram_owner WHERE singleton')).rows[0];
    if (!ownerSnapshot) return {kind:'not_owner'};
    await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,57065082))',[ownerSnapshot.email]);
    const {config,owner,state,now}=await authRows(tx);
    if (!owner || String(owner.user_id)!==String(input.user_id) || String(owner.chat_id)!==String(input.chat_id)) return {kind:'not_owner'};
    if (!enabled(store.env) || !config.enabled || !config.verified || state.time_frozen) return {kind:'unavailable'};
    if (state.locked_until && new Date(state.locked_until)>now) return {kind:'locked',locked_until:iso(state.locked_until)};
    if (input.edited || input.forwarded || input.chat_type!=='private' || !Number.isSafeInteger(input.date)) return {kind:'expired_context'};
    const age=+now-input.date*1000;
    if (age>30000 || age < -10000) return {kind:'expired_context'};
    const challenge=(await tx.query(`SELECT * FROM telegram_auth_challenges WHERE owner_id=$1 AND consumed_at IS NULL FOR UPDATE`,[owner.user_id])).rows[0];
    if (!challenge || !challenge.prompt_id || String(challenge.prompt_id)!==String(input.reply_to_message_id) || new Date(challenge.expires_at)<=now
      || String(challenge.auth_generation)!==String(state.auth_generation) || String(challenge.token_generation)!==String(config.token_generation)) return {kind:'expired_context'};
    const secret=resolveAdminTotpSecret(owner.email,store.env);
    const keyGeneration=secret ? hash(secret) : '';
    const fingerprint=mac(store.env,'telegram-totp-fingerprint',[owner.email,input.code]);
    const previous=await tx.query('SELECT step,fingerprint FROM totp_consumptions WHERE subject=$1 AND key_generation=$2 AND created_at>$3',[owner.email,keyGeneration,new Date(+now-72*3600000)]);
    if (previous.rows.some(row=>row.fingerprint===fingerprint)) return {kind:'recognized_replay'};
    const assessment=assessTotpCode(secret,input.code,now,previous.rows.map(row=>Number(row.step)));
    if (assessment.kind==='accepted') {
      const web=(await tx.query('SELECT last_step FROM admin_totp_state WHERE email=$1',[owner.email])).rows[0];
      if (web && Number(web.last_step)>=assessment.step) return {kind:'recognized_replay'};
      await tx.query('INSERT INTO totp_consumptions(subject,key_generation,purpose,step,fingerprint) VALUES($1,$2,\'telegram\',$3,$4) ON CONFLICT DO NOTHING',[owner.email,keyGeneration,assessment.step,fingerprint]);
      const session=randomUUID(), expiry=new Date(+now+24*3600000);
      await revokeAuthorization(tx);
      await tx.query('UPDATE telegram_auth_state SET session_id=$1,authorized_at=$2,expires_at=$3 WHERE singleton',[session,now,expiry]);
      return {kind:'accepted',auth_expires_at:iso(expiry)};
    }
    if (assessment.kind==='wrong_numeric') {
      await revokeAuthorization(tx);
      const until=new Date(+now+72*3600000);
      await tx.query('UPDATE telegram_auth_state SET locked_at=$1,locked_until=$2 WHERE singleton',[now,until]);
      return {kind:'locked',locked_until:iso(until)};
    }
    return assessment;
  });
}
