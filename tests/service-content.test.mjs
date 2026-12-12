import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serviceContent } from '../lib/service-content.ts';
import { serviceGuide } from '../lib/service-guides.ts';

const slugs = [...readFileSync(new URL('../lib/services.ts', import.meta.url), 'utf8')
  .matchAll(/slug: "([^"]+)"/g)].map(match => match[1]);

test('every catalog service has its own scope, workflow, acceptance and useful request inputs', () => {
  assert.equal(slugs.length, 12);
  const fallback = serviceContent('custom-admin-service');
  const entries = slugs.map(serviceContent);
  for (const entry of entries) {
    assert.notDeepEqual(entry, fallback);
    assert(entry.boundaries.trim());
    assert(entry.sequence.length > 0 && entry.sequence.every(item => item.trim()));
    assert(entry.acceptance.length > 0 && entry.acceptance.every(item => item.trim()));
  }
  for (const field of ['boundaries', 'sequence', 'acceptance']) {
    assert.equal(new Set(entries.map(entry => JSON.stringify(entry[field]))).size, slugs.length);
  }
  const inputs = slugs.map(slug => serviceGuide({
    slug, title: '', included: [], estimatedDuration: '',
  }).prepare);
  assert.equal(new Set(inputs).size, slugs.length);
});

test('custom and reserved slugs get general guidance without unrelated technical claims', () => {
  const fallback = serviceContent('new-admin-service');
  for (const slug of ['', 'constructor', '__proto__', 'toString', 'montazh-fankoylov/extra']) {
    assert.deepEqual(serviceContent(slug), fallback);
  }
  assert.match(fallback.boundaries, /актуальным перечнем работ/);
  assert.doesNotMatch(JSON.stringify(fallback), /хладагент|чиллер|класс чистоты/);
});

test('acceptance guidance distinguishes incomplete checks from confirmed results', () => {
  assert.match(serviceContent('montazh-fankoylov').acceptance.join(' '), /отложенную/);
  assert.match(serviceContent('montazh-i-puskonaladka-chillerov').acceptance.join(' '), /границы испытания/);
  assert.match(serviceContent('diagnostika-holodosnabzheniya').acceptance.join(' '), /не означает отсутствия неисправности/);
  assert.match(serviceContent('mikroklimat-v-chistyh-pomeshcheniyah').boundaries, /не заменяют аттестацию/);
  assert.match(serviceContent('balansirovka-i-naladka-ventilyacii').boundaries, /крильчатки|крыльчатки/);
});
