/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { load, state } = require('./module-loader.cjs');

function form(values) {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, String(value));
  return data;
}

async function main() {
  process.env.ADMIN_EMAIL = 'admin@example.test';
  process.env.ADMIN_GEO_PROXY_TOKEN = process.env.ADMIN_GEO_PROXY_TOKEN || crypto.randomBytes(32).toString('base64url');
  state.headers = new Headers({
    'x-skm-geo-token': process.env.ADMIN_GEO_PROXY_TOKEN,
    'x-skm-country': 'RU',
    'x-skm-client-ip': '192.0.2.20',
  });

  const db = load('lib/db.ts');
  const auth = load('lib/auth.ts');
  const actions = load('lib/actions.ts');
  const admin = await db.dbGet('SELECT id, email FROM users WHERE email=?', ['admin@example.test']);
  assert(admin, 'restored admin missing');

  const secret = JSON.parse(process.env.ADMIN_TOTP_SECRETS)['admin@example.test'];
  const code = load('lib/totp.ts').authenticatorCode(secret, Math.floor(Date.now() / 30000));
  const totp = await actions.verifyAuthenticatorAction(form({ code, privacyConsent: 'on' }));
  assert.equal(totp.ok, true, totp.message);

  const panel = await actions.verifyAdminPanelPasswordAction(form({ password: 'Synthetic-password-2026!' }));
  assert.equal(panel.ok, true, panel.message);

  const user = await auth.getCurrentUser();
  assert.equal(user?.id, admin.id);
  assert.equal(await auth.hasAdminPanelAccess(admin.id), true);

  const contactCount = (await db.dbGet('SELECT COUNT(*) AS n FROM contact_requests')).n;
  const upload = await db.dbGet('SELECT data, mime FROM service_uploads WHERE id=?', ['dr-upload.png']);
  assert(upload, 'restored upload missing');
  const uploadSha = crypto.createHash('sha256').update(Buffer.from(upload.data)).digest('hex');
  const mailTables = (await db.dbGet("SELECT to_regclass('public.contact_reply_jobs') AS jobs, to_regclass('public.mailbox_sync_state') AS mailbox")).jobs;
  assert(mailTables, 'mail tables missing');
  const claims = await db.dbAll('SELECT * FROM skm_reply_claim()');

  console.log(JSON.stringify({
    auth: true,
    admin_id: admin.id,
    contacts: Number(contactCount),
    upload_sha256: uploadSha,
    mail_tables: true,
    claimed_jobs: claims.length,
  }));
}

main().catch(error => {
  console.error(JSON.stringify({ ok: false, code: error?.code || 'REHEARSAL_CHECK_FAILED' }));
  process.exitCode = 1;
});
