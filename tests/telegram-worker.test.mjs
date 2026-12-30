import {encryptToken} from '../lib/telegram-core/crypto.mjs';import {syntheticToken} from './telegram-fixture.mjs';
import {claimNotifications,dispatchNotification} from '../lib/telegram-core/notifications.mjs';
import {spawn} from 'node:child_process';import {once} from 'node:events';import {stopOptionalWorker} from '../lib/telegram-core/worker.mjs';
import {readFile} from 'node:fs/promises';import {createBotApi} from '../lib/telegram-core/bot-api.mjs';import {generateEgressIdentity} from '../lib/telegram-core/ssh-identity.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {fixture} from './telegram-fixture.mjs';
import {runTelegramWorker,workerMode} from '../lib/telegram-core/worker.mjs';
import {BotApiError} from '../lib/telegram-core/bot-api.mjs';
import {publishOwnerStickers,acceptedStickers,stickerSetName} from '../lib/telegram-core/bot-views.mjs';
import {logoutTelegram} from '../lib/telegram-core/auth.mjs';

test('replacement worker waits for the old leader instead of exiting into supervisor backoff',async t=>{
 const f=await fixture(t);if(!f)return;
 const old=await f.pool.connect();await old.query('SELECT pg_advisory_lock(57065081)');
 let released=false,factories=0;const controller=new AbortController();
 t.after(()=>{if(!released)old.release(true);});
 await runTelegramWorker(f.store,{signal:controller.signal,sleep:async()=>{
  assert.equal(released,false);released=true;await old.query('SELECT pg_advisory_unlock(57065081)');old.release();
 },apiFactory:async()=>{factories++;controller.abort();return {close(){},async call(){throw new Error('Already aborted');}};}});
 assert.equal(released,true);assert.equal(factories,1);
});

test('leader sets bounded private-session timeouts; expired idle advisory holder cannot strand a replacement',async t=>{
 const f=await fixture(t);if(!f)return;
 const stale=await f.pool.connect();const oldPid=stale.processID;
 const ended=new Promise(resolve=>stale.once('end',resolve));stale.on('error',()=>{});
 // Leave time for the replacement's setup queries even through an isolated
 // SSH fixture. At 150 ms the old holder could expire before the first try.
 await stale.query("SET idle_session_timeout='3s'; SELECT pg_advisory_lock(57065081)");

 let leader,waits=0,started=false;const controller=new AbortController();
 const store={...f.store,pool:{async connect(){leader=await f.pool.connect();return leader;}}};
 try{await runTelegramWorker(store,{signal:controller.signal,sleep:async()=>{
  assert.ok(++waits<180);await new Promise(resolve=>setTimeout(resolve,50));
 },apiFactory:async()=>{
  started=true;
  assert.equal((await leader.query('SHOW idle_session_timeout')).rows[0].idle_session_timeout,'55s');
  assert.equal((await leader.query('SHOW statement_timeout')).rows[0].statement_timeout,'5s');
  controller.abort();return {close(){},async call(){throw new Error('Already aborted');}};
 }});
 assert.equal(started,true);assert.ok(waits>0);
 await Promise.race([ended,new Promise((_,reject)=>setTimeout(()=>reject(new Error('Stale connection did not close')),2000))]);
 assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM pg_stat_activity WHERE pid=$1',[oldPid])).rows[0].n,0);
 }finally{stale.release(true);}
});
test('disabled worker calls no API, async API factory closes once on abort and401',async t=>{
 for(const mode of ['disabled','abort','invalid']){
  const f=await fixture(t,{active:mode!=='disabled'});if(!f)return;
  const controller=new AbortController();let factories=0,closes=0,calls=0;
  await runTelegramWorker(f.store,{signal:controller.signal,sleep:async()=>controller.abort(),apiFactory:async()=>{
   factories++;return {close(){closes++;},async call(){calls++;if(mode==='invalid')throw new BotApiError('TELEGRAM_TOKEN_INVALID');controller.abort();return [];}};
  }});
  assert.equal(factories,mode==='disabled'?0:1);assert.equal(calls,mode==='disabled'?0:1);assert.equal(closes,mode==='disabled'?0:1);
  const lease=(await f.pool.query('SELECT lease_until FROM telegram_worker_state')).rows[0];assert.equal(lease.lease_until,null);
  if(mode==='invalid')assert.equal((await workerMode(f.store)).mode,'disabled');
 }
});
test('owner sticker publishing uses six approved animated assets and rechecks auth before create',async t=>{
 const f=await fixture(t);if(!f)return;const calls=[];
 let createdPack=false;const api={async call(method,payload){calls.push([method,payload]);if(method==='getStickerSet'){if(!createdPack)throw new BotApiError('TELEGRAM_STICKER_SET_NOT_FOUND');return {name:payload.name,sticker_type:'custom_emoji',stickers:acceptedStickers.map(([,emoji],index)=>({is_animated:true,file_id:'fixture_animated_'+index,custom_emoji_id:String(100000+index),emoji}))};}if(method==='createNewStickerSet')createdPack=true;return true;}};
 const result=await publishOwnerStickers(f.store,api,f.context);assert.ok(result.url.startsWith('https://t.me/addemoji/'));
 const create=calls.find(([method])=>method==='createNewStickerSet')[1];assert.equal(create.stickers.length,6);assert.ok(create.name.endsWith('_by_synthetic_skm_bot'));
 assert.equal(create.stickers[5].sticker,'attach://sticker5');assert.ok(create.stickers.every(item=>item.format==='animated'));assert.equal(acceptedStickers.length,6);
 assert.ok(stickerSetName('a'.repeat(36),'a'.repeat(32)).length<=64);
 let created=false;
 await assert.rejects(publishOwnerStickers(f.store,{async call(method){if(method==='getStickerSet'){await logoutTelegram(f.store,f.context);return null;}created=true;}},f.context),{code:'AUTH_EXPIRED'});
 assert.equal(created,false);
});

