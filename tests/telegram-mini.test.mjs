import test from 'node:test';import assert from 'node:assert/strict';import {createHmac,randomBytes} from 'node:crypto';
import {fixture,syntheticToken} from './telegram-fixture.mjs';
import {validateInitData,reserveMiniLaunch,exchangeMiniLaunch,contextFromBearer} from '../lib/telegram-core/identity.mjs';
import {logoutTelegram} from '../lib/telegram-core/auth.mjs';
function proof(fields={}){
 const values={auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:9,first_name:'Synthetic'}),signature:'signed auxiliary field',...fields};
 const check=Object.entries(values).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>k+'='+v).join('\n');
 const key=createHmac('sha256','WebAppData').update(syntheticToken).digest();const hash=createHmac('sha256',key).update(check).digest('hex');return new URLSearchParams({...values,hash}).toString();
}
test('official signed values include signature; duplicate/malformed/future proofs rejected',()=>{
 const raw=proof();assert.equal(validateInitData(raw,syntheticToken).user_id,'9');
 assert.throws(()=>validateInitData(raw+'&user=%7B%7D',syntheticToken));assert.throws(()=>validateInitData(raw.replace('signature=','signature=%zz'),syntheticToken));
 assert.throws(()=>validateInitData(proof({auth_date:String(Math.floor(Date.now()/1000)+31)}),syntheticToken));
});
test('realPG launch/exchange identical recovery, nonce conflict, exact shared expiry and revoke',async t=>{
 const f=await fixture(t);if(!f)return;const initData=proof(),client_nonce=randomBytes(32).toString('base64url');
 const launch=await reserveMiniLaunch(f.store,{initData,client_nonce});assert.deepEqual(await reserveMiniLaunch(f.store,{initData,client_nonce}),launch);
 await assert.rejects(reserveMiniLaunch(f.store,{initData,client_nonce:randomBytes(32).toString('base64url')}),{code:'CONFLICT'});
 const exchange=await exchangeMiniLaunch(f.store,{initData,client_nonce,...launch});assert.deepEqual(await exchangeMiniLaunch(f.store,{initData,client_nonce,...launch}),exchange);
 const context=await contextFromBearer(f.store,exchange.bearer);assert.equal(exchange.auth_expires_at,new Date((await f.pool.query('SELECT expires_at FROM telegram_auth_state')).rows[0].expires_at).toISOString());
 await logoutTelegram(f.store,context);await assert.rejects(contextFromBearer(f.store,exchange.bearer),{code:'AUTH_REQUIRED'});
 assert.deepEqual(await logoutTelegram(f.store,await contextFromBearer(f.store,exchange.bearer,true)),{revoked:true});
 await assert.rejects(exchangeMiniLaunch(f.store,{initData,client_nonce,...launch}));
});
