import test from 'node:test';
import assert from 'node:assert/strict';
import {analyticsPath} from '../lib/analytics-policy.ts';
test('only canonical public pages can initialize analytics', () => {
  for (const p of ['/', '/services', '/services/remont-chillerov', '/contacts', '/politika']) assert.equal(analyticsPath(p),p);
});
test('admin, API, Mini App, unknown paths and query strings are excluded', () => {
  for (const p of ['/admin','/admin/requests','/login','/telegram','/telegram/requests/11','/api/contact','/account','/contacts?email=private@example.org','/services/secret/extra','/unknown']) assert.equal(analyticsPath(p),null);
});