test('late async worker factory after abort is closed before any external call',async t=>{
 const f=await fixture(t);if(!f)return;const controller=new AbortController();let calls=0,closes=0;
 await runTelegramWorker(f.store,{signal:controller.signal,apiFactory:async()=>{
  await Promise.resolve();controller.abort();return {async call(){calls++;return[];},close(){closes++;}};
 }});assert.equal(calls,0);assert.equal(closes,1);
});

test('actual selected BotApi recovers transient identity read, routes every method and owns cleanup',async t=>{
 const f=await fixture(t);if(!f)return;
 await f.pool.query(await readFile(new URL('../migrations/005-telegram-egress.sql',import.meta.url),'utf8'));
 const config=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];
 const identity=generateEgressIdentity(f.env,{installationId:config.installation_id,generation:'1'});
 await f.pool.query("INSERT INTO telegram_egress_identities(installation_id,generation,envelope,public_key,fingerprint,state) VALUES($1,1,$2,$3,$4,'active')",[config.installation_id,identity.envelope,identity.public_key,identity.fingerprint]);
 await f.pool.query("UPDATE telegram_config SET egress_mode='ssh-nl',egress_generation=1,egress_ready=true");
 const selected=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];let fail=true,closes=0,key,methods=[];
 const store={...f.store,query:async(sql,args)=>{if(fail){fail=false;throw new Error('synthetic transient PG read');}return f.store.query(sql,args);}};
 const api=createBotApi(store,selected,{egressTransportFactory:async({privateKey})=>{
  key=privateKey;const transport=async({url})=>{assert.equal(url.origin,'https://api.telegram.org');methods.push(url.pathname.split('/').at(-1));return {ok:true,result:{synthetic:true}};};
  transport.close=()=>{closes++;};return transport;
 }});
 await assert.rejects(api.call('getMe',{}));
 for(const method of ['getMe','getUpdates','sendMessage','deleteMessage','createNewStickerSet','getStickerSet'])await api.call(method,{});
 assert.equal(methods.length,6);api.close();api.close();assert.equal(closes,1);assert.ok(key.every(byte=>byte===0));
 await assert.rejects(api.call('getMe',{}));assert.equal(methods.length,6);
 let releaseFactory,started;const factoryStarted=new Promise(resolve=>{started=resolve;});let lateCloses=0,lateCalls=0;
 const late=createBotApi(f.store,selected,{egressTransportFactory:async()=>{
  started();await new Promise(resolve=>{releaseFactory=resolve;});
  const chosen=async()=>{lateCalls++;return {ok:true,result:{}};};chosen.close=()=>{lateCloses++;};return chosen;
 }});
 const pending=late.call('getMe',{});await factoryStarted;late.close();releaseFactory();await assert.rejects(pending);assert.equal(lateCalls,0);assert.equal(lateCloses,1);
});

