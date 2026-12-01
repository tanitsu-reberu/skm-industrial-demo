import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { TelegramError, requireValue, iso } from './config.mjs';
import { decryptToken, hash, mac, decodeOpaque } from './crypto.mjs';
import { authRows, assertAuthorization } from './auth.mjs';
import { rateLimit } from './capabilities.mjs';
function strictDecode(value) {
  requireValue(!/%(?![0-9a-f]{2})/i.test(value));
  try { return decodeURIComponent(value.replace(/\+/g,' ')); } catch { throw new TelegramError('AUTH_REQUIRED',401); }
}
export function validateInitData(raw, token, now = Date.now()) {
  requireValue(typeof raw==='string' && Buffer.byteLength(raw)<=16384,'AUTH_REQUIRED',401);
  const fields=new Map();
  for (const pair of raw.split('&')) {
    const at=pair.indexOf('='); requireValue(at>=1,'AUTH_REQUIRED',401);
    const key=strictDecode(pair.slice(0,at)), value=strictDecode(pair.slice(at+1));
    requireValue(!/[\n\r\0]/.test(key) && !fields.has(key),'AUTH_REQUIRED',401); fields.set(key,value);
  }
  const supplied=fields.get('hash'); requireValue(/^[a-fA-F0-9]{64}$/.test(supplied??''),'AUTH_REQUIRED',401);
  const check=[...fields].filter(([key])=>key!=='hash').sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,value])=>`${key}=${value}`).join('\n');
  const secret=createHmac('sha256','WebAppData').update(token).digest();
  const expected=createHmac('sha256',secret).update(check).digest(); secret.fill(0);
  requireValue(timingSafeEqual(expected,Buffer.from(supplied,'hex')),'AUTH_REQUIRED',401);
  const date=fields.get('auth_date'); requireValue(/^\d{1,12}$/.test(date??''),'AUTH_REQUIRED',401);
  const age=Math.floor(now/1000)-Number(date); requireValue(age<=300 && age>=-30,'AUTH_REQUIRED',401);
  const rawUser=fields.get('user'); requireValue(rawUser && Buffer.byteLength(rawUser)<=4096,'AUTH_REQUIRED',401);
  let user; try { user=JSON.parse(rawUser); } catch { throw new TelegramError('AUTH_REQUIRED',401); }
  requireValue(Number.isSafeInteger(user?.id) && user.id>0,'AUTH_REQUIRED',401);
  if (fields.has('chat_type')) requireValue(fields.get('chat_type')==='private' || fields.get('chat_type')==='sender','AUTH_REQUIRED',401);
  return {user_id:String(user.id),check,proof_expires_at:new Date((Number(date)+330)*1000)};
}
function launchValues(row) {
  return [row.id,row.fingerprint,row.client_nonce_hash,row.session_id,String(row.auth_generation),String(row.token_generation),iso(row.expires_at)];
}
async function ownerProof(store,tx,raw) {
  const rows=await authRows(tx);
  const proof=validateInitData(raw,decryptToken(store.env,rows.config),+rows.now);
  requireValue(rows.owner && String(rows.owner.user_id)===proof.user_id,'AUTH_REQUIRED',401);
  const context={owner_id:proof.user_id,session_id:rows.state.session_id,auth_generation:String(rows.state.auth_generation),token_generation:String(rows.config.token_generation),binding_generation:String(rows.owner.binding_generation)};
  assertAuthorization(store,rows,context);
  return {rows,proof,context};
}
export async function reserveMiniLaunch(store,input) {
  decodeOpaque(input.client_nonce);
  return store.transaction(async tx=>{
    const {rows,proof,context}=await ownerProof(store,tx,input.initData);
    await rateLimit(tx,context.owner_id,'launch',30);
    const fingerprint=hash(JSON.stringify([proof.check,rows.config.installation_id,String(rows.config.token_generation)]));
    await tx.query('INSERT INTO telegram_launches(id,fingerprint,nonce_hash,client_nonce_hash,owner_id,session_id,auth_generation,token_generation,binding_generation,expires_at,proof_expires_at) VALUES($1,$2,\'pending\',$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(fingerprint) DO NOTHING',
      [randomUUID(),fingerprint,hash(input.client_nonce),context.owner_id,context.session_id,context.auth_generation,context.token_generation,context.binding_generation,new Date(+rows.now+90000),proof.proof_expires_at]);
    const row=(await tx.query('SELECT * FROM telegram_launches WHERE fingerprint=$1 FOR UPDATE',[fingerprint])).rows[0];
    if (row.client_nonce_hash!==hash(input.client_nonce) || row.session_id!==context.session_id || String(row.auth_generation)!==context.auth_generation || new Date(row.expires_at)<=rows.now) throw new TelegramError('CONFLICT',409);
    const nonce=mac(store.env,'telegram-launch',launchValues(row));
    await tx.query('UPDATE telegram_launches SET nonce_hash=$1 WHERE id=$2',[hash(nonce),row.id]);
    return {launch_id:row.id,launch_nonce:nonce,expires_at:iso(row.expires_at),auth_expires_at:iso(rows.state.expires_at)};
  });
}
export async function exchangeMiniLaunch(store,input) {
  decodeOpaque(input.client_nonce); decodeOpaque(input.launch_nonce);
  requireValue(typeof input.launch_id==='string' && /^[a-f0-9-]{36}$/i.test(input.launch_id));
  return store.transaction(async tx=>{
    const {rows,proof,context}=await ownerProof(store,tx,input.initData);
    const row=(await tx.query('SELECT * FROM telegram_launches WHERE id=$1 FOR UPDATE',[input.launch_id])).rows[0];
    const fingerprint=hash(JSON.stringify([proof.check,rows.config.installation_id,String(rows.config.token_generation)]));
    requireValue(row && row.fingerprint===fingerprint && row.client_nonce_hash===hash(input.client_nonce) && row.nonce_hash===hash(input.launch_nonce)
      && row.session_id===context.session_id && String(row.auth_generation)===context.auth_generation && new Date(row.expires_at)>rows.now,'AUTH_REQUIRED',401);
    const bearer=mac(store.env,'telegram-mini-bearer',[...launchValues(row),iso(rows.state.expires_at)]);
    await tx.query('INSERT INTO telegram_mini_sessions(bearer_hash,owner_id,session_id,auth_generation,token_generation,binding_generation,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING',
      [hash(bearer),context.owner_id,context.session_id,context.auth_generation,context.token_generation,context.binding_generation,rows.state.expires_at]);
    await tx.query('UPDATE telegram_launches SET consumed_at=COALESCE(consumed_at,$1) WHERE id=$2',[rows.now,row.id]);
    return {bearer,auth_expires_at:iso(rows.state.expires_at)};
  });
}
export async function contextFromBearer(store,bearer,allowExpired=false) {
  requireValue(typeof bearer==='string' && bearer.length===43,'AUTH_REQUIRED',401);
  const row=(await store.query('SELECT * FROM telegram_mini_sessions WHERE bearer_hash=$1',[hash(bearer)])).rows[0];
  requireValue(row && (allowExpired || !row.revoked_at),'AUTH_REQUIRED',401);
  const context={owner_id:String(row.owner_id),session_id:row.session_id,auth_generation:String(row.auth_generation),token_generation:String(row.token_generation),binding_generation:String(row.binding_generation)};
  if (!allowExpired) await store.transaction(async tx=>assertAuthorization(store,await authRows(tx),context));
  return context;
}
export async function getMiniSession(store,context) {
  return store.transaction(async tx=>{const auth=assertAuthorization(store,await authRows(tx),context); return {lifecycle:'active',auth_expires_at:auth.auth_expires_at,server_time:iso(auth.now)};});
}
