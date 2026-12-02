import test from 'node:test';
import assert from 'node:assert/strict';
import {isAnalyticsGoal, contactLinkGoal} from '../lib/analytics-events.ts';
test('only fixed goal identifiers are allowed; arbitrary data is rejected', () => {
  assert.equal(isAnalyticsGoal('contact_request_success'),true);
  for (const value of ['private@example.org', {email:'private@example.org'}, '/admin', null, 'contact_request_success?name=Alice']) assert.equal(isAnalyticsGoal(value),false);
});
test('contact events expose only the action type, never contact details', () => {
  assert.equal(contactLinkGoal('tel:+79011860812'),'contact_phone_click');
  assert.equal(contactLinkGoal('mailto:private@example.org?body=secret'),'contact_email_click');
  assert.equal(contactLinkGoal('https://example.org/tel:+79011860812'),null);
  assert.equal(contactLinkGoal('/admin'),null);
});
