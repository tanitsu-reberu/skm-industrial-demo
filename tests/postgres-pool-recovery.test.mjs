import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { createPostgresPool } from '../lib/postgres-pool.mjs';
import { createTelegramStore } from '../lib/telegram-core/store.mjs';

const ready = Buffer.from('5200000008000000005a0000000549', 'hex');
const completed = Buffer.concat([Buffer.from('C'), Buffer.from([0,0,0,13]),
  Buffer.from('SELECT 0\0'), Buffer.from('5a0000000549','hex')]);

async function fixture(t, onQuery) {
  const sockets = new Set(); let connections = 0;
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('error',()=>{});
    socket.once('close',()=>sockets.delete(socket));
    const number = ++connections;
    socket.once('data',()=>{
      socket.write(ready);
      socket.on('data',data=>{if(data[0]===81)onQuery(socket,number,data.subarray(5).toString('utf8'));});
    });
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  const pool = createPostgresPool({connectionString:`postgresql://fixture@127.0.0.1:${server.address().port}/fixture`,
    connectionTimeoutMillis:1000, query_timeout:150});
  t.after(async()=>{for(const socket of sockets)socket.destroy();server.close();await pool.end();});
  return {pool,sockets,connections:()=>connections};
}

test('idle backend disconnect is handled and the next request reconnects',async t=>{
  const f=await fixture(t,socket=>socket.write(completed));
  await f.pool.query('SELECT 1');
  const idleError=once(f.pool,'error');
  for(const socket of f.sockets)socket.destroy();
  await idleError;
  await f.pool.query('SELECT 1');
  assert.equal(f.connections(),2);
});

test('disconnect while a client is borrowed between statements is handled and not reused',async t=>{
  const f=await fixture(t,socket=>socket.write(completed));
  const client=await f.pool.connect();
  await client.query('BEGIN');
  const disconnected=once(client,'error');
  for(const socket of f.sockets)socket.destroy();
  await disconnected;
  await assert.rejects(client.query('COMMIT'),/not queryable|closed|terminated|ended/i);
  client.release(true);
  await f.pool.query('SELECT 1');
  assert.equal(f.connections(),2);
});

test('a late response after transaction timeout cannot contaminate the next borrower',async t=>{
  const seen=[];
  const f=await fixture(t,(socket,number,sql)=>{
    seen.push([number,sql]);
    if(number===1&&sql.startsWith('UPDATE')){
      const late=setTimeout(()=>{if(!socket.destroyed)socket.write(completed);},400);
      late.unref();
    }else socket.write(completed);
  });
  const store=createTelegramStore({pool:f.pool});
  await assert.rejects(store.transaction(tx=>tx.query('UPDATE fixture SET value=1')),/Query read timeout/);
  await f.pool.query('SELECT unrelated_request');
  assert.equal(f.connections(),2,'failed transaction client must be destroyed');
  assert.equal(seen.find(([,sql])=>sql.startsWith('SELECT unrelated_request'))[0],2);
  assert.equal(seen.filter(([,sql])=>sql.startsWith('UPDATE')).length,1);
});

test('a lost query response is bounded, discarded and never automatically replayed',async t=>{
  let queries=0;
  const f=await fixture(t,(socket,number)=>{queries++;if(number>1)socket.write(completed);});
  await assert.rejects(f.pool.query('UPDATE fixture SET value=1'),/Query read timeout/);
  assert.equal(queries,1,'an uncertain write must not be replayed');
  await f.pool.query('SELECT 1');
  assert.equal(f.connections(),2);
  assert.equal(queries,2);
});

test('only the Timeweb loopback pools share the eight channel budget', async () => {
  const url = 'postgresql://skm_site@127.0.0.1:15432/skm_site?sslmode=disable';
  const web = createPostgresPool({host:'127.0.0.1',port:15432});
  const bot = createTelegramStore({env:{POSTGRES_URL:url}});
  const consoleStore = createTelegramStore({env:{POSTGRES_URL:url}});
  const other = createPostgresPool({host:'127.0.0.1',port:5432,max:12});
  const offsite = createPostgresPool({host:'example.invalid',port:15432,max:7});
  const smaller = createPostgresPool({host:'127.0.0.1',port:15432,max:1});
  const socket = createPostgresPool({connectionString:'/var/run/postgresql skm_site',max:6});
  const local = createPostgresPool({connectionString:url+'&host=/var/run/postgresql',max:5});
  try {
    assert.equal(web.options.max, 4);
    assert.equal(bot.pool.options.max, 2);
    assert.equal(consoleStore.pool.options.max, 2);
    assert.equal(other.options.max, 12);
    assert.equal(offsite.options.max, 7);
    assert.equal(smaller.options.max, 1);
    assert.equal(socket.options.max, 6);
    assert.equal(local.options.max, 5);
  } finally {
    await Promise.all([web.end(),bot.close(),consoleStore.close(),other.end(),offsite.end(),smaller.end(),
      socket.end(),local.end()]);
  }
});
