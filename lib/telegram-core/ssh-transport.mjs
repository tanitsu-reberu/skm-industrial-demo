import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import ssh2 from 'ssh2';
import { validateEgressPublicKey, publicKeyFingerprint } from './ssh-identity.mjs';

export const DEFAULT_EGRESS_HOST = Object.freeze(JSON.parse(readFileSync(new URL('../../deploy/telegram/egress-host.json', import.meta.url), 'utf8')));
export class EgressTransportError extends Error {
  constructor(code = 'EGRESS_UNAVAILABLE') { super(code); this.name = 'EgressTransportError'; this.code = code; }
}
const unavailable = () => new EgressTransportError();
const aborted = () => new EgressTransportError('EGRESS_ABORTED');

// Across active/pending generations, not merely per HTTPS Agent.
const slots = { used: 0, queue: [] };
const agents = new Set();
function acquire(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(aborted());
    if (slots.queue.length >= 64) return reject(unavailable());
    const waiter = { run: null, cancel: null };
    waiter.cancel = () => { const i = slots.queue.indexOf(waiter); if (i !== -1) slots.queue.splice(i, 1); reject(aborted()); };
    waiter.run = () => {
      signal.removeEventListener('abort', waiter.cancel);
      if (signal.aborted) { reject(aborted()); drain(); return; }
      slots.used++;
      let freed = false;
      resolve(() => { if (!freed) { freed = true; slots.used--; drain(); } });
    };
    signal.addEventListener('abort', waiter.cancel, { once: true });
    slots.queue.push(waiter); drain();
  });
}
function drain() { while (slots.used < 2 && slots.queue.length) slots.queue.shift().run(); }
function fixedManifest(manifest, testOptions) {
  if (!testOptions) {
    if (JSON.stringify(manifest) !== JSON.stringify(DEFAULT_EGRESS_HOST)) throw unavailable();
  } else if (process.env.NODE_ENV !== 'test' || !['127.0.0.1', '::1'].includes(manifest.host)
      || !Number.isInteger(manifest.port) || manifest.port < 1 || manifest.port > 65535) throw unavailable();
  if (manifest.username !== 'skm_tg_egress' || manifest.command !== 'relay-v1'
      || manifest.target !== 'api.telegram.org' || manifest.target_port !== 443) throw unavailable();
  const pub = validateEgressPublicKey(manifest.host_public_key);
  if (publicKeyFingerprint(pub) !== manifest.host_fingerprint) throw unavailable();
  return createHash('sha256').update(Buffer.from(pub.split(' ')[1], 'base64')).digest();
}

