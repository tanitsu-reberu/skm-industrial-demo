import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { once } from 'node:events';
import { createTelegramStore } from '../lib/telegram-core/store.mjs';

const ready = Buffer.from('5200000008000000005a0000000549', 'hex');
const completed = Buffer.concat([
  Buffer.from('C'), Buffer.from([0, 0, 0, 13]), Buffer.from('SELECT 0\0'),
  Buffer.from('5a0000000549', 'hex'),
]);

// A loopback PostgreSQL wire fixture authenticates a connection, then drops
// query responses without closing TCP: the failure a dead SSH bridge can hide.
test('owned Telegram pool times out a blackholed query and reconnects cleanly', { timeout: 20000 }, async t => {
  const sockets = new Set();
  let connections = 0;
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.once('close', () => sockets.delete(socket));
    const connection = ++connections;
    socket.once('data', () => {
      socket.write(ready);
      socket.on('data', bytes => {
        if (connection > 1 && bytes[0] === 81) socket.write(completed);
      });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const store = createTelegramStore({ env: {
    POSTGRES_URL: `postgresql://fixture@127.0.0.1:${server.address().port}/fixture`,
  } });
  t.after(async () => {
    for (const socket of sockets) socket.destroy();
    server.close();
    await store.close();
  });
  const started = Date.now();
  await assert.rejects(store.query('SELECT 1'), /Query read timeout/);
  assert.ok(Date.now() - started < 18000, 'query must settle within its transport deadline');
  await store.query('SELECT 1');
  assert.equal(connections, 2, 'timed-out client must be discarded, not reused');
});
