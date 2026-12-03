import test from 'node:test';
import assert from 'node:assert/strict';
import {analyticsPath, createAnalyticsConsent, readAnalyticsConsent, analyticsConsentTtlMs} from '../lib/analytics-policy.ts';
test('only canonical public pages can initialize analytics', () => {
  for (const p of ['/', '/services', '/services/remont-chillerov', '/contacts', '/politika']) assert.equal(analyticsPath(p),p);
});
test('admin, API, Mini App, unknown paths and query strings are excluded', () => {
  for (const p of ['/admin','/admin/requests','/login','/telegram','/telegram/requests/11','/api/contact','/account','/contacts?email=private@example.org','/services/secret/extra','/unknown']) assert.equal(analyticsPath(p),null);
});

test('both choices persist for 30 days and expire without enabling analytics', () => {
  for (const choice of ['allow','deny']) {
    const consent=createAnalyticsConsent(choice,1000);
    assert.equal(consent.expiresAt,1000+analyticsConsentTtlMs);
    assert.deepEqual(readAnalyticsConsent(JSON.stringify(consent),1001),consent);
    assert.equal(readAnalyticsConsent(JSON.stringify(consent),consent.expiresAt),null);
  }
});

test('legacy choices migrate, malformed and future-invalid receipts are rejected', () => {
  assert.equal(readAnalyticsConsent('allow',1000).choice,'allow');
  assert.equal(readAnalyticsConsent('deny',1000).choice,'deny');
  for(const raw of [null,'','invalid','{}','null',JSON.stringify({choice:'yes',expiresAt:2000}),JSON.stringify({choice:'allow',expiresAt:1000+analyticsConsentTtlMs+1})]) assert.equal(readAnalyticsConsent(raw,1000),null);
});
