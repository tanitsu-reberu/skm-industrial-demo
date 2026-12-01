import {readFile} from 'node:fs/promises';
import test from 'node:test';import assert from 'node:assert/strict';
import { fixture,syntheticToken } from './telegram-fixture.mjs';
import { randomUUID } from 'node:crypto';
import { createProvisionGrant,provisionBotToken,readProvisionReceipt,checkBotIdentity,verifyPendingEgress,getAdminTelegramStatus } from '../lib/telegram-core/setup.mjs';
import { decryptToken,encryptToken,bootstrapPayload,parseBootstrap,keyFor,mac } from '../lib/telegram-core/crypto.mjs';
import { qualifiedRoot } from '../lib/telegram-core/config.mjs';
import { readTelegramRecoveryState } from '../deploy/backup/seal-timeweb.mjs';
import { generateEgressIdentity } from '../lib/telegram-core/ssh-identity.mjs';

test('dedicated root is canonical32bytes and explicit qualification never falls back to web AUTH',()=>{
 const root=Buffer.from(Array.from({length:32},(_,i)=>i)).toString('base64url');
 const env={AUTH_SECRET:'synthetic-web-root-'.repeat(3),SKM_TELEGRAM_ROOT_KEY:root,SKM_TELEGRAM_ROOT_QUALIFIED:'true'};
 assert.equal(qualifiedRoot(env),true);
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
 const alias=root.slice(0,-1)+alphabet[alphabet.indexOf(root.at(-1))+1];
 assert.deepEqual(Buffer.from(alias,'base64url'),Buffer.from(root,'base64url'));
 for(const value of [undefined,null,12,'',root+'=',root+'\n',' '+root,root.replace(/./,'+'),root.replace(/./,'/'),Buffer.alloc(31).toString('base64url'),Buffer.alloc(33).toString('base64url'),alias]){
  const bad={...env,SKM_TELEGRAM_ROOT_KEY:value};assert.equal(qualifiedRoot(bad),false);
  assert.throws(()=>keyFor(bad,'telegram-bot-token'),{code:'ROOT_KEY_UNQUALIFIED'});
 }
 for(const flag of [undefined,false,'false','TRUE'])assert.equal(qualifiedRoot({...env,SKM_TELEGRAM_ROOT_QUALIFIED:flag}),false);
 const other={...env,SKM_TELEGRAM_ROOT_KEY:Buffer.alloc(32,19).toString('base64url')};
 const purposes=['telegram-bot-token','telegram-egress-ssh-key','telegram-bootstrap','telegram-launch','telegram-mini-bearer','telegram-cursor','telegram-totp-fingerprint'];
 assert.equal(new Set(purposes.map(p=>keyFor(env,p).toString('hex'))).size,purposes.length);
 for(const purpose of purposes){
  assert.deepEqual(keyFor({...env,AUTH_SECRET:'different-web-only'},purpose),keyFor(env,purpose));
  assert.notEqual(mac(other,purpose,['synthetic']),mac(env,purpose,['synthetic']));
 }
 const installation=randomUUID(),envelope=encryptToken(env,syntheticToken,installation,'1');
 assert.equal(decryptToken({...env,AUTH_SECRET:'different-web-only'},{envelope,installation_id:installation,token_generation:'1'}),syntheticToken);
 assert.throws(()=>decryptToken(other,{envelope,installation_id:installation,token_generation:'1'}),{code:'UNAVAILABLE'});
 assert.throws(()=>decryptToken(env,{envelope,installation_id:randomUUID(),token_generation:'1'}));
 const payload=bootstrapPayload(env,Buffer.alloc(16,7),installation,'1');
 assert.throws(()=>parseBootstrap(other,payload,installation,'1'));
});

test('unqualified dedicated root cannot provision or mutate bot security; disabled configured recovery still needs root',async t=>{
 const f=await fixture(t);if(!f)return;
 const before=(await f.pool.query('SELECT * FROM telegram_auth_state')).rows[0];
 const missing={...f.env};delete missing.SKM_TELEGRAM_ROOT_KEY;
 await assert.rejects(createProvisionGrant({...f.store,env:missing},f.adminContext,{expected_generation:'0'}),{code:'ROOT_KEY_UNQUALIFIED'});
 assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM telegram_provision_grants')).rows[0].n,0);
 assert.deepEqual((await f.pool.query('SELECT * FROM telegram_auth_state')).rows[0],before);
 await f.pool.query('UPDATE telegram_config SET enabled=false,verified=false');
 assert.equal(await readTelegramRecoveryState(f.pool),true);
 await f.pool.query('UPDATE telegram_config SET envelope=NULL,token_generation=0');
 assert.equal(await readTelegramRecoveryState(f.pool),false);
 await f.pool.query(await readFile(new URL('../migrations/005-telegram-egress.sql',import.meta.url),'utf8'));
 const installationId=(await f.pool.query('SELECT installation_id FROM telegram_config')).rows[0].installation_id;
 const identity=generateEgressIdentity(f.env,{installationId,generation:'1'});
 await f.pool.query('INSERT INTO telegram_egress_identities(installation_id,generation,envelope,public_key,fingerprint) VALUES($1,1,$2,$3,$4)',[installationId,identity.envelope,identity.public_key,identity.fingerprint]);
 assert.equal(await readTelegramRecoveryState(f.pool),true);
});
test('envelope tamper and canonical signed bootstrap cannot silently decrypt/rebind',async t=>{
 const f=await fixture(t);if(!f)return;const config=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];
 assert.equal(decryptToken(f.env,config),syntheticToken);
 const e=encryptToken(f.env,syntheticToken,config.installation_id,'2');assert.throws(()=>decryptToken(f.env,{...config,envelope:e}));
 const nonce=Buffer.alloc(16,7),payload=bootstrapPayload(f.env,nonce,config.installation_id,'1');assert.equal(payload.length,45);assert.deepEqual(parseBootstrap(f.env,payload,config.installation_id,'1'),nonce);assert.throws(()=>parseBootstrap(f.env,payload+'=',config.installation_id,'1'));
});
test('one-use provision is disabled, receipt recovers commit loss and sessions are revalidated',async t=>{
 const f=await fixture(t);if(!f)return;const grant=await createProvisionGrant(f.store,f.adminContext,{expected_generation:'0'}),id=randomUUID();
 assert.equal((await provisionBotToken(f.store,grant.grant,{request_id:id,token:syntheticToken})).state,'stored');
 assert.equal((await readProvisionReceipt(f.store,grant.grant,id)).state,'stored');
 assert.equal((await provisionBotToken(f.store,grant.grant,{request_id:id,token:syntheticToken})).state,'already_completed');
 await assert.rejects(provisionBotToken(f.store,grant.grant,{request_id:randomUUID(),token:syntheticToken}),{code:'CONFLICT'});
 const config=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];assert.equal(config.enabled,false);assert.equal(config.verified,false);assert.equal(decryptToken(f.env,config),syntheticToken);
 await f.pool.query("UPDATE admin_sessions SET revoked_at=clock_timestamp() WHERE token_hash='panel'");await assert.rejects(readProvisionReceipt(f.store,grant.grant,id),{code:'FORBIDDEN'});
});

