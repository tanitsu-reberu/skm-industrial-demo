import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { PassThrough } from 'node:stream';
import { createConnection, createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const source = (await readFile(new URL('../scripts/timeweb-db-bridge.mjs', import.meta.url), 'utf8'))
  .replace(/^import .*$/gm, '')
  .replace('export async function', 'async function')
  .replace('listen(15432,', 'listen(0,');

for (const fault of ['channel-open', 'error', 'end', 'exec-silent', 'exec-late']) {
  test(`database bridge replaces unusable SSH session after ${fault}`, { timeout: 3000 }, async t => {
    const homes = [];
    const channels = new Set();
    const lateChannels = [];
    class Client extends EventEmitter {
      connect(options) {
        this.home = !!options.sock;
        if (this.home) homes.push(this);
        queueMicrotask(() => this.emit('ready'));
      }
      forwardOut(_address, _port, _host, _target, callback) {
        const channel = new PassThrough();
        channels.add(channel);
        callback(null, channel);
      }
      exec(_command, callback) {
        if (homes.indexOf(this) === 0 && fault === 'exec-silent') return;
        if (homes.indexOf(this) === 0 && fault === 'exec-late') {
          const late = new PassThrough();late.stderr=new PassThrough();channels.add(late);
          lateChannels.push(late);
          setTimeout(()=>callback(null,late),80);
          return;
        }
        if (homes.indexOf(this) === 0 && fault === 'channel-open') {
          callback(new Error('synthetic SSH channel open failure'));
          return;
        }
        const channel = new PassThrough();
        channel.stderr = new PassThrough();
        channels.add(channel);
        callback(null, channel);
      }
      end() {
        if (this.closed) return;
        this.closed = true;
        this.emit('close');
      }
    }
    const env = {
      SKM_DB_JUMP_HOST: 'fixture.invalid',
      SKM_DB_JUMP_KEY_BASE64: Buffer.from('synthetic-jump').toString('base64'),
      SKM_DB_HOME_KEY_BASE64: Buffer.from('synthetic-home').toString('base64'),
      SKM_DB_JUMP_FINGERPRINT: 'SHA256:fixture',
      SKM_DB_HOME_FINGERPRINT: 'SHA256:fixture',
    };
    const start = new Function('ssh2', 'createHash', 'createServer', 'process', 'setTimeout',
      source + ';return startDatabaseBridge;')({ Client }, createHash, createServer, { env },
        (fn,ms)=>setTimeout(fn,fault.startsWith('exec-')?Math.min(ms,40):ms));
    const bridge = await start();
    const sockets = new Set();
    t.after(async () => {
      for (const socket of sockets) socket.destroy();
      for (const channel of channels) channel.destroy();
      await new Promise(resolve => bridge.close(resolve));
    });
    const connect = async () => {
      const socket = createConnection({ host: '127.0.0.1', port: bridge.address().port });
      sockets.add(socket);
      socket.on('error', () => {});
      await once(socket, 'connect');
      return socket;
    };
    const first = await connect();
    if (fault === 'channel-open' || fault.startsWith('exec-')) {
      if (!first.closed) await once(first, 'close');
    } else {
      homes[0].emit(fault, ...(fault === 'error' ? [new Error('synthetic transport loss')] : []));
      first.destroy();
    }
    const second = await connect();
    // Echo bytes only after a channel is accepted. A failed cached SSH session
    // closes this socket without a reply, which reproduced the production symptom.
    const response = new Promise((resolve, reject) => {
      second.once('data', data => resolve(data.toString()));
      second.once('close', () => reject(new Error('stale bridge closed the replacement request')));
    });
    second.write('fresh');
    assert.equal(await response, 'fresh');
    assert.equal(homes.length, 2);
    if(fault==='exec-late'){
      await new Promise(resolve=>setTimeout(resolve,100));
      assert.equal(lateChannels.length,1);
      assert(lateChannels[0].destroyed,'late channel must be discarded');
      assert.equal(homes[1].closed,undefined,'late callback cannot close the replacement SSH session');
    }
  });
}

test('database bridge bounds a silent jump forward request and closes both SSH clients',async()=>{
  const clients=[];
  class Client extends EventEmitter{
    constructor(){super();clients.push(this);}
    connect(){queueMicrotask(()=>this.emit('ready'));}
    forwardOut(){} // transport stays connected but never completes the request
    end(){this.closed=true;this.emit('close');}
  }
  const env={SKM_DB_JUMP_HOST:'fixture.invalid',SKM_DB_JUMP_KEY_BASE64:'ZmFrZQ==',SKM_DB_HOME_KEY_BASE64:'ZmFrZQ==',SKM_DB_JUMP_FINGERPRINT:'SHA256:fixture',SKM_DB_HOME_FINGERPRINT:'SHA256:fixture'};
  let deadline;
  const start=new Function('ssh2','createHash','createServer','process','setTimeout',source+';return startDatabaseBridge;')({Client},createHash,createServer,{env},(fn,ms)=>{deadline=ms;return setTimeout(fn,30);});
  await assert.rejects(start(),/Could not establish the authenticated PostgreSQL tunnel/);
  assert.equal(deadline,9000);
  assert.equal(clients.length,2);
  assert(clients.every(client=>client.closed));
});

test('idle bridge reconnects after transport loss without SQL traffic and stops retry timer on close',async t=>{
 const homes=[],clients=[];let tick,intervalMs,cleared=false;
 class Client extends EventEmitter{
  constructor(){super();clients.push(this);}
  connect(options){this.home=!!options.sock;if(this.home)homes.push(this);queueMicrotask(()=>this.emit('ready'));}
  forwardOut(_a,_p,_h,_t,callback){callback(null,new PassThrough());}
  exec(){assert.fail('background recovery must not issue a PostgreSQL command');}
  end(){if(this.closed)return;this.closed=true;this.emit('close');}
 }
 const env={SKM_DB_JUMP_HOST:'fixture.invalid',SKM_DB_JUMP_KEY_BASE64:'ZmFrZQ==',SKM_DB_HOME_KEY_BASE64:'ZmFrZQ==',SKM_DB_JUMP_FINGERPRINT:'SHA256:fixture',SKM_DB_HOME_FINGERPRINT:'SHA256:fixture'};
 const start=new Function('ssh2','createHash','createServer','process','setInterval','clearInterval',source+';return startDatabaseBridge;')({Client},createHash,createServer,{env},(fn,ms)=>{tick=fn;intervalMs=ms;return {unref(){}};},()=>{cleared=true;});
 const bridge=await start();t.after(()=>bridge.close());
 assert.equal(intervalMs,15000);assert.equal(homes.length,1);
 homes[0].emit('end');tick();tick();
 for(let n=0;n<10&&homes.length<2;n++)await new Promise(resolve=>setImmediate(resolve));
 assert.equal(homes.length,2,'shared retry creates only one replacement connection');
 await new Promise(resolve=>bridge.close(resolve));assert(cleared);assert(clients.every(c=>c.closed));
});

async function concurrentBridge(t) {
  const homes = [], streams = new Set(), sockets = new Set();
  const stats = { peak: 0, listeners: 0, opens: 0, rejected: 0, refuseOne: false, writes: [] };
  class Client extends EventEmitter {
    sessions = 0;
    connect(options) {
      if (options.sock) homes.push(this);
      queueMicrotask(() => this.emit('ready'));
    }
    forwardOut(_address, _port, _host, _target, done) {
      const stream = new PassThrough();
      streams.add(stream);
      done(null, stream);
    }
    exec(command, done) {
      assert.equal(command, 'postgresql');
      stats.opens++;
      stats.listeners = Math.max(stats.listeners, this.listenerCount('close'), this.listenerCount('error'));
      if (this.sessions >= 10 || stats.refuseOne) {
        stats.refuseOne = false;
        stats.rejected++;
        return setImmediate(() => done(new Error('no more sessions')));
      }
      stats.peak = Math.max(stats.peak, ++this.sessions);
      const channel = new PassThrough();
      streams.add(channel);
      channel.stderr = new PassThrough();
      channel.once('close', () => { this.sessions--; streams.delete(channel); });
      channel.on('data', chunk => stats.writes.push(chunk.toString()));
      setImmediate(() => done(null, channel));
    }
    end() {
      if (this.closed) return;
      this.closed = true;
      this.emit('close');
      for (const stream of streams) stream.destroy();
    }
  }
  const env = {
    SKM_DB_JUMP_HOST:'fixture.invalid', SKM_DB_JUMP_KEY_BASE64:'ZmFrZQ==',
    SKM_DB_HOME_KEY_BASE64:'ZmFrZQ==', SKM_DB_JUMP_FINGERPRINT:'SHA256:fixture',
    SKM_DB_HOME_FINGERPRINT:'SHA256:fixture',
  };
  const start = new Function('ssh2','createHash','createServer','process',
    source + ';return startDatabaseBridge;')({ Client }, createHash, createServer, { env });
  const bridge = await start();
  t.after(async () => {
    for (const s of sockets) s.destroy();
    for (const s of streams) s.destroy();
    await new Promise(resolve => bridge.close(resolve));
  });
  const open = async () => {
    const s = createConnection({host:'127.0.0.1', port:bridge.address().port});
    sockets.add(s);
    s.on('error', () => {});
    await once(s, 'connect');
    return s;
  };
  const exchange = (s, value) => new Promise(resolve => {
    if (s.destroyed) return resolve(null);
    const lost = () => resolve(null);
    s.once('close',lost);
    s.once('data', buf => {s.removeListener('close',lost);resolve(buf.toString());});
    s.write(value);
  });
  return { homes, stats, open, exchange };
}

test('a concurrent burst cannot exhaust the 10 SSH sessions or disconnect an existing borrower', {timeout: 6000}, async t => {
  const { homes, stats, open, exchange } = await concurrentBridge(t);
  const leader = await open();
  assert.equal(await exchange(leader, 'begin'), 'begin');
  const results = await Promise.all(Array.from({length:28}, async (_,i) => {
    const s = await open();
    const result = await exchange(s, String(i));
    s.end();
    return result;
  }));
  assert.equal(stats.rejected, 0, 'MaxSessions must never be reached');
  assert.ok(stats.peak <= 8);
  assert.ok(stats.listeners <= 10);
  assert.deepEqual(results, Array.from({length:28}, (_,i) => String(i)));
  assert.equal(await exchange(leader, 'end'), 'end');
  assert.equal(homes.length, 1);
  assert.equal(stats.writes.length, 30);
});

test('one refused pre-SQL channel cannot drop the worker or replay a write', {timeout:4000}, async t => {
  const { homes, stats, open, exchange } = await concurrentBridge(t);
  const existing = await open();
  assert.equal(await exchange(existing, 'worker'), 'worker');
  stats.refuseOne = true;
  const refused = await open();
  assert.equal(await exchange(refused, 'unsent'), null);
  assert.equal(homes[0].closed, undefined);
  assert.equal(await exchange(existing, 'commit'), 'commit');
  assert.equal(await exchange(await open(), 'next'), 'next');
  assert.deepEqual(stats.writes, ['worker','commit','next']);
});

test('queued sockets are bounded, cancelled on close, and never forwarded after timeout', async () => {
  const deadlines = new Map(), pending = [], opened = [];
  const schedule = (fn, ms) => {
    const handle = {ms};
    deadlines.set(handle,fn);
    return handle;
  };
  const make = new Function('setTimeout','clearTimeout', source + ';return forwardPostgres;')(
    schedule, handle => deadlines.delete(handle));
  const home = new EventEmitter();
  home.exec = (_cmd, done) => {
    opened.push(done);
    pending.push(done);
  };
  const f = make(home, () => f.stop(), () => {});
  const sockets = Array.from({length:41}, () => new PassThrough());
  try {
    for (const socket of sockets) f.accept(socket);
    assert.equal(opened.length,8);
    assert.ok(sockets[40].destroyed);
    assert.ok(!sockets[39].destroyed);
    const queued = () => [...deadlines].filter(([key]) => key.ms === 4000);
    assert.equal(queued().length,32);
    sockets[9].destroy();
    await once(sockets[9],'close');
    assert.equal(queued().length,31);
    queued()[0][1]();
    assert.ok(sockets[8].destroyed);
    assert.equal(queued().length,30);
    pending.shift()(new Error('failed before any authentication data'));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened.length,9);
    assert.equal(queued().length,29);
    assert.equal(sockets[10].listenerCount('close'),0);
    assert.equal(sockets[11].listenerCount('close'),1);
    f.stop();
    home.emit('end');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened.length,9);
    assert.ok(sockets.every(s => s.destroyed));
    assert.equal(deadlines.size,0);
    assert.equal(home.listenerCount('close'),0);
  } finally {
    f.stop();
    home.emit('end');
    for (const s of sockets) s.destroy();
  }
});

test('loss of a full transport cancels pending clients and an old SSH event cannot close its successor',
  {timeout:5000}, async t => {
  const { homes, stats, open, exchange } = await concurrentBridge(t);
  const clients = await Promise.all(Array.from({length:8},open));
  const replies = await Promise.all(clients.map((s,i) => exchange(s,'read'+i)));
  assert.equal(replies.length,8);
  const waiting = await open();
  const dropped = exchange(waiting,'never replay');
  homes[0].emit('end');
  assert.equal(await dropped,null);
  const replacement = await open();
  assert.equal(await exchange(replacement,'ok'), 'ok');
  homes[0].emit('close');
  assert.equal(await exchange(replacement,'ok2'), 'ok2');
  assert.equal(homes.length,2);
  assert.equal(stats.writes.includes('never replay'),false);
});
