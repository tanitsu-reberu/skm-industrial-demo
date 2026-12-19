import test from 'node:test';
import assert from 'node:assert/strict';
import { workerFailure,workerRetryDelay } from '../lib/telegram-core/worker-failure.mjs';

test('normal worker recovery never waits four minutes; Telegram rate limits remain mandatory',()=>{
  for(let n=1;n<40;n++)assert(workerRetryDelay(n)<=15000);
  assert.equal(workerRetryDelay(1),2000);
  assert.equal(workerRetryDelay(20,120),120000);
});
test('diagnostics distinguish DB loss, SQL rejection and Telegram failures without disclosing raw values',()=>{
  assert.equal(workerFailure(new Error('Connection terminated unexpectedly'),'configuration'),'DATABASE_UNAVAILABLE');
  assert.equal(workerFailure({code:'42703'},'cleanup'),'DATABASE_REJECTED');
  assert.equal(workerFailure({code:'TELEGRAM_UNAVAILABLE',reason:'POLL_CONFLICT'},'poll'),'POLL_CONFLICT');
  assert.equal(workerFailure({code:'TELEGRAM_UNAVAILABLE',reason:'secret-token'},'poll'),'TRANSPORT_UNAVAILABLE');
  assert.equal(workerFailure({message:'secret-token'},'cleanup'),'WORKER_STEP_FAILED');
});
