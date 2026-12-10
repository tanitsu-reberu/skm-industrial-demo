import {readFile} from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac,randomBytes,randomUUID } from 'node:crypto';
import { fixture as baseFixture,secret,syntheticToken } from './telegram-fixture.mjs';
import { authenticatorCode } from '../lib/server-totp.mjs';
import { handleBotUpdate } from '../lib/telegram-core/bot-router.mjs';
import { logoutTelegram } from '../lib/telegram-core/auth.mjs';
import { reserveMiniLaunch,exchangeMiniLaunch,contextFromBearer } from '../lib/telegram-core/identity.mjs';

const message=(text,extra={})=>({message:{message_id:50,date:Math.floor(Date.now()/1000),chat:{id:9,type:'private'},from:{id:9,first_name:'Synthetic'},text,...extra}});
function apiFixture(){
  const calls=[];let next=100;
  return {calls,async call(method,payload){const result={message_id:next++};calls.push({method,payload,result});return result;}};
}
const lastSend=api=>api.calls.filter(c=>c.method==='sendMessage').at(-1);
function controls(sent){
  const buttons=sent.payload.reply_markup.inline_keyboard.flat();
  const mini=buttons.find(b=>b.web_app),logout=buttons.find(b=>b.text==='Выйти');
  assert.deepEqual(mini,{text:'Открыть заявки',web_app:{url:'https://service-skm.ru/telegram'}});
  assert.ok(logout.callback_data.startsWith('c_'));assert.ok(Buffer.byteLength(logout.callback_data)<=64);
  assert.equal(sent.payload.protect_content,true);return logout.callback_data;
}
const callback=(data,sent,extra={})=>({callback_query:{id:randomUUID(),from:{id:9},data,message:{message_id:sent.result.message_id,chat:{id:9,type:'private'},text:sent.payload.text,...extra}}});
async function login(f,api){
  assert.equal(await handleBotUpdate(f.store,api,message('/login')),'login');
  const prompt=lastSend(api);assert.equal(prompt.payload.reply_markup.force_reply,true);
  assert.equal(prompt.payload.reply_markup.inline_keyboard,undefined);
  const now=(await f.pool.query('SELECT clock_timestamp() AS now')).rows[0].now;
  const code=authenticatorCode(secret,Math.floor(+new Date(now)/30000));
  assert.equal(await handleBotUpdate(f.store,api,message(code,{reply_to_message:{message_id:prompt.result.message_id}})),'accepted');
  return lastSend(api);
}
function launchInput(userId=9){
  const values={auth_date:String(Math.floor(Date.now()/1000)),query_id:randomUUID(),user:JSON.stringify({id:userId,first_name:'Synthetic'})};
  const check=Object.entries(values).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>k+'='+v).join('\n');
  const key=createHmac('sha256','WebAppData').update(syntheticToken).digest();
  return {initData:new URLSearchParams({...values,hash:createHmac('sha256',key).update(check).digest('hex')}).toString(),client_nonce:randomBytes(32).toString('base64url')};
}

test('accepted real owner OTP emits fixed inline WebApp entry and current-session logout capability',async t=>{
  const f=await fixture(t);if(!f)return;const api=apiFixture();await logoutTelegram(f.store,f.context);
  const sent=await login(f,api),data=controls(sent);
  const state=(await f.pool.query('SELECT session_id,auth_generation FROM telegram_auth_state')).rows[0];
  const cap=(await f.pool.query("SELECT context FROM telegram_capabilities WHERE purpose='bot_callback'")).rows[0].context;
  assert.equal(cap.action,'logout');assert.equal(cap.session_id,state.session_id);assert.equal(cap.auth_generation,state.auth_generation);assert.equal(cap.owner_id,'9');
  assert.ok(!data.includes(state.session_id));
  const input=launchInput(),launch=await reserveMiniLaunch(f.store,input);
  const session=await exchangeMiniLaunch(f.store,{...input,...launch});
  assert.equal((await contextFromBearer(f.store,session.bearer)).session_id,state.session_id);
});

test('pre-OTP, unknown owner, locked and disabled contexts expose no session controls or Mini access',async t=>{
  const f=await fixture(t);if(!f)return;const api=apiFixture();await logoutTelegram(f.store,f.context);
  assert.equal(await handleBotUpdate(f.store,api,message('/requests')),'login_required');
  assert.ok(lastSend(api).payload.text.includes('/login'));api.calls.length=0;
  await assert.rejects(reserveMiniLaunch(f.store,launchInput()));assert.equal(api.calls.length,0);
  const unknown=message('/login');unknown.message.from.id=10;
  assert.equal(await handleBotUpdate(f.store,api,unknown),'ignored');assert.equal(api.calls.length,0);
  await assert.rejects(reserveMiniLaunch(f.store,launchInput(10)));
  await f.pool.query("UPDATE telegram_auth_state SET locked_until=clock_timestamp()+interval '72 hours'");
  await handleBotUpdate(f.store,api,message('/login'));assert.ok(lastSend(api).payload.text.includes('заблокирован'));
  assert.equal(lastSend(api).payload.reply_markup,undefined);
  await assert.rejects(reserveMiniLaunch(f.store,launchInput()),{code:'LOCKED'});
  f.env.SKM_TELEGRAM_ENABLED='false';
  assert.equal(await handleBotUpdate(f.store,api,message('/requests')),'disabled');
  assert.ok(api.calls.every(c=>!c.payload.reply_markup?.inline_keyboard));
});