test('finite native optional child ignoring TERM is killed and awaited before shutdown completes',{skip:process.platform==='win32'&&'SIGTERM-ignore behavior is verified in Linux fixture',timeout:3000},async t=>{
 const child=spawn(process.execPath,['-e',"process.on('SIGTERM',()=>{});process.stdout.write('ready');setInterval(()=>{},1000);"],{env:{},stdio:['ignore','pipe','ignore']});
 t.after(()=>{if(child.exitCode===null&&!child.signalCode)child.kill('SIGKILL');});
 await once(child.stdout,'data');const start=Date.now();
 const result=await stopOptionalWorker(child,{graceMs:40,killWaitMs:1000});assert.equal(result.exited,true);assert.equal(result.forced,true);assert.equal(child.signalCode,'SIGKILL');assert.ok(Date.now()-start<2000);
});

test('new leader reclaims expired notification claim and manual-Sent event renders immutable observed answer',async t=>{
 const f=await fixture(t);if(!f)return;const id=await f.contact();
 await f.pool.query("UPDATE telegram_worker_state SET fence=7,lease_until=clock_timestamp()+interval '1 minute'");
 const first=await claimNotifications(f.store,'7');assert.ok(first.length);
 await f.pool.query("UPDATE telegram_outbox SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[first[0].id]);
 await f.pool.query("UPDATE telegram_worker_state SET fence=8,lease_until=clock_timestamp()+interval '1 minute'");
 const recovered=await claimNotifications(f.store,'8');assert.equal(recovered[0].id,first[0].id);assert.equal(String(recovered[0].fence),'8');assert.notEqual(recovered[0].claim_id,first[0].claim_id);
 await f.pool.query("SELECT skm_mail_observe('i@ooo-skmoscow.ru','Sent',1,1,'<manual1@fixture.invalid>','digest1','sent_observed',$1,'First exact answer','<skm-contact-1@service-skm.ru>','outbound')",[id]);
 const event=(await claimNotifications(f.store,'8')).find(row=>row.event_type==='answered');assert.ok(event.observed_message_id);
 await f.pool.query("SELECT skm_mail_observe('i@ooo-skmoscow.ru','Sent',1,2,'<manual2@fixture.invalid>','digest2','sent_observed',$1,'Later unrelated answer','<skm-contact-1@service-skm.ru>','outbound')",[id]);
 const sent=[];await dispatchNotification(f.store,{async call(method,payload){sent.push(payload.text);return {message_id:123};}},event,'8');
 assert.match(sent.join('\n'),/Имя: Synthetic/);assert.match(sent.join('\n'),/Почта: client@fixture.invalid/);assert.match(sent.join('\n'),/Ответ:/);assert.ok(sent.join('\n').includes('First exact answer'));assert.ok(!sent.join('\n').includes('Later unrelated answer'));
 assert.equal((await f.pool.query('SELECT read_through_seq FROM contact_conversations WHERE contact_id=$1',[id])).rows[0].read_through_seq,'0');
});

test('natural24h expiry schedules and attempts personal cleanup, never another bots coincident message ID',async t=>{
 const f=await fixture(t);if(!f)return;
 await f.pool.query("INSERT INTO telegram_remote_messages(bot_id,chat_id,message_id,session_id,auth_generation,personal) VALUES(123456,9,10,$1,1,true),(999,9,10,$1,1,true)",[f.context.session_id]);
 await f.pool.query("UPDATE telegram_auth_state SET expires_at=clock_timestamp()-interval '1 second'");
 const controller=new AbortController(),deleted=[];
 await runTelegramWorker(f.store,{signal:controller.signal,apiFactory:()=>({close(){},async call(method,payload){
  if(method==='getUpdates')return[];
  if(method==='deleteMessage'){deleted.push(payload.message_id);controller.abort();return true;}return true;
 }})});
 assert.deepEqual(deleted,['10']);
 const remaining=(await f.pool.query('SELECT bot_id FROM telegram_remote_messages')).rows;assert.deepEqual(remaining.map(r=>String(r.bot_id)),['999']);
});

test('temporary delete failure remains queued with backoff and succeeds on a later bounded attempt',async t=>{
 const f=await fixture(t);if(!f)return;
 await f.pool.query('INSERT INTO telegram_remote_messages(bot_id,chat_id,message_id,session_id,auth_generation,personal,cleanup_pending) VALUES(123456,9,20,$1,1,true,true)',[f.context.session_id]);
 const controller=new AbortController();let polls=0,deletes=0;
 await runTelegramWorker(f.store,{signal:controller.signal,apiFactory:()=>({close(){},async call(method){
  if(method==='getUpdates'){
   if(++polls===2){
    const row=(await f.pool.query('SELECT * FROM telegram_remote_messages WHERE message_id=20')).rows[0];assert.equal(row.cleanup_attempts,1);assert.equal(row.cleanup_error,'TRANSIENT_FAILURE');assert.equal(row.cleanup_terminal,false);assert.ok(new Date(row.cleanup_next_at)>new Date());
    await f.pool.query('UPDATE telegram_remote_messages SET cleanup_next_at=clock_timestamp() WHERE message_id=20');
   }return[];
  }
  if(method==='deleteMessage'){if(++deletes===1)throw new BotApiError('TELEGRAM_UNAVAILABLE');controller.abort();return true;}return true;
 }})});
 assert.equal(deletes,2);assert.equal((await f.pool.query('SELECT * FROM telegram_remote_messages')).rowCount,0);
});
test('old API401 cannot disable an already committed new encrypted token generation',async t=>{
 const f=await fixture(t);if(!f)return;const controller=new AbortController();let closes=0;
 const config=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];const envelope=encryptToken(f.env,syntheticToken,config.installation_id,'2');
 await runTelegramWorker(f.store,{signal:controller.signal,sleep:async()=>controller.abort(),apiFactory:()=>({close(){closes++;},async call(){
  await f.pool.query('UPDATE telegram_config SET envelope=$1,token_generation=2,config_generation=1,verified=true,enabled=true',[envelope]);throw new BotApiError('TELEGRAM_TOKEN_INVALID');
 }})});
 const current=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];assert.equal(current.verified,true);assert.equal(current.enabled,true);assert.equal(current.token_generation,'2');assert.equal(closes,1);
});

