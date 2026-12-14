import test from 'node:test';
import assert from 'node:assert/strict';
import { restartDelay } from '../lib/telegram-core/worker.mjs';

test('Telegram supervisor keeps exponential backoff without a five-minute recovery pause',()=>{
  const now=1_000_000;
  for(const [count,expected] of [[1,1000],[2,2000],[3,4000],[4,8000],[5,16000],[6,32000],[7,60000],[20,60000]]){
    assert.equal(restartDelay(Array(count).fill(now-1),now,()=>0.5),expected);
  }
});

test('Telegram supervisor jitter never exceeds one minute and old crashes expire',()=>{
  const now=1_000_000;
  for(const random of [0,0.5,1]){
    for(let count=1;count<25;count++){
      const delay=restartDelay(Array(count).fill(now-1),now,()=>random);
      assert(delay>=800&&delay<=60000);
    }
  }
  assert.equal(restartDelay([now-600001,now-600000,now-1],now,()=>0.5),1000);
});
