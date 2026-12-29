import { createHash } from "node:crypto";
import { createServer } from "node:net";
import ssh2 from "ssh2";

function requireEnvironment(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`${name} is required for the PostgreSQL tunnel`);
  return value;
}

function credentials(prefix, username) {
  const expected = requireEnvironment(`${prefix}_FINGERPRINT`);
  return {
    username,
    privateKey: Buffer.from(requireEnvironment(`${prefix}_KEY_BASE64`), "base64"),
    algorithms: { serverHostKey: ["ssh-ed25519"] },
    hostVerifier: key => `SHA256:${createHash("sha256").update(key).digest("base64url")}`
      === expected.replaceAll("+", "-").replaceAll("/", "_"),
    readyTimeout: 9000,
    keepaliveInterval: 30_000,
    keepaliveCountMax: 3,
  };
}

function connect(client, options) {
  return new Promise((resolve, reject) => {
    client.once("ready", resolve);
    client.on("error", reject);
    client.once("close", () => reject(new Error("SSH closed")));
    client.connect(options);
  });
}

// A healthy SSH transport can still leave an individual channel request
// unanswered. Keep the cached bridge from remaining pending indefinitely.
function openChannel(client, request) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      for (const event of ["close", "end", "error"]) client.removeListener(event, unavailable);
    };
    const finish = (error, channel) => {
      if (settled) { channel?.destroy(); return; }
      settled = true;
      cleanup();
      if (error || !channel) { channel?.destroy(); reject(new Error("SSH channel unavailable")); }
      else resolve(channel);
    };
    const unavailable = () => finish(new Error("SSH session unavailable"));
    const timer = setTimeout(unavailable, 9_000);
    for (const event of ["close", "end", "error"]) client.once(event, unavailable);
    try { request(finish); } catch { unavailable(); }
  });
}

// Production shares one SSH connection (MaxSessions 10) between the Next
// pool and two Telegram pools. Reserve two slots for sessions still closing.
// Pool-side limits do the normal queuing. This independent bound also covers
// simultaneous opens from other local clients and cancelled HTTP requests.
const channelLimit = 8;
const waitingLimit = 32;

function forwardPostgres(home, reset, reportFailure) {
  const active = new Set();
  const waiting = new Map();
  let stopped = false;

  function drain() {
    while (!stopped && active.size < channelLimit && waiting.size) {
      const [socket, cancel] = waiting.entries().next().value;
      cancel();
      if (socket.destroyed) continue;
      active.add(socket);
      void forward(socket);
    }
  }

  async function forward(socket) {
    const release = () => {
      active.delete(socket);
      drain();
    };
    let channel;
    try {
      channel = await openChannel(home, callback => home.exec("postgresql", callback));
    } catch {
      active.delete(socket);
      socket.destroy();
      if (stopped) return;
      // Do not tear down other borrowers, including the bot lease, because
      // one exec request failed. No PostgreSQL bytes have been forwarded yet.
      if (active.size === 0) {
        reportFailure();
        reset();
      } else {
        drain();
      }
      return;
    }
    channel.on("error", () => socket.destroy());
    channel.once("close", () => {
      socket.destroy();
      release();
    });
    // ssh2 emits close only after the readable side has emitted end. A
    // disappearing TCP consumer leaves it paused, permanently losing a slot.
    // Drain any last bytes to /dev/null, never to the next socket.
    const disconnect = () => {
      channel.unpipe(socket);
      channel.resume();
      channel.destroy();
    };
    channel.stderr.resume();
    if (stopped || socket.destroyed) {
      disconnect();
      return;
    }
    socket.once("close", disconnect);
    socket.pipe(channel);
    channel.pipe(socket);
  }

  return {
    accept(socket) {
      if (stopped || socket.destroyed || waiting.size >= waitingLimit) {
        socket.destroy();
        return;
      }
      const cancel = () => {
        clearTimeout(timer);
        socket.removeListener("close", cancel);
        waiting.delete(socket);
      };
      // Expire before pg's five second connect timeout, with the socket
      // still unpiped. Never re-send a query or a request body.
      const timer = setTimeout(() => { cancel(); socket.destroy(); }, 4000);
      socket.once("close", cancel);
      waiting.set(socket, cancel);
      drain();
    },
    stop() {
      stopped = true;
      for (const [socket, cancel] of waiting) {
        cancel();
        socket.destroy();
      }
      for (const socket of active) socket.destroy();
    },
  };
}

export async function startDatabaseBridge() {
  const jumpConfig = {
    ...credentials("SKM_DB_JUMP", "skm-admin-jump"),
    host: requireEnvironment("SKM_DB_JUMP_HOST"),
    port: Number(process.env.SKM_DB_JUMP_PORT ?? "22"),
  };
  const databaseConfig = credentials("SKM_DB_HOME", "skm-site-db");
  let current;
  let lastFailureLog = 0;
  const reportFailure = () => {
    const now = Date.now();
    if (now - lastFailureLog < 30_000) return;
    lastFailureLog = now;
    console.warn("[db-bridge] Authenticated database channel unavailable; reconnect pending.");
  };

  async function establish() {
    const jump = new ssh2.Client();
    const home = new ssh2.Client();
    let closed = false;
    let forwarding;
    const reset = () => {
      if (closed) return;
      closed = true;
      current = undefined;
      forwarding?.stop();
      jump.end();
      home.end();
    };
    try {
      await connect(jump, jumpConfig);
      const stream = await openChannel(jump, callback =>
        jump.forwardOut("127.0.0.1", 0, "127.0.0.1", 22220, callback));
      await connect(home, { ...databaseConfig, sock: stream });
      jump.once("close", reset);
      home.once("close", reset);
      // ssh2 may report an unusable session before the TCP close arrives.
      // Do not keep handing new PostgreSQL clients that cached connection.
      jump.once("error", reset);
      home.once("error", reset);
      jump.once("end", reset);
      home.once("end", reset);
      forwarding = forwardPostgres(home, reset, reportFailure);
      return { accept: forwarding.accept, close: reset };
    } catch {
      jump.end();
      home.end();
      throw new Error("Could not establish the authenticated PostgreSQL tunnel");
    }
  }

  function databaseConnection() {
    current ??= establish().catch(error => {
      current = undefined;
      throw error;
    });
    return current;
  }

  const server = createServer(async socket => {
    socket.on("error", () => socket.destroy());
    try {
      const connection = await databaseConnection();
      connection.accept(socket);
    } catch {
      reportFailure();
      socket.destroy();
    }
  });
  server.once("close", () => void current?.then(connection => connection.close()).catch(() => {}));
  try {
    await databaseConnection();
    await new Promise((resolve, reject) => server.once("error", reject).listen(15432, "127.0.0.1", resolve));
  } catch (error) {
    server.close();
    throw error;
  }
  // Re-establish SSH after the network returns, even without visitor traffic.
  // Only authenticate the transport here: never replay SQL or request bodies.
  const reconnect = setInterval(() => {
    void databaseConnection().catch(reportFailure);
  }, 15_000);
  reconnect.unref?.();
  server.once("close", () => clearInterval(reconnect));
  return server;
}
