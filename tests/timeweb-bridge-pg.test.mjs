import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer, createConnection } from 'node:net';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import ssh2 from 'ssh2';
import { fixture } from './telegram-fixture.mjs';
import { createTelegramStore } from '../lib/telegram-core/store.mjs';
import { runTelegramWorker } from '../lib/telegram-core/worker.mjs';

// Real ssh2 channels, temporary host keys and the same disposable Postgres as
// the worker tests. Neither hop accepts an arbitrary forwarding destination.
async function localBridge(port) {
  const keys = () => ssh2.utils.generateKeyPairSync('ed25519');
  const jumpKey = keys(), homeKey = keys(), client = keys();
  const pub = ssh2.utils.parseKey(client.public);
  const pin = key => 'SHA256:' + createHash('sha256')
    .update(ssh2.utils.parseKey(key.public).getPublicSSH()).digest('base64url');
  const login = (connection,user,ready) => {
    connection.on('authentication',ctx => {
      if (ctx.username !== user || ctx.method !== 'publickey' ||
          !ctx.key.data.equals(pub.getPublicSSH()) ||
          (ctx.signature && pub.verify(ctx.blob,ctx.signature)!==true)) return ctx.reject();
      ctx.accept();
    });
    connection.on('ready',ready);
  };
  const stats = {active:0,peak:0,refused:0,homes:0};
  const home = new ssh2.Server({hostKeys:[homeKey.private]},conn => {
    stats.homes++;
    login(conn,'skm-site-db',() => conn.on('session',(start,reject) => {
      if (stats.active >= 10) { stats.refused++; reject(); return; }
      start().on('exec',(allow,deny,info) => {
        if (info.command !== 'postgresql') return deny();
        const channel = allow();
        stats.peak = Math.max(stats.peak,++stats.active);
        const socket = createConnection({host:'127.0.0.1',port});
        channel.once('close',() => { stats.active--; socket.destroy(); });
        socket.on('error',() => channel.destroy());
        channel.on('error',() => socket.destroy());
        socket.once('close',() => channel.destroy());
        socket.pipe(channel).pipe(socket);
      });
    }));
  });
  const jump = new ssh2.Server({hostKeys:[jumpKey.private]},conn => {
    login(conn,'skm-admin-jump',() => conn.on('tcpip',(allow,deny,info) => {
      if (info.destIP !== '127.0.0.1' || info.destPort !== 22220) return deny();
      home.injectSocket(allow());
    }));
  });
  jump.listen(0,'127.0.0.1');
  await once(jump,'listening');
  const identity = Buffer.from(client.private).toString('base64');
  const env = {
    SKM_DB_JUMP_HOST:'127.0.0.1',SKM_DB_JUMP_PORT:String(jump.address().port),
    SKM_DB_JUMP_KEY_BASE64:identity,SKM_DB_HOME_KEY_BASE64:identity,
    SKM_DB_JUMP_FINGERPRINT:pin(jumpKey),SKM_DB_HOME_FINGERPRINT:pin(homeKey),
  };
  const source = (await readFile(new URL('../scripts/timeweb-db-bridge.mjs',import.meta.url),'utf8'))
    .replace(/^import .*$/gm,'').replace('export async function','async function')
    .replace('listen(15432,','listen(0,');
  try {
    const start = new Function('ssh2','createHash','createServer','process',
      source+';return startDatabaseBridge;')(ssh2,createHash,createServer,{env});
    const server = await start();
    return {port:server.address().port,stats,async close(){
      await new Promise(resolve => server.close(resolve));
      await new Promise(resolve => jump.close(resolve));
    }};
  } catch (error) {
    jump.close();
    throw error;
  }
}

test('two SSH hops and a saturated web burst leave the bot lease and single delivery intact',
  {timeout:30000}, async t => {
  const f = await fixture(t);
  if (!f) return;
  const url = new URL(f.pool.options.connectionString);
  assert.match(url.pathname,/^\/tg_test_[0-9a-f]+$/);
  assert.equal(url.searchParams.has('host'),false);
  assert.equal(url.searchParams.has('port'),false);
  assert.ok(Number(url.port)>0);
  const bridge = await localBridge(Number(url.port));
  url.port = String(bridge.port);
  url.hostname = '127.0.0.1';
  const options = {connectionString:url.href,connectionTimeoutMillis:5000,query_timeout:6000};
  const pool = new pg.Pool({...options,max:2});
  const store = createTelegramStore({pool,env:f.env});
  const stop = new AbortController();
  const ids = [], replies = [];
  let polls = 0, failed = false;
  try {
    const contact = await f.contact();
    await runTelegramWorker(store,{
      signal:stop.signal,
      sleep:async () => {stop.abort(); failed = true;},
      apiFactory:()=>({close(){},async call(method){
        if (method === 'getUpdates') {
          if (++polls <= 2) {
            const wave = Array.from({length:28},async (_,i) => {
              const c = new pg.Client(options);
              try {
                await c.connect();
                const result = await c.query('SELECT $1::integer AS id, pg_sleep(0.01)',[i]);
                return result.rows[0].id;
              } finally { await c.end(); }
            });
            const results = await Promise.allSettled(wave);
            replies.push(results.map(x => x.status === 'fulfilled' ? x.value : 'failed'));
          } else stop.abort();
          return [];
        }
        if (method === 'sendMessage') {
          ids.push(111);
          return {message_id:111,chat:{id:9}};
        }
        return true;
      }}),
    });
    assert.ok(!failed);
    const batch = Array.from({length:28},(_,i)=>i);
    assert.deepEqual(replies,[batch,batch]);
    assert.deepEqual(ids,[111]);
    assert.deepEqual((await f.pool.query('SELECT state,attempts FROM telegram_outbox WHERE contact_id=$1',[contact])).rows,
      [{state:'done',attempts:1}]);
    assert.equal(bridge.stats.homes,1);
    assert.equal(bridge.stats.refused,0);
    assert.equal(bridge.stats.peak,8);
  } finally {
    stop.abort();
    await pool.end();
    await bridge.close();
  }
});