test('authorized request list and help reopen the Mini through inline WebApp buttons',async t=>{
  const f=await fixture(t);if(!f)return;const api=apiFixture();await f.contact();
  for(const text of ['/requests','/help']){
    assert.equal(await handleBotUpdate(f.store,api,message(text)),'handled');controls(lastSend(api));
  }
  // The existing auth API publishes ISO/Date millisecond precision from PostgreSQL timestamps.
  const expiry=(await f.pool.query("SELECT c.context->>'action' AS action,c.expires_at=date_trunc('milliseconds',a.expires_at) AS session_expiry,c.expires_at<=clock_timestamp()+interval '10 minutes' AS short FROM telegram_capabilities c CROSS JOIN telegram_auth_state a WHERE c.purpose='bot_callback'")).rows;
  assert.ok(expiry.filter(c=>c.action==='logout').every(c=>c.session_expiry));
  assert.ok(expiry.some(c=>c.action==='open'&&c.short&&!c.session_expiry));
});

test('logout button still works after eleven minutes of a live session, revokes Mini bearer and rejects replay',async t=>{
  const f=await fixture(t);if(!f)return;const api=apiFixture();
  await handleBotUpdate(f.store,api,message('/help'));const sent=lastSend(api),data=controls(sent);
  const input=launchInput(),launch=await reserveMiniLaunch(f.store,input),session=await exchangeMiniLaunch(f.store,{...input,...launch});
  // Age fixture records rather than waiting or replacing the real PG authorization/capability readers.
  // The old ten-minute logout capability would now be expired, while this24h session is still live.
  await f.pool.query("UPDATE telegram_auth_state SET authorized_at=authorized_at-interval '11 minutes',expires_at=expires_at-interval '11 minutes'; UPDATE telegram_capabilities SET expires_at=expires_at-interval '11 minutes' WHERE purpose='bot_callback'");
  const update=callback(data,sent);assert.equal(await handleBotUpdate(f.store,api,update),'logout');
  const state=(await f.pool.query('SELECT session_id,expires_at,auth_generation FROM telegram_auth_state')).rows[0];
  assert.equal(state.session_id,null);assert.equal(state.expires_at,null);assert.ok(BigInt(state.auth_generation)>1n);
  assert.equal((await f.pool.query('SELECT 1 FROM telegram_mini_sessions WHERE revoked_at IS NULL')).rowCount,0);
  await assert.rejects(contextFromBearer(f.store,session.bearer),{code:'AUTH_REQUIRED'});
  await assert.rejects(reserveMiniLaunch(f.store,launchInput()));
  const before=api.calls.length;assert.equal(await handleBotUpdate(f.store,api,update),'login_required');assert.equal(api.calls.length,before+2);
});

test('text logout remains available; stale button cannot revoke a later genuine OTP session or parse source text as a command',async t=>{
  const f=await fixture(t);if(!f)return;const api=apiFixture();
  await handleBotUpdate(f.store,api,message('/help'));const old=lastSend(api),data=controls(old);
  assert.equal(await handleBotUpdate(f.store,api,message('/logout')),'logout');
  controls(await login(f,api));
  const before=(await f.pool.query('SELECT session_id,auth_generation FROM telegram_auth_state')).rows[0];
  for(const text of [old.payload.text,'/logout']){
    assert.equal(await handleBotUpdate(f.store,api,callback(data,old,{text})),'stale_button');
    assert.deepEqual((await f.pool.query('SELECT session_id,auth_generation FROM telegram_auth_state')).rows[0],before);
  }
});

test('opening keeps request new; only explicit receipt button acknowledges displayed activity',async t=>{
  const f=await fixture(t);if(!f)return;const api=apiFixture();const id=await f.contact();
  await handleBotUpdate(f.store,api,message('/open '+id));
  const opened=lastSend(api);
  assert.equal((await f.pool.query('SELECT read_through_seq FROM contact_conversations WHERE contact_id=$1',[id])).rows[0].read_through_seq,'0');
  const button=opened.payload.reply_markup.inline_keyboard.flat().find(b=>b.text==='Прочитано');
  assert.ok(button);
  await handleBotUpdate(f.store,api,callback(button.callback_data,opened));
  const row=(await f.pool.query('SELECT read_through_seq,activity_seq FROM contact_conversations WHERE contact_id=$1',[id])).rows[0];
  assert.equal(row.read_through_seq,row.activity_seq);
  assert.match(lastSend(api).payload.text,/зафиксировано/);
});