class SshEgressAgent extends https.Agent {
  constructor({ privateKey, manifest = DEFAULT_EGRESS_HOST, testOptions } = {}) {
    super({ keepAlive: true, maxSockets: 2, maxTotalSockets: 2, maxFreeSockets: 1 });
    this.pin = fixedManifest(manifest, testOptions);
    if (!Buffer.isBuffer(privateKey) || privateKey.length > 16384 || privateKey.length < 100) throw unavailable();
    const parsed = ssh2.utils.parseKey(privateKey);
    if (parsed instanceof Error || Array.isArray(parsed) || parsed.type !== 'ssh-ed25519') throw unavailable();
    this.privateBytes = Buffer.from(privateKey);
    this.manifest = manifest;
    this.testing = testOptions;
    this.connections = new Set(); this.pending = new Set(); this.closed = false;
    agents.add(this);
  }
  addRequest(req, options) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    req.once('close', cancel);
    super.addRequest(req, { ...options, egressConnectionSignal: controller.signal });
  }
  createConnection(options, callback) {
    let callbackDone = false;
    const done = (error, socket) => { if (!callbackDone) { callbackDone = true; callback(error, socket); } };
    if (this.closed || options.host !== 'api.telegram.org' || Number(options.port) !== 443) { done(unavailable()); return; }
    const control = new AbortController(), external = options.egressConnectionSignal;
    const onAbort = () => control.abort();
    external?.addEventListener('abort', onAbort, { once: true });
    if (external?.aborted) control.abort();
    this.pending.add(control);
    if (slots.used >= 2) for (const agent of agents) agent.closeIdleConnections();
    const overall = setTimeout(onAbort, this.testing?.connectDeadlineMs ?? 20000);
    const finishPending = () => { clearTimeout(overall); external?.removeEventListener('abort', onAbort); this.pending.delete(control); };
    acquire(control.signal).then(release => {
      if (control.signal.aborted || this.closed) { release(); throw aborted(); }
      const rec = { client: new ssh2.Client(), net: null, channel: null, secure: null, timer: null, closed: false };
      this.connections.add(rec);
      const cleanup = error => {
        if (rec.closed) return;
        rec.closed = true; clearTimeout(rec.timer); finishPending();
        control.signal.removeEventListener('abort', cancel);
        this.connections.delete(rec);
        rec.secure?.destroy(); rec.channel?.destroy();
        // Keep the global slot until the underlying TCP socket has closed.
        // Releasing on TLS/channel cleanup can admit another SSH connection
        // while this connection is still being torn down.
        if (rec.net && !rec.net.closed) {
          const forceClose = setTimeout(() => rec.net.destroy(), 1000);
          forceClose.unref();
          rec.net.once('close', () => { clearTimeout(forceClose); release(); });
        } else release();
        rec.client.end(); rec.net?.end();
        done(error ?? unavailable());
      };
      const cancel = () => cleanup(aborted());
      rec.cleanup = cleanup;
      control.signal.addEventListener('abort', cancel, { once: true });
      rec.client.on('error', () => cleanup(unavailable()));
      rec.client.on('close', () => cleanup(unavailable()));
      rec.client.on('ready', () => {
        try {
          rec.client.exec('relay-v1', { pty: false, allowHalfOpen: false }, (error, channel) => {
            if (error || rec.closed) { channel?.destroy(); cleanup(unavailable()); return; }
            rec.channel = channel;
            let stderrBytes = 0;
            channel.stderr.on('data', chunk => { stderrBytes += chunk.length; if (stderrBytes > 4096) cleanup(unavailable()); });
            channel.on('error', () => cleanup(unavailable()));
            channel.once('close', () => cleanup(unavailable()));
            rec.timer = setTimeout(() => cleanup(unavailable()), this.testing?.tlsDeadlineMs ?? 10000);
            rec.secure = tls.connect({ socket: channel, servername: 'api.telegram.org', rejectUnauthorized: true,
              checkServerIdentity: tls.checkServerIdentity, ALPNProtocols: ['http/1.1'],
              ...(this.testing?.ca ? { ca: this.testing.ca } : {}) });
            rec.secure.on('error', () => cleanup(unavailable()));
            rec.secure.once('close', () => cleanup(unavailable()));
            rec.secure.once('secureConnect', () => {
              if (rec.closed) return;
              clearTimeout(rec.timer); finishPending(); control.signal.removeEventListener('abort', cancel);
              done(null, rec.secure);
            });
          });
        } catch { cleanup(unavailable()); }
      });
      rec.net = net.createConnection({ host: this.manifest.host, port: this.manifest.port, family: this.manifest.host.includes(':') ? 6 : 4 });
      rec.net.on('error', () => cleanup(unavailable()));
      rec.timer = setTimeout(() => cleanup(unavailable()), this.testing?.sshDeadlineMs ?? 8000);
      rec.net.once('connect', () => {
        if (rec.closed) return;
        clearTimeout(rec.timer);
        try {
          rec.client.connect({ sock: rec.net, host: this.manifest.host, port: this.manifest.port,
            username: 'skm_tg_egress', privateKey: this.privateBytes, authHandler: ['publickey'],
            tryKeyboard: false, agentForward: false, algorithms: { serverHostKey: ['ssh-ed25519'] },
            readyTimeout: this.testing?.sshDeadlineMs ?? 8000, keepaliveInterval: 15000, keepaliveCountMax: 2,
            hostVerifier: raw => Buffer.isBuffer(raw) && raw.length === 51
              && timingSafeEqual(createHash('sha256').update(raw).digest(), this.pin) });
        } catch { cleanup(unavailable()); }
      });
    }).catch(() => { finishPending(); done(control.signal.aborted ? aborted() : unavailable()); });
    // HTTPS Agent's asynchronous callback supplies the one verified TLSSocket.
  }
  destroy() {
    if (this.closed) return;
    this.closed = true;
    agents.delete(this);
    for (const c of this.pending) c.abort();
    for (const rec of [...this.connections]) rec.cleanup(unavailable());
    this.privateBytes.fill(0); super.destroy();
  }
  closeIdleConnections() {
    for (const pool of Object.values(this.freeSockets)) for (const socket of pool) socket.destroy();
  }
  stats() { return { connections: this.connections.size, pending: this.pending.size, global_connections: slots.used, global_pending: slots.queue.length, closed: this.closed }; }
}
export function createSshEgressAgent(options) { return new SshEgressAgent(options); }

export function createSshEgressTransport(options) {
  const agent = createSshEgressAgent(options);
  function request(url, { body, signal, contentType = 'application/json', timeout = 10000, probe = false } = {}) {
    return new Promise((resolve, reject) => {
      let target;
      try {
        target = new URL(url);
        if (target.origin !== 'https://api.telegram.org' || target.username || target.password || target.hash
            || (!probe && !/^\/bot[0-9]{5,20}:[A-Za-z0-9_-]{20,180}\/[A-Za-z][A-Za-z0-9]{1,60}$/.test(target.pathname))
            || (probe && (target.pathname !== '/' || target.search))
            || (!probe && (!Buffer.isBuffer(body) || body.length > 65536 || !/^(?:application\/json|multipart\/form-data; boundary=skm_[a-f0-9]{32})$/.test(contentType)))
            || !Number.isInteger(timeout) || timeout < 1 || timeout > 35000) throw unavailable();
      } catch { reject(unavailable()); return; }
      let settled = false, timer;
      const finish = (error, value) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (error) reject(unavailable()); else resolve(value);
      };
      const req = https.request(target, { agent, method: probe ? 'GET' : 'POST', signal,
        headers: probe ? {} : { 'Content-Type': contentType, 'Content-Length': body.length } }, res => {
        let bytes = 0; const chunks = [];
        res.on('data', chunk => { bytes += chunk.length; if (bytes > 262144) req.destroy(unavailable()); else if (!probe) chunks.push(chunk); });
        res.on('aborted', () => finish(unavailable())); res.on('error', () => finish(unavailable()));
        res.on('end', () => {
          if (probe) finish(null, { status: res.statusCode, tls_verified: true });
          else if (res.statusCode >= 300 && res.statusCode < 400) finish(unavailable());
          else { try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { finish(unavailable()); } }
        });
      });
      timer = setTimeout(() => req.destroy(unavailable()), timeout);
      req.on('error', () => finish(unavailable()));
      req.end(probe ? undefined : body);
    });
  }
  const transport = ({ url, body, contentType, signal, timeout }) => request(url, { body, contentType, signal, timeout });
  transport.probe = ({ signal } = {}) => request('https://api.telegram.org/', { signal, probe: true });
  transport.close = () => agent.destroy(); transport.stats = () => agent.stats(); transport.agent = agent;
  transport.closeIdle = () => agent.closeIdleConnections();
  return transport;
}