test('one-off async identity-check factory closes on success/failure/stale-generation without late calls',async t=>{
 for(const outcome of ['success','failure','stale']){
  const f=await fixture(t);if(!f)return;await f.pool.query('UPDATE telegram_config SET verified=false');let closes=0,calls=0;
  const run=()=>checkBotIdentity(f.store,f.adminContext,{expected_generation:'0'},async()=>{
   if(outcome==='stale')await f.pool.query('UPDATE telegram_config SET config_generation=1');
   return {close(){closes++;},async call(){calls++;if(outcome==='failure')throw new Error('synthetic unavailable');return {id:123456,is_bot:true,username:'synthetic_skm_bot'};}};
  });
  if(outcome==='success')assert.equal((await run()).verified,true);else await assert.rejects(run());
  assert.equal(closes,1);assert.equal(calls,outcome==='stale'?0:1);
 }
});

test('SSH public receipt token-free verification precedes explicit getMe and preserves expired public recovery',async t=>{
 const f=await fixture(t);if(!f)return;
 await f.pool.query(await readFile(new URL('../migrations/005-telegram-egress.sql',import.meta.url),'utf8'));f.env.SKM_TELEGRAM_EGRESS_MODE='ssh-nl';
 const grant=await createProvisionGrant(f.store,f.adminContext,{expected_generation:'0'}),id=randomUUID();
 const provision=await provisionBotToken(f.store,grant.grant,{request_id:id,token:syntheticToken});
 assert.ok(provision.egress.public_key.startsWith('ssh-ed25519 '));assert.equal(provision.egress.state,'pending');
 assert.equal(JSON.stringify(provision).includes('PRIVATE KEY'),false);
 let probes=0,closes=0;
 await verifyPendingEgress(f.store,{transportFactory:async()=>({async probe(){probes++;return {status:302,tls_verified:true};},close(){closes++;}})});
 assert.equal(probes,1);assert.equal(closes,1);
 const receipt=await readProvisionReceipt(f.store,grant.grant,id);assert.equal(receipt.egress.state,'ready');
 assert.equal((await f.pool.query('SELECT verified FROM telegram_config')).rows[0].verified,false);
 const generation=(await f.pool.query('SELECT config_generation FROM telegram_config')).rows[0].config_generation;
 let getMe=0;await checkBotIdentity(f.store,f.adminContext,{expected_generation:String(generation)},async()=>({async probe(){return {tls_verified:true};},async call(){getMe++;return {is_bot:true,id:123456,username:'synthetic_skm_bot'};},close(){}}));assert.equal(getMe,1);
 // Next provisioning stages one pending generation; even expired capabilities retain only PUBLIC recovery metadata.
 const current=(await f.pool.query('SELECT config_generation FROM telegram_config')).rows[0].config_generation;
 const next=await createProvisionGrant(f.store,f.adminContext,{expected_generation:String(current)}),nextId=randomUUID();
 const staged=await provisionBotToken(f.store,next.grant,{request_id:nextId,token:syntheticToken});
 await f.pool.query("UPDATE telegram_provision_grants SET expires_at=clock_timestamp()-interval '2 days' WHERE request_id=$1",[nextId]);
 await f.pool.query("UPDATE telegram_capabilities SET expires_at=clock_timestamp()-interval '2 days' WHERE purpose='provision_egress_receipt'");
 await f.pool.query('SELECT skm_telegram_cleanup(true,1000)');
 const status=await getAdminTelegramStatus(f.store,f.adminContext);assert.equal(status.egress.pending_public.receipt_id,nextId);assert.equal(status.egress.pending_public.public_key,staged.egress.public_key);
 await assert.rejects(readProvisionReceipt(f.store,next.grant,nextId),{code:'FORBIDDEN'});
});
