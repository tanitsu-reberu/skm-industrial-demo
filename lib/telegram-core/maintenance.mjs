import { revokeAuthorization } from './auth.mjs';
import { requireValue,iso } from './config.mjs';
export const telegramRetentionRules=[
 ['telegram_capabilities','token_hash',"expires_at<clock_timestamp()-interval '1 day' AND (purpose<>'provision_egress_receipt' OR NOT EXISTS(SELECT 1 FROM telegram_config c WHERE to_jsonb(c)->>'egress_pending_generation'=telegram_capabilities.context->>'generation'))"],
 ['telegram_launches','id',"greatest(expires_at,proof_expires_at)<clock_timestamp()-interval '1 day'"],
 ['telegram_mini_sessions','bearer_hash',"expires_at<clock_timestamp()-interval '1 day'"],
 ['telegram_updates','update_id',"created_at<clock_timestamp()-interval '7 days'"],
 ['telegram_provision_grants','grant_hash',"expires_at<clock_timestamp()-interval '1 day'"],
 ['telegram_bootstrap','id',"expires_at<clock_timestamp()-interval '1 day'"],
 ['telegram_auth_challenges','id',"expires_at<clock_timestamp()-interval '1 day'"],
 ['telegram_outbox','id',"state IN('done','dead') AND created_at<clock_timestamp()-interval '30 days'"],
 ['totp_consumptions','subject',"created_at<clock_timestamp()-interval '4 days'"],
 ['telegram_remote_messages','message_id',"cleanup_terminal AND created_at<clock_timestamp()-interval '90 days'"],
];
export async function runTelegramMaintenance(store,{limit=1000}={}) {
 requireValue(Number.isInteger(limit)&&limit>0&&limit<=1000);
 return store.transaction(async tx=>{
  const counts={};
  for(const [table,,predicate] of telegramRetentionRules){
   const result=await tx.query(`DELETE FROM ${table} WHERE ctid IN(SELECT ctid FROM ${table} WHERE ${predicate} LIMIT $1)`,[limit]);counts[table]=result.rowCount;
  }
  await tx.query("UPDATE telegram_remote_messages SET cleanup_pending=true WHERE personal AND session_id IS DISTINCT FROM (SELECT session_id FROM telegram_auth_state WHERE singleton AND expires_at>clock_timestamp())");
  return counts;
 });
}
export async function exportSecurityCheckpoint(store) {
 const row=(await store.query('SELECT auth_generation,locked_until,last_effective_now FROM telegram_auth_state WHERE singleton')).rows[0];
 const config=(await store.query('SELECT installation_id FROM telegram_config WHERE singleton')).rows[0];
 return {version:1,installation_id:config.installation_id,auth_generation:String(row.auth_generation),locked_until:iso(row.locked_until),last_effective_now:iso(row.last_effective_now)};
}
export async function applyRestoreContainment(store,checkpoint=null) {
 return store.transaction(async tx=>{
  const config=(await tx.query('SELECT * FROM telegram_config WHERE singleton FOR UPDATE')).rows[0];
  const timestamp=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
  const trusted=checkpoint?.version===1&&checkpoint.installation_id===config.installation_id&&/^(0|[1-9]\d{0,18})$/.test(checkpoint.auth_generation)
    &&BigInt(checkpoint.auth_generation)<=9223372036854775807n&&timestamp(checkpoint.last_effective_now)&&(checkpoint.locked_until===null||timestamp(checkpoint.locked_until));
  await revokeAuthorization(tx);
  await tx.query('UPDATE telegram_config SET enabled=false,setup_until=NULL,config_generation=config_generation+1 WHERE singleton');
  await tx.query('UPDATE telegram_auth_state SET auth_generation=greatest(auth_generation,$1)+1,locked_until=greatest(locked_until,CASE WHEN $4::boolean THEN $2::timestamptz ELSE greatest(clock_timestamp(),last_effective_now)+interval \'72 hours\' END),last_effective_now=greatest(last_effective_now,COALESCE($3::timestamptz,clock_timestamp())) WHERE singleton',
   [trusted?checkpoint.auth_generation:'0',trusted?checkpoint.locked_until:null,trusted?checkpoint.last_effective_now:null,!!trusted]);
  if(!trusted)await tx.query('DELETE FROM telegram_owner');
  await tx.query("UPDATE contact_reply_jobs SET state='uncertain',error_code='ACK_UNCERTAIN' WHERE state IN('dispatching','claimed')");
  return {disabled:true,checkpoint_applied:!!trusted,quarantined:!trusted};
 });
}
