import pg from 'pg';

// Pool emits errors for idle clients when PostgreSQL restarts or the SSH
// transport closes. pg already removes that client; handling the event keeps
// the process alive so the next request can establish a fresh connection.
// Never retry a query here: a lost response may follow a committed write.
export function createPostgresPool(options, purpose = 'site') {
  const config = { query_timeout: 15000, ...options };
  // One Timeweb bridge handles the web process (4), Telegram web console (2)
  // and background worker (2, including its dedicated leader connection).
  // Keep the normal pg settings when connecting to a different database.
  const url = config.connectionString;
  const endpoint = url && URL.canParse(url) ? new URL(url) : null;
  const host = endpoint?.searchParams.get('host') ?? endpoint?.hostname ?? config.host;
  const port = endpoint?.searchParams.get('port') ?? endpoint?.port ?? config.port;
  if (host === '127.0.0.1' && Number(port) === 15432) {
    const limit = purpose === 'telegram' ? 2 : 4;
    config.max = Math.min(config.max || limit, limit);
  }
  const pool = new pg.Pool(config);
  const reported = new WeakSet();
  const report = error => {
    if (error && reported.has(error)) return;
    if (error && typeof error === 'object') reported.add(error);
    console.warn('PostgreSQL connection lost; next request will reconnect.');
  };
  // Pool's own listener covers released/idle clients only. A socket may close
  // between awaited statements while a transaction still owns its client.
  // Without a client listener that error becomes an uncaughtException.
  // Query promises still reject, transactions still roll back/discard, and
  // uncertain writes are never replayed here.
  pool.on('connect', client => client.on('error', report));
  pool.on('error', report);
  return pool;
}
