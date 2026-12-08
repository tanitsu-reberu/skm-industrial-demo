import vm from 'node:vm';import {createRequire} from 'node:module';import {readFile} from 'node:fs/promises';
import test from 'node:test';import assert from 'node:assert/strict';
import { fixture,secret } from './telegram-fixture.mjs';
import { authenticatorCode } from '../lib/server-totp.mjs';
import { createBotAuthChallenge,assessBotAuthChallenge,logoutTelegram,requireTelegramAuthorization } from '../lib/telegram-core/auth.mjs';
async function challenge(f){const c=await createBotAuthChallenge(f.store,{user_id:'9',chat_id:'9'});await f.pool.query('UPDATE telegram_auth_challenges SET prompt_id=100 WHERE id=$1',[c.id]);return c;}
test('fresh owner OTP gives exact24h; one classified wrong locks72h without touching web budget',async t=>{
 const f=await fixture(t);if(!f)return;await challenge(f);
 const now=(await f.pool.query('SELECT clock_timestamp() AS now')).rows[0].now;
 const valid=authenticatorCode(secret,Math.floor(+new Date(now)/30000));
 assert.equal((await assessBotAuthChallenge(f.store,{user_id:'9',chat_id:'9',chat_type:'private',reply_to_message_id:100,date:Math.floor(+new Date(now)/1000),code:valid})).kind,'accepted');
 const state=(await f.pool.query('SELECT * FROM telegram_auth_state')).rows[0];assert.equal(+new Date(state.expires_at)-+new Date(state.authorized_at),86400000);
 await challenge(f);let wrong='000000';if(wrong===valid)wrong='999999';
 const result=await assessBotAuthChallenge(f.store,{user_id:'9',chat_id:'9',chat_type:'private',reply_to_message_id:100,date:Math.floor(Date.now()/1000),code:wrong});assert.equal(result.kind,'locked');
 const locked=(await f.pool.query('SELECT * FROM telegram_auth_state')).rows[0];assert.equal(+new Date(locked.locked_until)-+new Date(locked.locked_at),259200000);assert.equal(locked.session_id,null);
 assert.equal((await f.pool.query('SELECT count(*)::int AS count FROM admin_totp_state')).rows[0].count,0);
 const again=await createBotAuthChallenge(f.store,{user_id:'9',chat_id:'9'});assert.equal(again.kind,'locked');
});
test('wrong context is neutral and Mini logout receipt retries cannot revoke a newer login',async t=>{
 const f=await fixture(t);if(!f)return;await challenge(f);
 const input={user_id:'9',chat_id:'9',chat_type:'private',reply_to_message_id:999,date:Math.floor(Date.now()/1000),code:'000000'};
 assert.equal((await assessBotAuthChallenge(f.store,input)).kind,'expired_context');
 assert.deepEqual(await logoutTelegram(f.store,f.context),{revoked:true});assert.deepEqual(await logoutTelegram(f.store,f.context),{revoked:true});
 await f.pool.query("UPDATE telegram_auth_state SET session_id=gen_random_uuid(),auth_generation=auth_generation+1,expires_at=clock_timestamp()+interval '24 hours'");
 const before=(await f.pool.query('SELECT session_id,auth_generation FROM telegram_auth_state')).rows[0];
 assert.deepEqual(await logoutTelegram(f.store,f.context),{revoked:true});assert.deepEqual((await f.pool.query('SELECT session_id,auth_generation FROM telegram_auth_state')).rows[0],before);
 await assert.rejects(requireTelegramAuthorization(f.store,f.context),{code:'AUTH_EXPIRED'});
});

