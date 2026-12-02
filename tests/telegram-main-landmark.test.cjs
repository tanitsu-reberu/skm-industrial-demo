/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

test('Telegram fallback renders a main landmark', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'components', 'telegram', 'bot-fallback.tsx'), 'utf8');
  assert.match(source, /return <main className=\{styles\.fallback\}/);
  assert.match(source, /<\/main>;/);
  assert.doesNotMatch(source, /return <section className=\{styles\.fallback\}/);
});