test('plain owner OTP uses the current challenge and expired commands give a login prompt',async t=>{
 const f=await fixture(t);if(!f)return;const api=apiFixture();
 await logoutTelegram(f.store,f.context);
 assert.equal(await handleBotUpdate(f.store,api,message('/new')),'login_required');
 assert.equal(await handleBotUpdate(f.store,api,message('123456')),'expired_context');
 await handleBotUpdate(f.store,api,message('/login'));
 const now=(await f.pool.query('SELECT clock_timestamp() AS now')).rows[0].now;
 const code=authenticatorCode(secret,Math.floor(+new Date(now)/30000));
 assert.equal(await handleBotUpdate(f.store,api,message(code)),'accepted');
 assert.equal(await handleBotUpdate(f.store,api,message('/new')),'handled');
});

async function fixture(t,options) {
 const f=await baseFixture(t,options);
 if(f)await f.pool.query(await readFile(new URL('../migrations/008-contact-public-number.sql',import.meta.url),'utf8'));
 return f;
}

test('manual public commands resolve1 to internal23; signed callbacks keep23 and missing public23 never aliases',async t=>{
 const f=await fixture(t);if(!f)return;const api=apiFixture();
 await f.pool.query("SELECT setval(pg_get_serial_sequence('contact_requests','id'),22,true)");
 const id=await f.contact();assert.equal(String(id),'23');
 await handleBotUpdate(f.store,api,message('/open 1'));const opened=lastSend(api);assert.match(opened.payload.text,/ЗАЯВКА №1/);assert(!opened.payload.text.includes('ЗАЯВКА №23'));
 await handleBotUpdate(f.store,api,message('/history 1'));
 const {botButton}=await import('../lib/telegram-core/bot-views.mjs');
 const button=await botButton(f.store,f.context,'Open public1','open',{id:String(id)});
 await handleBotUpdate(f.store,api,callback(button.callback_data,opened));assert.match(lastSend(api).payload.text,/ЗАЯВКА №1/);
 await handleBotUpdate(f.store,api,message('/reply 1'));assert.match(lastSend(api).payload.text,/заявки №1\./);assert(!lastSend(api).payload.text.includes('#23'));
 const {ownerCommands}=await import('../lib/telegram-core/bot-views.mjs');
 for(const command of ['open','history','reply'])assert(ownerCommands.find(c=>c.command===command).description.includes('/'+command+' номер'));
 for(const command of ['status','cancel'])assert(ownerCommands.find(c=>c.command===command).description.includes('JOB_ID'));
 await assert.rejects(handleBotUpdate(f.store,api,message('/open 23')),{code:'NOT_FOUND'});
});

test('R1 stale view receipt recovers via requests without exposing internal23 as public open23',async()=>{
 // Execute the maintained router branch; stub only authorized store/capability boundaries.
 const source=await readFile(new URL('../lib/telegram-core/bot-router.mjs',import.meta.url),'utf8');
 const imports=[...source.matchAll(/^import \{([^}]+)\} from [^\n]+;$/gm)].flatMap(m=>m[1].split(',').map(n=>n.trim()));
 const code=source.replace(/^import [^\n]+\n/gm,'').replace(/\bexport /g,'');
 const sent=[],context={owner_id:'9',session_id:'fixture-session',auth_generation:'1',token_generation:'1',binding_generation:'1',chat_id:'9'};
 const args={id:'23',view_receipt:'expired-view-for-public1'};
 const deps={randomUUID,enabled:()=>true,rateLimit:async()=>{},
  authRows:async()=>({owner:{user_id:'9',chat_id:'9',binding_generation:'1'},state:context,config:{token_generation:'1'}}),
  assertAuthorization:()=>context,
  readCapability:async()=>({action:'read',args}),
  acknowledgeRequestView:async(_store,_context,id,receipt)=>{assert.equal(id,'23');assert.equal(receipt.view_receipt,args.view_receipt);throw Object.assign(new Error('stale view'),{code:'FORBIDDEN'});},
  sendPersonal:async(_store,_api,_context,value)=>{sent.push(value);return {message_id:101};},
 };
 const router=new Function(...imports,code+'\nreturn handleBotUpdate;')(...imports.map(name=>deps[name]??(()=>assert.fail('Unexpected router dependency '+name))));
 const store={env:{},query:async sql=>{assert.equal(sql,'SELECT * FROM telegram_owner WHERE singleton');return {rows:[{user_id:'9',chat_id:'9'}]};},transaction:fn=>fn({query:()=>assert.fail('Recovery must not add database lookups')})};
 const api=apiFixture(),original={result:{message_id:100},payload:{text:'ЗАЯВКА №1'}};
 assert.equal(await router(store,api,callback('c_valid-read-capability',original)),'handled');
 assert.equal(sent.length,1);assert.match(sent[0],/\/requests/);assert.match(sent[0],/выберите нужную заявку, откройте её и подтвердите прочтение снова/);assert(!sent[0].includes('/open'));assert(!sent[0].includes('23'));
 assert.equal(args.id,'23','Signed callback identity stays internal');
});