test('a failed long poll recovers with a bounded wait, checks updates before sending and drains a queued lead once',{timeout:14000},async t=>{
 const f=await fixture(t);if(!f)return;
 const id=await f.contact();
 const controller=new AbortController(),polls=[],delays=[],sent=[],pending=[],phases=[];
 t.after(()=>controller.abort());
 await runTelegramWorker(f.store,{signal:controller.signal,sleep:async delay=>{
  delays.push(delay);
  const event=(await f.pool.query('SELECT state,attempts FROM telegram_outbox WHERE contact_id=$1',[id])).rows[0];
  pending.push([event?.state,Number(event?.attempts)]);
  if(delays.length>3)controller.abort();
 },apiFactory:()=>({close(){},async call(method,payload){
  if(method==='getUpdates'){
   polls.push(payload.timeout);
   phases.push((await f.pool.query('SELECT degraded_code FROM telegram_worker_state WHERE singleton')).rows[0].degraded_code);
   if(polls.length===1)throw new BotApiError('TELEGRAM_UNAVAILABLE',null,'API_TIMEOUT');
   if(polls.length===2)throw new BotApiError('TELEGRAM_UNAVAILABLE',null,'TRANSPORT_UNAVAILABLE');
   if(polls.length>=5){controller.abort();throw new Error('test complete');}
   return [];
  }
  if(method==='sendMessage'){sent.push(polls.length);return {message_id:77,chat:{id:9}};}
  return true;
 }})});
 assert.deepEqual(pending,[['pending',0],['pending',0]]);
 assert.deepEqual(delays,[2000,4000]);
 assert.deepEqual(sent,[3]);
 assert.deepEqual(phases,[null,'API_TIMEOUT','TRANSPORT_UNAVAILABLE',null,null]);
 assert.deepEqual(polls,[25,3,3,10,25]);
 const result=(await f.pool.query('SELECT state,attempts FROM telegram_outbox WHERE contact_id=$1',[id])).rows;
 assert.deepEqual(result.map(e=>[e.state,Number(e.attempts)]),[['done',1]]);
});