async function webVerifier(f,rootQualified){
 const native=createRequire(import.meta.url),ts=native('typescript');
 // The fixture has already installed004 in its disposable database. Reuse its real
 // pool/readiness; execute the actual TS adapter, including SQL translation,
 // RETURNING handling and BEGIN/COMMIT/ROLLBACK, rather than a replacement adapter.
 const env={...f.env,POSTGRES_URL:'synthetic-fixture'};
 delete env.SKM_TELEGRAM_ROOT_KEY;
 if(rootQualified===undefined)delete env.SKM_TELEGRAM_ROOT_QUALIFIED;else env.SKM_TELEGRAM_ROOT_QUALIFIED=rootQualified;
 const context=vm.createContext({Buffer,Date,URL,process:{env},
  skmPostgresPool:f.pool,skmDbReady:Promise.resolve()});
 const imports={'server-only':{}};
 imports['./postgres-pool.mjs']=native('../lib/postgres-pool.mjs');
 async function load(relative){
  const source=await readFile(new URL(relative,import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const result={exports:{}};const require=name=>Object.hasOwn(imports,name)?imports[name]:native(name);
  vm.runInContext('(function(require,module,exports){'+compiled+'\n})',context)(require,result,result.exports);
  return result.exports;
 }
 imports['@/lib/site-config']=await load('../lib/site-config.ts');
 imports['@/scripts/db-migrations.mjs']=native('../scripts/db-migrations.mjs');
 imports['@/lib/db']=await load('../lib/db.ts');
 imports['@/lib/server-totp.mjs']=native('../lib/server-totp.mjs');
 const verify=(await load('../lib/totp.ts')).verifyAdminAuthenticator;
 verify.environment=env;
 verify.loadWebAuth=async cookieStore=>{
  env.NODE_ENV='production';env.ADMIN_EMAIL='owner@fixture.invalid';env.ADMIN_GEO_PROXY_TOKEN='g'.repeat(43);
  imports['next/headers']={cookies:async()=>cookieStore,headers:async()=>new Headers({'x-skm-country':'RU','x-skm-geo-token':env.ADMIN_GEO_PROXY_TOKEN})};
  imports.react={cache:fn=>fn};
  imports['@/lib/admin-network']=await load('../lib/admin-network.ts');
  return load('../lib/auth.ts');
 };
 return verify;
}

test('actual signed web cookies and PG registry survive Telegram root changes or absence',async t=>{
 const f=await fixture(t);if(!f)return;
 const verify=await webVerifier(f),cookies=new Map();
 const store={get:name=>cookies.get(name),set:(name,value,options)=>cookies.set(name,{value,options})};
 const auth=await verify.loadWebAuth(store);
 await auth.createSession({id:1,email:'owner@fixture.invalid',role:'admin'});
 await auth.createAdminPanelSession(1);
 const saved=[...cookies.entries()];
 for(const root of [undefined,Buffer.alloc(32,3).toString('base64url'),Buffer.alloc(32,4).toString('base64url')]){
  if(root===undefined)delete verify.environment.SKM_TELEGRAM_ROOT_KEY;else verify.environment.SKM_TELEGRAM_ROOT_KEY=root;
  verify.environment.SKM_TELEGRAM_ROOT_QUALIFIED=root===undefined?'false':'true';
  assert.equal((await auth.getCurrentUser()).id,1);assert.equal(await auth.hasAdminPanelAccess(1),true);
  assert.deepEqual([...cookies.entries()],saved);
 }
 verify.environment.AUTH_SECRET='different-synthetic-web-root';
 assert.equal(await auth.getCurrentUser(),null); // Proves the real web HMAC was checked.
});
test('real TS DB adapter records web ledger and shares PG lock without Telegram denial in both orders',async t=>{
 const previous=process.env.ADMIN_TOTP_SECRETS;t.after(()=>{if(previous===undefined)delete process.env.ADMIN_TOTP_SECRETS;else process.env.ADMIN_TOTP_SECRETS=previous;});
 for(const webFirst of [true,false]){
  const f=await fixture(t);if(!f)return;process.env.ADMIN_TOTP_SECRETS=f.env.ADMIN_TOTP_SECRETS;const verify=await webVerifier(f);await challenge(f);
  const code=authenticatorCode(secret,Math.floor(Date.now()/30000));
  if(webFirst)assert.equal(await verify('owner@fixture.invalid',code),true);
  const assessed=await assessBotAuthChallenge(f.store,{user_id:'9',chat_id:'9',chat_type:'private',reply_to_message_id:100,date:Math.floor(Date.now()/1000),code});
  assert.equal(assessed.kind,webFirst?'recognized_replay':'accepted');
  if(!webFirst)assert.equal(await verify('owner@fixture.invalid',code),true);
  assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM totp_consumptions WHERE purpose='web'")).rows[0].n,1);
  assert.equal((await f.pool.query('SELECT attempts FROM admin_totp_state')).rows[0].attempts,1);
  const lastStep=(await f.pool.query('SELECT last_step FROM admin_totp_state')).rows[0].last_step;
  assert.equal(await verify('owner@fixture.invalid',code),false);
  assert.equal((await f.pool.query('SELECT attempts FROM admin_totp_state')).rows[0].attempts,2);
  assert.equal((await f.pool.query('SELECT last_step FROM admin_totp_state')).rows[0].last_step,lastStep);
  assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM totp_consumptions WHERE purpose='web'")).rows[0].n,1);
 }
});

test('real web verifier keeps five attempts per five minutes and ignores bot lock/root qualification',async t=>{
 const previous=process.env.ADMIN_TOTP_SECRETS;t.after(()=>{if(previous===undefined)delete process.env.ADMIN_TOTP_SECRETS;else process.env.ADMIN_TOTP_SECRETS=previous;});
 const f=await fixture(t);if(!f)return;process.env.ADMIN_TOTP_SECRETS=f.env.ADMIN_TOTP_SECRETS;
 const verify=await webVerifier(f,'false'),step=Math.floor(Date.now()/30000);
 const codes=[step-1,step,step+1].map(value=>authenticatorCode(secret,value));
 let wrong='000000';while(codes.includes(wrong))wrong=String(Number(wrong)+1).padStart(6,'0');
 await f.pool.query("UPDATE telegram_auth_state SET locked_until=clock_timestamp()+interval '72 hours',time_frozen=true");
 const before=(await f.pool.query('SELECT locked_until,time_frozen FROM telegram_auth_state')).rows[0];
 for(let index=0;index<4;index++)assert.equal(await verify('owner@fixture.invalid',wrong),false);
 assert.equal(await verify('owner@fixture.invalid',codes[1]),true);
 assert.equal(await verify('owner@fixture.invalid',codes[1]),false);
 assert.equal((await f.pool.query('SELECT attempts FROM admin_totp_state')).rows[0].attempts,5);
 assert.deepEqual((await f.pool.query('SELECT locked_until,time_frozen FROM telegram_auth_state')).rows[0],before);
 const row=(await f.pool.query("SELECT subject,purpose,fingerprint FROM totp_consumptions WHERE purpose='web'")).rows[0];
 assert.deepEqual(row,{subject:'owner@fixture.invalid',purpose:'web',fingerprint:null});
 await f.pool.query('UPDATE admin_totp_state SET attempt_window=attempt_window-1,last_step=-1');
 assert.equal(await verify('owner@fixture.invalid',codes[1]),true);
 assert.equal((await f.pool.query('SELECT attempts FROM admin_totp_state')).rows[0].attempts,1);
});
