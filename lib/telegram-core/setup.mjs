import { randomUUID, randomBytes } from 'node:crypto';
import { hash, opaque, encryptToken, bootstrapPayload, parseBootstrap } from './crypto.mjs';
import { TelegramError, requireValue, iso, enabled, readTelegramConfig, readTelegramReadiness, qualifiedRoot } from './config.mjs';
import { issueCapability, readCapability, rateLimit } from './capabilities.mjs';
import { revokeAuthorization } from './auth.mjs';
export async function validateAdminContext(tx, context) {
  requireValue(context && /^\d+$/.test(String(context.admin_id)),'FORBIDDEN',403);
  const rows=await tx.query(`SELECT p.expires_at AS primary_expires,a.expires_at AS panel_expires FROM admin_sessions p
    JOIN admin_sessions a ON a.parent_hash=p.token_hash AND a.user_id=p.user_id JOIN users u ON u.id=p.user_id
    WHERE p.token_hash=$1 AND a.token_hash=$2 AND p.user_id=$3 AND u.role='admin'
    AND p.purpose='authenticator-session' AND a.purpose='admin-panel-totp'
    AND p.revoked_at IS NULL AND a.revoked_at IS NULL AND p.expires_at>clock_timestamp() AND a.expires_at>clock_timestamp()`,[context.primary_hash,context.panel_hash,context.admin_id]);
  if (!rows.rowCount) throw new TelegramError('FORBIDDEN',403);
  return rows.rows[0];
}
export async function getPublicBotIdentity(store) {
  const c=await readTelegramConfig(store);
  return c?.verified && /^[A-Za-z0-9_]{5,32}$/.test(c.bot_username??'') ? {username:c.bot_username,url:`https://t.me/${c.bot_username}`} : null;
}
export async function createAdminCsrfToken(store, context) {
  return store.transaction(async tx=>{
    const sessions=await validateAdminContext(tx,context);
    const expiry=new Date(Math.min(store.now()+300000,+new Date(sessions.primary_expires),+new Date(sessions.panel_expires)));
    const token=await issueCapability(tx,'admin_csrf',context,expiry);
    return {csrf_token:token,csrf_expires_at:iso(expiry)};
  });
}
export async function verifyAdminCsrfToken(store,context,token) {
  await store.transaction(async tx=>{await validateAdminContext(tx,context);await readCapability(tx,token,'admin_csrf',context);});
}
export async function getAdminTelegramStatus(store,context) {
  await store.transaction(tx=>validateAdminContext(tx,context));
  const [config,ownerResult,stateResult,enrollmentResult,readiness,csrf]=await Promise.all([
    readTelegramConfig(store),store.query('SELECT * FROM telegram_owner WHERE singleton'),store.query('SELECT * FROM telegram_auth_state WHERE singleton'),
    store.query('SELECT * FROM telegram_bootstrap WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp() ORDER BY expires_at DESC LIMIT 1'),
    readTelegramReadiness(store),createAdminCsrfToken(store,context)]);
  const owner=ownerResult.rows[0], state=stateResult.rows[0], e=enrollmentResult.rows[0];
  const enrollment=e ? {enrollment_id:e.id,expires_at:iso(e.expires_at),candidate:e.candidate_user_id ? {user_id:String(e.candidate_user_id),chat_id:String(e.candidate_chat_id),display_name:e.candidate_name,username:e.candidate_username,bot_confirmed:e.bot_confirmed} : null} : null;
  return {lifecycle:!config.envelope?'unconfigured':config.enabled?'active':enrollment?'enrollment_only':owner?'bound_disabled':config.verified?'verified_idle':'disabled',
    config_generation:String(config.config_generation),configured:!!config.envelope,verified:config.verified,enabled:config.enabled,
    bot:await getPublicBotIdentity(store),owner_bound:!!owner,owner:owner?{user_id:String(owner.user_id),chat_id:String(owner.chat_id)}:null,
    enrollment,auth_expires_at:iso(state.expires_at),locked_until:iso(state.locked_until),readiness,...csrf,
    cleanup:(await store.query('SELECT count(*) FILTER(WHERE cleanup_pending AND NOT cleanup_terminal)::integer AS pending,count(*) FILTER(WHERE cleanup_terminal)::integer AS failed FROM telegram_remote_messages')).rows[0],
    egress:config.egress_mode?{mode:config.egress_mode,ready:config.egress_ready,generation:String(config.egress_generation),pending_generation:config.egress_pending_generation==null?null:String(config.egress_pending_generation),
      pending_public:config.egress_pending_generation?(await store.query("SELECT context FROM telegram_capabilities WHERE purpose='provision_egress_receipt' AND context->>'installation_id'=$1 AND context->>'generation'=$2 ORDER BY created_at DESC LIMIT 1",[config.installation_id,String(config.egress_pending_generation)])).rows[0]?.context??null:null}:undefined};
}
async function expectedConfig(tx,expected) {
  requireValue(typeof expected==='string' && /^\d+$/.test(expected));
  const config=(await tx.query('SELECT * FROM telegram_config WHERE singleton FOR UPDATE')).rows[0];
  if (String(config.config_generation)!==expected) throw new TelegramError('STALE_GENERATION',409);
  return config;
}
export async function createProvisionGrant(store,context,input) {
  if (!qualifiedRoot(store.env)) throw new TelegramError('ROOT_KEY_UNQUALIFIED');
  return store.transaction(async tx=>{
    const sessions=await validateAdminContext(tx,context); const config=await expectedConfig(tx,input.expected_generation);
    await rateLimit(tx,context.admin_id,'provision_grant',5);
    const grant=opaque(),expiry=new Date(Math.min(store.now()+300000,+new Date(sessions.primary_expires),+new Date(sessions.panel_expires)));
    await tx.query(`INSERT INTO telegram_provision_grants(grant_hash,admin_id,primary_hash,panel_hash,purpose,token_generation,expires_at)
      VALUES($1,$2,$3,$4,'provision_bot_token',$5,$6)`,[hash(grant),context.admin_id,context.primary_hash,context.panel_hash,BigInt(config.token_generation)+1n,expiry]);
    return {grant,expires_at:iso(expiry),request_id:randomUUID()};
  });
}
async function grantRow(tx,grant) {
  requireValue(typeof grant==='string' && grant.length===43,'FORBIDDEN',403);
  const row=(await tx.query('SELECT * FROM telegram_provision_grants WHERE grant_hash=$1 AND expires_at>clock_timestamp() AND revoked_at IS NULL FOR UPDATE',[hash(grant)])).rows[0];
  requireValue(row,'FORBIDDEN',403); await validateAdminContext(tx,row); return row;
}
export async function provisionBotToken(store,grant,input) {
  requireValue(typeof input.request_id==='string' && /^[a-f0-9-]{36}$/i.test(input.request_id));
  return store.transaction(async tx=>{
    const row=await grantRow(tx,grant);
    if (row.used_at) {requireValue(row.request_id===input.request_id,'CONFLICT',409);return {state:'already_completed',request_id:row.request_id,...await egressReceipt(tx,row)};}
    const config=(await tx.query('SELECT * FROM telegram_config WHERE singleton FOR UPDATE')).rows[0];
    requireValue(BigInt(config.token_generation)+1n===BigInt(row.token_generation),'STALE_GENERATION',409);
    const envelope=encryptToken(store.env,input.token,config.installation_id,row.token_generation);
    await tx.query(`UPDATE telegram_config SET envelope=$1,token_generation=$2,config_generation=config_generation+1,verified=false,enabled=false,
      bot_id=NULL,bot_username=NULL,setup_until=NULL,updated_at=clock_timestamp() WHERE singleton`,[envelope,row.token_generation]);
    if(store.env.SKM_TELEGRAM_EGRESS_MODE==='ssh-nl'){
      requireValue(config.egress_mode!==undefined,'UNAVAILABLE',503);
      const {generateEgressIdentity,registrationDto}=await import('./ssh-identity.mjs');
      const previous=(await tx.query('SELECT max(generation) AS generation FROM telegram_egress_identities WHERE installation_id=$1',[config.installation_id])).rows[0].generation;
      const generation=String(BigInt(previous??0)+1n);
      const identity=generateEgressIdentity(store.env,{installationId:config.installation_id,generation});
      await tx.query("UPDATE telegram_egress_identities SET state='retired' WHERE installation_id=$1 AND state='pending'",[config.installation_id]);
      await tx.query("INSERT INTO telegram_egress_identities(installation_id,generation,envelope,public_key,fingerprint,state) VALUES($1,$2,$3,$4,$5,'pending')",[config.installation_id,generation,identity.envelope,identity.public_key,identity.fingerprint]);
      await tx.query("UPDATE telegram_config SET egress_mode='ssh-nl',egress_pending_generation=$1,egress_ready=false WHERE singleton",[generation]);
      const publicReceipt=registrationDto({installationId:config.installation_id,generation,public_key:identity.public_key,receiptId:input.request_id});
      await tx.query("INSERT INTO telegram_capabilities(token_hash,purpose,context,expires_at) VALUES($1,'provision_egress_receipt',$2,$3)",[hash(JSON.stringify(['egress-receipt',row.grant_hash,input.request_id])),publicReceipt,row.expires_at]);
    }
    await revokeAuthorization(tx);
    await tx.query('DELETE FROM telegram_owner');
    await tx.query('UPDATE telegram_worker_state SET last_update_id=NULL WHERE singleton');
    await tx.query('UPDATE telegram_bootstrap SET revoked_at=clock_timestamp() WHERE used_at IS NULL');
    await tx.query('UPDATE telegram_provision_grants SET used_at=clock_timestamp(),request_id=$1 WHERE grant_hash=$2',[input.request_id,hash(grant)]);
    return {state:'stored',request_id:input.request_id,...await egressReceipt(tx,{...row,request_id:input.request_id})};
  });
}
async function egressReceipt(tx,row){
  const e=(await tx.query("SELECT context FROM telegram_capabilities WHERE token_hash=$1 AND purpose='provision_egress_receipt' AND expires_at>clock_timestamp()",[hash(JSON.stringify(['egress-receipt',row.grant_hash,row.request_id]))])).rows[0];
  if(!e)return {};
  const config=(await tx.query('SELECT * FROM telegram_config WHERE singleton')).rows[0];
  const selected=String(config.egress_generation)===e.context.generation&&config.egress_ready;
  const retired=selected?(await tx.query("SELECT generation FROM telegram_egress_identities WHERE installation_id=$1 AND generation<$2 AND state='retired' ORDER BY generation",[config.installation_id,e.context.generation])).rows.map(r=>String(r.generation)):[];
  return {egress:{...e.context,state:selected?'ready':'pending',active_generation:String(config.egress_generation),superseded_generations:retired}};
}
export async function verifyPendingEgress(store,{context,signal,transportFactory}={}){
  const pending=await store.transaction(async tx=>{
    const config=(await tx.query('SELECT * FROM telegram_config WHERE singleton FOR SHARE')).rows[0];
    if(config.egress_mode!=='ssh-nl'||!config.egress_pending_generation)return null;
    let admin=context;
    if(!admin){
      admin=(await tx.query(`SELECT g.* FROM telegram_provision_grants g JOIN telegram_capabilities c ON c.context->>'receipt_id'=g.request_id::text
        WHERE c.purpose='provision_egress_receipt' AND c.context->>'generation'=$1 AND g.used_at IS NOT NULL AND g.revoked_at IS NULL
        AND g.expires_at>clock_timestamp() AND c.expires_at>clock_timestamp() LIMIT 1`,[String(config.egress_pending_generation)])).rows[0];
      if(!admin)return null;
    }
    await validateAdminContext(tx,admin);
    const identity=(await tx.query("SELECT * FROM telegram_egress_identities WHERE installation_id=$1 AND generation=$2 AND state='pending'",[config.installation_id,config.egress_pending_generation])).rows[0];
    requireValue(identity,'UNAVAILABLE',503);return {config,identity,admin};
  });
  if(!pending)return {ready:false};
  let transport,key;
  try{
    if(transportFactory)transport=await transportFactory(pending.identity);
    else{
      const [{decryptEgressIdentity},{createSshEgressTransport}]=await Promise.all([import('./ssh-identity.mjs'),import('./ssh-transport.mjs')]);
      key=decryptEgressIdentity(store.env,{installationId:pending.config.installation_id,generation:String(pending.identity.generation),envelope:pending.identity.envelope,public_key:pending.identity.public_key});
      transport=createSshEgressTransport({privateKey:key});
    }
    const proof=await transport.probe({signal});requireValue(proof?.tls_verified===true,'UNAVAILABLE',503);
    await store.transaction(async tx=>{
      await validateAdminContext(tx,pending.admin);
      const config=await expectedConfig(tx,String(pending.config.config_generation));
      requireValue(String(config.egress_pending_generation)===String(pending.identity.generation),'STALE_GENERATION',409);
      await tx.query("UPDATE telegram_egress_identities SET state='retired' WHERE installation_id=$1 AND state='active'",[config.installation_id]);
      await tx.query("UPDATE telegram_egress_identities SET state='active',verified_at=clock_timestamp() WHERE installation_id=$1 AND generation=$2 AND state='pending'",[config.installation_id,pending.identity.generation]);
      await tx.query('UPDATE telegram_config SET egress_generation=$1,egress_pending_generation=NULL,egress_ready=true,egress_verified_at=clock_timestamp(),config_generation=config_generation+1 WHERE singleton',[pending.identity.generation]);
    });
    return {ready:true};
  }finally{transport?.close?.();key?.fill(0);}
}
export async function readProvisionReceipt(store,grant,requestId) {
  return store.transaction(async tx=>{const row=await grantRow(tx,grant);return {state:row.used_at?(row.request_id===requestId?'stored':'not_found'):'pending',request_id:requestId,...(row.request_id===requestId?await egressReceipt(tx,row):{})};});
}
export async function checkBotIdentity(store,context,input,apiFactory) {
  let config=await store.transaction(async tx=>{await validateAdminContext(tx,context);return expectedConfig(tx,input.expected_generation);});
  if(config.egress_pending_generation){await verifyPendingEgress(store,{context});config=await readTelegramConfig(store);input={...input,expected_generation:String(config.config_generation)};}
  requireValue(config.envelope && !config.verified,'CONFLICT',409);
  const api=await apiFactory({...config,egress_use_pending:!!config.egress_pending_generation});
  try {
    await store.transaction(async tx=>{await validateAdminContext(tx,context);await expectedConfig(tx,input.expected_generation);});
    if(config.egress_mode==='ssh-nl'){
      const probe=await api.probe();requireValue(probe?.tls_verified===true,'UNAVAILABLE',503);
    }
    const result=await api.call('getMe',{});
    requireValue(result?.is_bot===true && Number.isSafeInteger(result.id) && /^[A-Za-z0-9_]{5,32}$/.test(result.username??''),'UNAVAILABLE',503);
    await store.transaction(async tx=>{
      await validateAdminContext(tx,context);await expectedConfig(tx,input.expected_generation);
      if(config.egress_pending_generation){
        await tx.query("UPDATE telegram_egress_identities SET state='retired' WHERE installation_id=$1 AND state='active'",[config.installation_id]);
        await tx.query("UPDATE telegram_egress_identities SET state='active',verified_at=clock_timestamp() WHERE installation_id=$1 AND generation=$2 AND state='pending'",[config.installation_id,config.egress_pending_generation]);
        await tx.query('UPDATE telegram_config SET egress_generation=$1,egress_pending_generation=NULL,egress_ready=true,egress_verified_at=clock_timestamp() WHERE singleton',[config.egress_pending_generation]);
      }
      await tx.query('UPDATE telegram_config SET verified=true,bot_id=$1,bot_username=$2,config_generation=config_generation+1 WHERE singleton',[result.id,result.username]);
    });
  } finally {api.close?.();}
  return getAdminTelegramStatus(store,context);
}
export async function startEnrollment(store,context,input) {
  const extra=await store.transaction(async tx=>{
    await validateAdminContext(tx,context);const config=await expectedConfig(tx,input.expected_generation);
    requireValue(config.verified && qualifiedRoot(store.env),'CONFLICT',409);
    const nonce=randomBytes(16),id=randomUUID();
    const expiry=new Date((await tx.query("SELECT clock_timestamp()+interval '5 minutes' AS expiry")).rows[0].expiry);
    await tx.query('UPDATE telegram_bootstrap SET revoked_at=clock_timestamp() WHERE used_at IS NULL');
    await revokeAuthorization(tx);
    await tx.query('INSERT INTO telegram_bootstrap(id,nonce_hash,token_generation,admin_id,primary_hash,panel_hash,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,hash(nonce),config.token_generation,context.admin_id,context.primary_hash,context.panel_hash,expiry]);
    await tx.query('UPDATE telegram_config SET enabled=false,setup_until=$1,config_generation=config_generation+1 WHERE singleton',[expiry]);
    return {id,url:`https://t.me/${config.bot_username}?start=${bootstrapPayload(store.env,nonce,config.installation_id,config.token_generation)}`};
  });
  const status=await getAdminTelegramStatus(store,context); return {status,enrollment:status.enrollment,start_url:extra.url};
}
export async function nominateEnrollment(store,identity,payload) {
  return store.transaction(async tx=>{
    const config=(await tx.query('SELECT * FROM telegram_config WHERE singleton FOR UPDATE')).rows[0];
    requireValue(config.verified && config.setup_until && new Date(config.setup_until)>new Date(),'FORBIDDEN',403);
    const nonce=parseBootstrap(store.env,payload,config.installation_id,config.token_generation);
    const e=(await tx.query('SELECT * FROM telegram_bootstrap WHERE nonce_hash=$1 AND expires_at>clock_timestamp() AND revoked_at IS NULL AND used_at IS NULL FOR UPDATE',[hash(nonce)])).rows[0];
    requireValue(e && (!e.candidate_user_id || String(e.candidate_user_id)===String(identity.user_id)),'FORBIDDEN',403);
    await validateAdminContext(tx,e);
    await tx.query('UPDATE telegram_bootstrap SET candidate_user_id=$1,candidate_chat_id=$2,candidate_name=$3,candidate_username=$4 WHERE id=$5',[identity.user_id,identity.chat_id,String(identity.name??'').slice(0,128),String(identity.username??'').slice(0,64),e.id]);
    return e.id;
  });
}
export async function confirmBotEnrollment(store,identity,id) {
  return store.transaction(async tx=>{
    const e=(await tx.query('SELECT * FROM telegram_bootstrap WHERE id=$1 AND expires_at>clock_timestamp() AND used_at IS NULL AND revoked_at IS NULL FOR UPDATE',[id])).rows[0];
    requireValue(e && String(e.candidate_user_id)===String(identity.user_id) && String(e.candidate_chat_id)===String(identity.chat_id),'FORBIDDEN',403);
    await validateAdminContext(tx,e);await tx.query('UPDATE telegram_bootstrap SET bot_confirmed=true WHERE id=$1',[id]); return true;
  });
}
export async function confirmEnrollment(store,context,input) {
  await store.transaction(async tx=>{
    await validateAdminContext(tx,context);await expectedConfig(tx,input.expected_generation);
    const e=(await tx.query('SELECT * FROM telegram_bootstrap WHERE id=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR UPDATE',[input.enrollment_id])).rows[0];
    requireValue(e && e.bot_confirmed && String(e.admin_id)===String(context.admin_id) && e.primary_hash===context.primary_hash && e.panel_hash===context.panel_hash
      && String(e.candidate_user_id)===input.candidate_user_id && String(e.candidate_chat_id)===input.candidate_chat_id,'CONFLICT',409);
    const user=(await tx.query('SELECT email FROM users WHERE id=$1',[context.admin_id])).rows[0];
    await revokeAuthorization(tx);
    await tx.query(`INSERT INTO telegram_owner(singleton,admin_id,email,user_id,chat_id) VALUES(true,$1,$2,$3,$4)
      ON CONFLICT(singleton) DO UPDATE SET admin_id=excluded.admin_id,email=excluded.email,user_id=excluded.user_id,chat_id=excluded.chat_id,binding_generation=telegram_owner.binding_generation+1`,[context.admin_id,user.email,e.candidate_user_id,e.candidate_chat_id]);
    await tx.query('UPDATE telegram_bootstrap SET used_at=clock_timestamp() WHERE id=$1',[e.id]);
    await tx.query('UPDATE telegram_config SET setup_until=NULL,enabled=false,config_generation=config_generation+1 WHERE singleton');
  });return getAdminTelegramStatus(store,context);
}
export async function cancelEnrollment(store,context,input) {
  await store.transaction(async tx=>{await validateAdminContext(tx,context);await expectedConfig(tx,input.expected_generation);
    await tx.query('UPDATE telegram_bootstrap SET revoked_at=clock_timestamp() WHERE id=$1 AND primary_hash=$2 AND panel_hash=$3',[input.enrollment_id,context.primary_hash,context.panel_hash]);
    await tx.query('UPDATE telegram_config SET setup_until=NULL,config_generation=config_generation+1 WHERE singleton');});return getAdminTelegramStatus(store,context);
}
export async function disableTelegram(store,context,input) {
  await store.transaction(async tx=>{await validateAdminContext(tx,context);await expectedConfig(tx,input.expected_generation);await revokeAuthorization(tx);
    await tx.query('UPDATE telegram_bootstrap SET revoked_at=clock_timestamp() WHERE used_at IS NULL');
    await tx.query('UPDATE telegram_config SET enabled=false,setup_until=NULL,config_generation=config_generation+1 WHERE singleton');});return getAdminTelegramStatus(store,context);
}
export async function enableTelegram(store,context,input) {
  const ready=await readTelegramReadiness(store);
  requireValue(ready.ready && enabled(store.env),'UNAVAILABLE',503);
  await store.transaction(async tx=>{await validateAdminContext(tx,context);const config=await expectedConfig(tx,input.expected_generation);
    requireValue(config.verified && qualifiedRoot(store.env),'CONFLICT',409);
    requireValue((await tx.query('SELECT 1 FROM telegram_owner WHERE singleton')).rowCount,'CONFLICT',409);
    await tx.query('UPDATE telegram_config SET enabled=true,setup_until=NULL,config_generation=config_generation+1 WHERE singleton');});return getAdminTelegramStatus(store,context);
}