test('retry-after and competing pollers retain the ordinary read window and do not release notifications',{timeout:14000},async t=>{
 const f=await fixture(t);if(!f)return;
 const id=await f.contact();
 const controller=new AbortController(),delays=[],polls=[],sent=[];
 t.after(()=>controller.abort());
 await runTelegramWorker(f.store,{signal:controller.signal,sleep:async delay=>{
  delays.push(delay);if(delays.length>2)controller.abort();
 },apiFactory:()=>({close(){},async call(method,payload){
  if(method==='getUpdates'){
   polls.push(payload.timeout);
   if(polls.length===1)throw new BotApiError('TELEGRAM_RATE_LIMITED',75);
   if(polls.length===2)throw new BotApiError('TELEGRAM_UNAVAILABLE',null,'POLL_CONFLICT');
   controller.abort();throw new Error('test complete');
  }
  if(method==='sendMessage')sent.push(true);
  return true;
 }})});
 assert.deepEqual(polls,[25,25,25]);
 assert.deepEqual(delays,[75000,4000]);
 assert.deepEqual(sent,[]);
 const result=(await f.pool.query('SELECT state,attempts FROM telegram_outbox WHERE contact_id=$1',[id])).rows;
 assert.deepEqual(result.map(e=>[e.state,Number(e.attempts)]),[['pending',0]]);
});

test('a logout read on recovery takes effect before a pending lead is delivered',{timeout:14000},async t=>{
 const f=await fixture(t);if(!f)return;
 const id=await f.contact();
 const controller=new AbortController(),sent=[],polls=[],delays=[];
 t.after(()=>controller.abort());
 await runTelegramWorker(f.store,{signal:controller.signal,sleep:async delay=>{
  delays.push(delay);if(delays.length>1)controller.abort();
 },apiFactory:()=>({close(){},async call(method,payload){
  if(method==='getUpdates'){
   polls.push([payload.timeout,payload.offset]);
   if(polls.length===1)throw new BotApiError('TELEGRAM_UNAVAILABLE',null,'API_TIMEOUT');
   if(polls.length===2)return [{update_id:111,message:{message_id:12,from:{id:9},chat:{id:9,type:'private'},text:'/logout'}}];
   controller.abort();throw new Error('test complete');
  }
  if(method==='sendMessage'){
   sent.push(payload.text);
   return {message_id:80+sent.length,chat:{id:9}};
  }
  return true;
 }})});
 assert.deepEqual(delays,[2000]);
 assert.deepEqual(polls.map(row=>row[0]),[25,3,10]);
 assert.equal(polls[2][1],112);
 assert.equal(sent.length,2);
 assert.match(sent[0],/завершён/);
 assert.match(sent[1],/\/login/);
 assert.doesNotMatch(sent[1],/Synthetic|@fixture|70000000000/);
 const result=(await f.pool.query('SELECT state,attempts FROM telegram_outbox WHERE contact_id=$1',[id])).rows;
 assert.deepEqual(result.map(e=>[e.state,Number(e.attempts)]),[['done',1]]);
});
