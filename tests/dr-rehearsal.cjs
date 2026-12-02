/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const pg = require('pg');
const { load, state } = require('./module-loader.cjs');

const container = 'skm-audit-pg-20261125';
const port = 55432;
const labUser = 'skm_audit';
const labDatabase = 'skm_audit';
const suffix = Date.now().toString(36);
const sourceDb = `dr_source_${suffix}`;
const targetDb = `dr_target_${suffix}`;
const dumpName = `dr_${suffix}.dump`;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'skm-dr-rehearsal-'));
const hostDump = path.join(temp, dumpName);
const password = 'Synthetic-password-2026!';
const totpSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const authSecret = crypto.randomBytes(32).toString('base64url');
const geoToken = crypto.randomBytes(32).toString('base64url');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=', 'base64');

function docker(args, options = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', ...options });
}

function dbUrl(database) {
  return `postgresql://${labUser}:${secret}@127.0.0.1:${port}/${database}?sslmode=disable`;
}

async function query(database, sql, values = []) {
  const client = new pg.Client({ connectionString: dbUrl(database) });
  await client.connect();
  try {
    return await client.query(sql, values);
  } finally {
    await client.end();
  }
}

async function waitForHealth(child, deadline) {
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('Next exited before health readiness');
    try {
      const response = await fetch('http://localhost:3104/api/health/otp', { signal: AbortSignal.timeout(2000) });
      if (response.status === 200) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Next health deadline');
}

let app;
let root;
let secret;
async function main() {
  const inspect = JSON.parse(docker(['inspect', container]))[0];
  secret = inspect.Config.Env.find(value => value.startsWith('POSTGRES_PASSWORD='))?.slice(18);
  assert(secret || inspect.Config.Env.includes('POSTGRES_HOST_AUTH_METHOD=trust'), 'lab credential missing');
  assert(inspect.NetworkSettings.Ports['5432/tcp']?.some(binding => binding.HostIp === '127.0.0.1' && Number(binding.HostPort) === port), 'lab localhost binding mismatch');

  root = new pg.Client({ host: '127.0.0.1', port, user: labUser, password: secret, database: labDatabase });
  await root.connect();
  await root.query(`CREATE DATABASE ${sourceDb} OWNER ${labUser}`);
  await root.query(`CREATE DATABASE ${targetDb} OWNER ${labUser}`);

  process.env.POSTGRES_URL = dbUrl(sourceDb);
  process.env.AUTH_SECRET = authSecret;
  process.env.ADMIN_EMAIL = 'admin@example.test';
  process.env.ADMIN_TOTP_SECRETS = JSON.stringify({ 'admin@example.test': totpSecret });
  process.env.ADMIN_GEO_PROXY_TOKEN = geoToken;
  process.env.NEXT_PUBLIC_CONTACT_REQUESTS_ENABLED = '1';
  state.headers = new Headers({ 'x-skm-geo-token': geoToken, 'x-skm-country': 'RU', 'x-skm-client-ip': '192.0.2.20' });

  const db = load('lib/db.ts');
  const passwordLib = load('lib/password.ts');
  await db.ensureDb();
  const admin = await db.upsertUserByEmail('admin@example.test');
  assert.equal(await db.setAdminPanelPassword(admin.id, await passwordLib.hashPassword(password)), true);
  await db.dbRun("INSERT INTO contact_requests(name,phone,comment,status) VALUES(?,?,?,?)", ['DR Synthetic', '+79990000001', 'dr rehearsal contact', 'new']);
  await db.dbRun("INSERT INTO service_uploads(id,mime,data,byte_size,owner_id,created_at) VALUES(?,?,?,?,?,?)", ['dr-upload.png', 'image/png', png, png.length, admin.id, Date.now()]);
  await db.dbExec("INSERT INTO mailbox_sync_state(mailbox,folder,uidvalidity,live_uid,backfill_high,coverage) VALUES('i@ooo-skmoscow.ru','INBOX',1,0,0,'[]'::jsonb)");

  const expected = {
    contacts: Number((await db.dbGet('SELECT COUNT(*) AS n FROM contact_requests')).n),
    uploadSha: crypto.createHash('sha256').update(png).digest('hex'),
  };

  const backupStarted = Date.now();
  docker(['exec', container, 'pg_dump', '-U', labUser, '-d', sourceDb, '--format=custom', '--no-password', '-f', `/tmp/${dumpName}`]);
  docker(['cp', `${container}:/tmp/${dumpName}`, hostDump]);
  const dumpMs = Date.now() - backupStarted;
  const backupAt = Date.now();

  const restoreStarted = Date.now();
  docker(['cp', hostDump, `${container}:/tmp/${dumpName}`]);
  docker(['exec', container, 'pg_restore', '-U', labUser, '-d', targetDb, '--no-owner', '--no-privileges', `/tmp/${dumpName}`]);
  const restoreMs = Date.now() - restoreStarted;

  const restored = await query(targetDb, `SELECT
    (SELECT COUNT(*) FROM contact_requests) AS contacts,
    (SELECT COUNT(*) FROM service_uploads WHERE id='dr-upload.png') AS uploads,
    (SELECT COUNT(*) FROM mailbox_sync_state) AS mailbox`);
  assert.equal(Number(restored.rows[0].contacts), expected.contacts);
  assert.equal(Number(restored.rows[0].uploads), 1);
  assert.equal(Number(restored.rows[0].mailbox), 1);

  const childEnv = {
    ...process.env,
    POSTGRES_URL: dbUrl(targetDb),
    AUTH_SECRET: authSecret,
    ADMIN_EMAIL: 'admin@example.test',
    ADMIN_TOTP_SECRETS: JSON.stringify({ 'admin@example.test': totpSecret }),
    ADMIN_GEO_PROXY_TOKEN: geoToken,
    NEXT_PUBLIC_CONTACT_REQUESTS_ENABLED: '1',
  };
  const authCheck = JSON.parse(execFileSync(process.execPath, ['tests/dr-auth-check.cjs'], { cwd: process.cwd(), env: childEnv, encoding: 'utf8' }));
  assert.equal(authCheck.auth, true);
  assert.equal(authCheck.contacts, expected.contacts);
  assert.equal(authCheck.upload_sha256, expected.uploadSha);
  assert.equal(authCheck.mail_tables, true);
  assert.equal(authCheck.claimed_jobs, 0);

  const appStarted = Date.now();
  app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-p', '3104'], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: 'ignore',
    windowsHide: true,
  });
  await waitForHealth(app, Date.now() + 30000);
  const appReadyMs = Date.now() - appStarted;
  const rtoMs = dumpMs + restoreMs + appReadyMs;
  const rpoSeconds = Math.max(0, Math.round((restoreStarted - backupAt) / 1000));

  console.log(JSON.stringify({
    ok: true,
    source_database: sourceDb,
    target_database: targetDb,
    contacts: expected.contacts,
    upload_sha256: expected.uploadSha,
    mail_tables: true,
    auth: true,
    dump_ms: dumpMs,
    restore_ms: restoreMs,
    app_ready_ms: appReadyMs,
    rto_ms: rtoMs,
    rpo_seconds: rpoSeconds,
    dump_bytes: fs.statSync(hostDump).size,
  }));
}

async function cleanup() {
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    await new Promise(resolve => setTimeout(resolve, 1000));
    if (app.exitCode === null) app.kill('SIGKILL');
  }
  try { if (root) { await root.query(`DROP DATABASE IF EXISTS ${sourceDb} WITH (FORCE)`); await root.query(`DROP DATABASE IF EXISTS ${targetDb} WITH (FORCE)`); } } catch {}
  try { if (root) await root.end(); } catch {}
  try { fs.rmSync(temp, { recursive: true, force: true }); } catch {}
  try { docker(['exec', container, 'rm', '-f', `/tmp/${dumpName}`]); } catch {}
}

main().then(async () => { await cleanup(); }, async error => { console.error(error.stack || error.message); await cleanup(); process.exitCode = 1; });

