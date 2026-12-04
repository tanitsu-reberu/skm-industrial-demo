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

for (const fault of ['channel-open', 'error', 'end']) {
  test(`database bridge replaces unusable SSH session after ${fault}`, { timeout: 3000 }, async t => {
    const homes = [];
    const channels = new Set();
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
    const start = new Function('ssh2', 'createHash', 'createServer', 'process',
      source + ';return startDatabaseBridge;')({ Client }, createHash, createServer, { env });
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
    if (fault === 'channel-open') {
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
  });
}
