import {getMiniSession} from '../lib/telegram-core/identity.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {fixture} from './telegram-fixture.mjs';
import {applyRestoreContainment,exportSecurityCheckpoint,runTelegramMaintenance} from '../lib/telegram-core/maintenance.mjs';
test('restore without checkpoint quarantines72h and cleanup cannot erase locks',async t=>{
 const f=await fixture(t);if(!f)return;
 await f.pool.query("UPDATE telegram_auth_state SET locked_until=clock_timestamp()+interval '80 hours'");
 const checkpoint=await exportSecurityCheckpoint(f.store);
 const result=await applyRestoreContainment(f.store);assert.equal(result.quarantined,true);
 const state=(await f.pool.query('SELECT * FROM telegram_auth_state')).rows[0];assert.equal(state.session_id,null);assert.equal(new Date(state.locked_until).toISOString(),checkpoint.locked_until);
 await runTelegramMaintenance(f.store);assert.equal(new Date((await f.pool.query('SELECT locked_until FROM telegram_auth_state')).rows[0].locked_until).toISOString(),checkpoint.locked_until);
 assert.equal((await f.pool.query('SELECT enabled FROM telegram_config')).rows[0].enabled,false);
});

test('valid trusted checkpoint with no lock does not invent quarantine; malformed checkpoint fails closed',async t=>{
 const f=await fixture(t);if(!f)return;const checkpoint=await exportSecurityCheckpoint(f.store);
 assert.equal(checkpoint.locked_until,null);assert.equal((await applyRestoreContainment(f.store,checkpoint)).quarantined,false);
 assert.equal((await f.pool.query('SELECT locked_until FROM telegram_auth_state')).rows[0].locked_until,null);
 const result=await applyRestoreContainment(f.store,{...checkpoint,locked_until:'not-a-timestamp'});assert.equal(result.quarantined,true);
 assert.ok(+new Date((await f.pool.query('SELECT locked_until FROM telegram_auth_state')).rows[0].locked_until)>Date.now()+71*3600000);
});

test('detected clock freeze survives rejected business rollback and remains visible to another store transaction',async t=>{
 const f=await fixture(t);if(!f)return;
 const injected={...f.store,transaction:fn=>f.store.transaction(tx=>{tx.observeDbTime=()=>true;return fn(tx);})};
 await assert.rejects(getMiniSession(injected,f.context),{code:'UNAVAILABLE'});
 assert.equal((await f.pool.query('SELECT time_frozen FROM telegram_auth_state')).rows[0].time_frozen,true);
 await assert.rejects(getMiniSession(f.store,f.context),{code:'UNAVAILABLE'});
});
