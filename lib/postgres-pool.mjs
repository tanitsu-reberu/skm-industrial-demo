import pg from 'pg';

// Pool emits errors for idle clients when PostgreSQL restarts or the SSH
// transport closes. pg already removes that client; handling the event keeps
// the process alive so the next request can establish a fresh connection.
// Never retry a query here: a lost response may follow a committed write.
export function createPostgresPool(options) {
  const pool = new pg.Pool({ query_timeout: 15000, ...options });
  pool.on('error', () => {
    console.warn('PostgreSQL idle connection lost; next request will reconnect.');
  });
  return pool;
}
