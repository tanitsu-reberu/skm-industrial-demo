import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomBytes, randomUUID } from 'node:crypto';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import ssh2 from 'ssh2';
import { generateEgressIdentity, decryptEgressIdentity, registrationDto, validateEgressPublicKey, publicKeyFingerprint } from '../lib/telegram-core/ssh-identity.mjs';
import { createSshEgressTransport, DEFAULT_EGRESS_HOST } from '../lib/telegram-core/ssh-transport.mjs';

process.env.NODE_ENV = 'test';
function fixturePair() {
  for (let i = 0; i < 8; i++) {
    const pair = ssh2.utils.generateKeyPairSync('ed25519');
    try { validateEgressPublicKey(pair.public); if (!(ssh2.utils.parseKey(pair.private) instanceof Error)) return pair; } catch { /* retry malformed library conversion */ }
  }
  throw new Error('synthetic_fixture_key_unavailable');
}
const hostPair = fixturePair();
const clientPair = fixturePair();
const privateKey = Buffer.from(clientPair.private);
const clientPublic = ssh2.utils.parseKey(clientPair.public);
const token = '123456789:synthetic_token_only_000000000000';
const apiUrl = `https://api.telegram.org/bot${token}/getMe`;
const body = Buffer.from('{}');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
let temporary, good, wrong;
before(() => {
  temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'skm-egress-tests-'));
  const openssl = process.platform === 'win32' ? 'C:/Program Files/Git/usr/bin/openssl.exe' : 'openssl';
  function certificate(name, prefix) {
    const key = path.join(temporary, `${prefix}.key`), cert = path.join(temporary, `${prefix}.crt`);
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
      '-keyout', key, '-out', cert, '-subj', `/CN=${name}`, '-addext', `subjectAltName=DNS:${name}`], { stdio: 'ignore' });
    return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  }
  good = certificate('api.telegram.org', 'good'); wrong = certificate('example.invalid', 'wrong');
});
after(() => {
  privateKey.fill(0);
  if (temporary) {
    const resolved = fs.realpathSync(temporary), base = fs.realpathSync(os.tmpdir());
    assert.equal(path.dirname(resolved), base);
    assert.ok(path.basename(resolved).startsWith('skm-egress-tests-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});

async function harness({ mode = 'normal', certificate = good, responseDelay = 0 } = {}) {
  const rawSockets = new Set(), clients = new Set(), transports = new Set();
  const seen = { exec: [], pty: 0, forward: 0, maximum: 0, active: 0, requests: 0, methods: [], sni: [], contentTypes: [] };
  const server = https.createServer(certificate, async (req, res) => {
    seen.requests++; seen.sni.push(req.socket.servername); seen.contentTypes.push(req.headers['content-type']);
    req.resume(); await delay(responseDelay);
    if (req.url === '/') { res.writeHead(302, { Location: 'https://telegram.org' }); res.end(); }
    else { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ ok: true, result: { synthetic: true } })); }
  });
  server.on('connection', socket => { rawSockets.add(socket); socket.on('error', () => {}); socket.once('close', () => rawSockets.delete(socket)); });
  server.on('tlsClientError', () => {});
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const sshServer = new ssh2.Server({ hostKeys: [hostPair.private] }, client => {
    clients.add(client); seen.active++; seen.maximum = Math.max(seen.maximum, seen.active);
    client.on('error', () => {});
    client.once('close', () => { clients.delete(client); seen.active--; });
    client.on('authentication', ctx => {
      seen.methods.push(ctx.method);
      if (mode === 'stall-ssh') return;
      if (ctx.method === 'publickey' && ctx.username === 'skm_tg_egress'
          && ctx.key.data.equals(clientPublic.getPublicSSH())
          && (!ctx.signature || clientPublic.verify(ctx.blob, ctx.signature, ctx.hashAlgo) === true)) ctx.accept();
      else ctx.reject();
    });
    client.on('ready', () => {
      client.on('tcpip', (_accept, reject) => { seen.forward++; reject(); });
      client.on('session', accept => {
        const session = accept();
        session.on('pty', (_accept, reject) => { seen.pty++; reject(); });
        session.on('exec', (acceptExec, reject, info) => {
          seen.exec.push(info.command);
          if (info.command !== 'relay-v1') { reject(); return; }
          const stream = acceptExec(); stream.on('error', () => {});
          stream.stderr.write('fixed_test_stderr\n');
          if (mode === 'stall-tls') return;
          if (mode === 'bad-tls') { stream.end('not TLS'); return; }
          const upstream = net.connect(server.address().port, '127.0.0.1');
          rawSockets.add(upstream); upstream.on('error', () => stream.destroy());
          upstream.once('close', () => { rawSockets.delete(upstream); stream.destroy(); });
          stream.once('close', () => upstream.destroy());
          stream.pipe(upstream).pipe(stream);
        });
      });
    });
  });
  sshServer.listen(0, '127.0.0.1'); await once(sshServer, 'listening');
  function transport({ pin = hostPair.public, ca = certificate.cert, ...overrides } = {}) {
    const manifest = { ...DEFAULT_EGRESS_HOST, host: '127.0.0.1', port: sshServer.address().port,
      host_public_key: validateEgressPublicKey(pin), host_fingerprint: publicKeyFingerprint(pin) };
    const result = createSshEgressTransport({ privateKey, manifest,
      testOptions: { ca, sshDeadlineMs: 500, tlsDeadlineMs: 500, connectDeadlineMs: 1500, ...overrides } });
    transports.add(result); return result;
  }
  return { seen, transport, async close() {
    for (const t of transports) t.close();
    for (const c of clients) c.end();
    for (const s of rawSockets) s.destroy();
    await Promise.all([new Promise(resolve => server.close(resolve)), new Promise(resolve => sshServer.close(resolve))]);
    for (let i = 0; i < 50 && seen.active; i++) await delay(10);
    assert.equal(seen.active, 0);
    for (const t of transports) assert.deepEqual(t.stats(), { connections: 0, pending: 0, global_connections: 0, global_pending: 0, closed: true });
  } };
}

test('identity envelope is purpose/context bound and receipt contains public material only', () => {
  const env = { SKM_TELEGRAM_ROOT_KEY: randomBytes(32).toString('base64url'), SKM_TELEGRAM_ROOT_QUALIFIED: 'true' };
  const installationId = randomUUID(), generation = '1';
  const identity = generateEgressIdentity(env, { installationId, generation });
  const decoded = decryptEgressIdentity(env, { installationId, generation, ...identity });
  assert.equal(ssh2.utils.parseKey(decoded).type, 'ssh-ed25519'); decoded.fill(0);
  const receipt = registrationDto({ installationId, generation, public_key: identity.public_key, receiptId: randomUUID() });
  assert.deepEqual(Object.keys(receipt).sort(), ['generation', 'installation_id', 'public_key', 'receipt_id']);
  assert.ok(!JSON.stringify(identity).includes('PRIVATE KEY'));
  for (const change of [{ generation: '2' }, { installationId: randomUUID() }, { envelope: { ...identity.envelope, tag: randomBytes(16).toString('base64url') } }])
    assert.throws(() => decryptEgressIdentity(env, { installationId, generation, ...identity, ...change }), /EGRESS_IDENTITY_UNAVAILABLE/);
  assert.throws(() => decryptEgressIdentity({ ...env, SKM_TELEGRAM_ROOT_KEY: randomBytes(32).toString('base64url') }, { installationId, generation, ...identity }), /EGRESS_IDENTITY_UNAVAILABLE/);
  assert.throws(() => generateEgressIdentity({ ...env, SKM_TELEGRAM_ROOT_QUALIFIED: 'false' }, { installationId, generation }), /EGRESS_IDENTITY_UNAVAILABLE/);
  for (const key of [identity.public_key + '\ncommand=x', 'command="sh" ' + identity.public_key, identity.public_key + ' arbitrary'])
    assert.throws(() => validateEgressPublicKey(key), /EGRESS_IDENTITY_UNAVAILABLE/);
});

test('malformed short Ed25519 candidate is regenerated before encryption; retry is bounded', () => {
  const env = { SKM_TELEGRAM_ROOT_KEY: randomBytes(32).toString('base64url'), SKM_TELEGRAM_ROOT_QUALIFIED: 'true' };
  const original = ssh2.utils.generateKeyPairSync;
  const raw = Buffer.from(clientPair.public.split(' ')[1], 'base64');
  const short = Buffer.concat([raw.subarray(0, 15), Buffer.from([0, 0, 0, 31]), raw.subarray(20)]);
  const invalid = { public: 'ssh-ed25519 ' + short.toString('base64'), private: clientPair.private };
  let attempts = 0;
  try {
    ssh2.utils.generateKeyPairSync = () => ++attempts === 1 ? { ...invalid } : { ...clientPair };
    const installationId = randomUUID(), generation = '1';
    const identity = generateEgressIdentity(env, { installationId, generation });
    assert.equal(attempts, 2);
    const clear = decryptEgressIdentity(env, { installationId, generation, ...identity }); clear.fill(0);
    attempts = 0;
    ssh2.utils.generateKeyPairSync = () => { attempts++; return { ...invalid }; };
    assert.throws(() => generateEgressIdentity(env, { installationId, generation }), /EGRESS_IDENTITY_UNAVAILABLE/);
    assert.equal(attempts, 8);
  } finally { ssh2.utils.generateKeyPairSync = original; }
});

test('1000 actual generations preserve canonical wire width and encrypted private/public pairing', () => {
  const env = { SKM_TELEGRAM_ROOT_KEY: randomBytes(32).toString('base64url'), SKM_TELEGRAM_ROOT_QUALIFIED: 'true' };
  const installationId = randomUUID(), generation = '1';
  for (let i = 0; i < 1000; i++) {
    const identity = generateEgressIdentity(env, { installationId, generation });
    assert.equal(Buffer.from(identity.public_key.split(' ')[1], 'base64').length, 51);
    const clear = decryptEgressIdentity(env, { installationId, generation, ...identity });
    assert.equal(ssh2.utils.parseKey(clear).type, 'ssh-ed25519'); clear.fill(0);
  }
});

test('real SSH exec Channel carries certificate-verified TLS, binary JSON and token-free probe', async () => {
  const h = await harness();
  try {
    const t = h.transport();
    assert.deepEqual(await t({ url: apiUrl, body }), { ok: true, result: { synthetic: true } });
    assert.deepEqual(await t.probe(), { status: 302, tls_verified: true });
    assert.ok(h.seen.exec.every(c => c === 'relay-v1'));
    assert.equal(h.seen.pty, 0); assert.equal(h.seen.forward, 0);
    assert.ok(h.seen.methods.every(m => m === 'publickey'));
    assert.ok(h.seen.sni.every(name => name === 'api.telegram.org'));
  } finally { await h.close(); }
});

test('wrong pinned SSH host key is rejected before exec', async () => {
  const h = await harness();
  try { await assert.rejects(h.transport({ pin: fixturePair().public })({ url: apiUrl, body }), /EGRESS_UNAVAILABLE/); assert.equal(h.seen.exec.length, 0); }
  finally { await h.close(); }
});

test('TLS untrusted CA and API hostname mismatch fail closed', async () => {
  for (const options of [{ certificate: good, ca: wrong.cert }, { certificate: wrong, ca: wrong.cert }]) {
    const h = await harness(options);
    try { await assert.rejects(h.transport({ ca: options.ca })({ url: apiUrl, body }), /EGRESS_UNAVAILABLE/); }
    finally { await h.close(); }
  }
});

test('SSH/TLS timeout and abort during establishment release all resources once', async () => {
  for (const mode of ['stall-ssh', 'stall-tls', 'bad-tls']) {
    const h = await harness({ mode });
    try {
      const t = h.transport({ sshDeadlineMs: 100, tlsDeadlineMs: 100 });
      await assert.rejects(t({ url: apiUrl, body, timeout: 500 }), /EGRESS_UNAVAILABLE/);
      const controller = new AbortController();
      const pending = t({ url: apiUrl, body, signal: controller.signal });
      controller.abort(); await assert.rejects(pending, /EGRESS_UNAVAILABLE/);
    } finally { await h.close(); }
  }
});

test('request timeout, invalid origins and many concurrent requests preserve the two-slot cap', async () => {
  const h = await harness({ responseDelay: 40 });
  try {
    const t = h.transport();
    const results = await Promise.all(Array.from({ length: 8 }, () => t({ url: apiUrl, body })));
    assert.equal(results.length, 8); assert.ok(h.seen.maximum <= 2);
    const before = h.seen.requests;
    await assert.rejects(t({ url: 'https://example.invalid/', body }), /EGRESS_UNAVAILABLE/);
    assert.equal(h.seen.requests, before);
    await assert.rejects(t({ url: apiUrl, body, timeout: 1 }), /EGRESS_UNAVAILABLE/);
    const pending = t({ url: apiUrl, body }); t.close(); await assert.rejects(pending, /EGRESS_UNAVAILABLE/);
  } finally { await h.close(); }
});

test('pending generation can obtain global capacity by closing idle pooled connections', async () => {
  const h = await harness({ responseDelay: 20 });
  try {
    const old = h.transport(); await Promise.all([old({ url: apiUrl, body }), old({ url: apiUrl, body })]);
    const pending = h.transport(); assert.equal((await pending.probe()).tls_verified, true);
    assert.ok(pending.stats().global_connections <= 2);
  } finally { await h.close(); }
});

test('public production manifest pin is exact; test overrides cannot work outside explicit test mode', () => {
  assert.equal(publicKeyFingerprint(DEFAULT_EGRESS_HOST.host_public_key), DEFAULT_EGRESS_HOST.host_fingerprint);
  const previous = process.env.NODE_ENV;
  try { process.env.NODE_ENV = 'production'; assert.throws(() => createSshEgressTransport({ privateKey,
    manifest: { ...DEFAULT_EGRESS_HOST, host: '127.0.0.1' }, testOptions: {} }), /EGRESS_UNAVAILABLE/); }
  finally { process.env.NODE_ENV = previous; }
});

test('encrypted relay preserves bounded multipart type and rejects injected headers before SSH',async()=>{
  const h=await harness();
  try{
    const t=h.transport(),contentType='multipart/form-data; boundary=skm_'+'a'.repeat(32);
    await t({url:apiUrl,body:Buffer.from('synthetic multipart bytes'),contentType});
    assert.equal(h.seen.contentTypes.at(-1),contentType);
    const count=h.seen.requests;
    await assert.rejects(t({url:apiUrl,body,contentType:contentType+'\r\nX-Evil: value'}),/EGRESS_UNAVAILABLE/);
    assert.equal(h.seen.requests,count);
  }finally{await h.close();}
});
