import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { createBotApi } from '../lib/telegram-core/bot-api.mjs';
import { encryptToken } from '../lib/telegram-core/crypto.mjs';

function fixture(transport){
  const env={SKM_TELEGRAM_ROOT_KEY:randomBytes(32).toString('base64url'),SKM_TELEGRAM_ROOT_QUALIFIED:'true'};
  const config={installation_id:randomUUID(),token_generation:'1'};
  config.envelope=encryptToken(env,'123456:synthetic_token_only_abcdefghijklmnopqrstuvwxyz',config.installation_id,'1');
  return createBotApi({env},config,{transport});
}

test('cold connection exceeding ten seconds can finish once within its absolute API deadline',{timeout:14000},async t=>{
  let calls=0;
  const api=fixture(async({signal,timeout})=>{
    calls++;assert.equal(timeout,25000);
    await new Promise((resolve,reject)=>{
      const done=()=>{signal.removeEventListener('abort',cancel);resolve();};
      const timer=setTimeout(done,10500);
      const cancel=()=>{clearTimeout(timer);reject(new Error('aborted'));};
      signal.addEventListener('abort',cancel,{once:true});
    });
    return {ok:true,result:{id:123456}};
  });
  t.after(()=>api.close());
  assert.equal((await api.call('getMe',{})).id,123456);assert.equal(calls,1);
});

test('a failed send is surfaced once without automatically replaying a message',async t=>{
  let calls=0;
  const api=fixture(async()=>{calls++;throw new Error('synthetic lost response');});
  t.after(()=>api.close());
  await assert.rejects(api.call('sendMessage',{chat_id:9,text:'Synthetic'}),{code:'TELEGRAM_UNAVAILABLE'});
  assert.equal(calls,1);
});

test('poll conflicts are distinguished without exposing Telegram response descriptions',async t=>{
  const api=fixture(async()=>({ok:false,error_code:409,description:'synthetic secret which must never be logged'}));
  t.after(()=>api.close());
  await assert.rejects(api.call('getUpdates',{}),error=>error.code==='TELEGRAM_UNAVAILABLE'&&error.reason==='POLL_CONFLICT'&&!error.message.includes('secret'));
});
