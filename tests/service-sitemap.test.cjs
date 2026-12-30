/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const { load, root } = require('./module-loader.cjs');
const { serviceContentModifiedAt, latestValidModifiedAt } = load('lib/service-content.ts');
const editorial = '2026-12-29T00:00:00.000Z';
const revised = '2026-12-30T00:00:00.000Z';
const reviewedSlugs = new Set([
  'zapravka-i-obsluzhivanie-chillerov',
  'modernizaciya-ventilyacii-i-holodosnabzheniya',
]);
const expectedDate = slug => reviewedSlugs.has(slug) ? revised : editorial;

function sitemapWithLookup(getPublicServices) {
  const filename = path.join(root, 'app/sitemap.ts');
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename,
  }).outputText;
  const fixture = { exports: {} };
  const localRequire = name => name === '@/lib/services-db' ? { getPublicServices }
    : load(name.slice(2) + '.ts');
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(localRequire, fixture, fixture.exports);
  return fixture.exports.default;
}

test('editorial timestamp applies only to the twelve actual content slugs', () => {
  const services = load('lib/services.ts').services;
  assert.equal(services.length, 12);
  for (const service of services) {
    assert.equal(serviceContentModifiedAt(service.slug), expectedDate(service.slug), service.slug);
  }
  for (const slug of ['custom', '', 'constructor', '__proto__', 'toString']) {
    assert.equal(serviceContentModifiedAt(slug), undefined);
  }
});

test('latest valid timestamp ignores invalid and absent inputs, preserving epoch and newer DB dates', () => {
  assert.equal(latestValidModifiedAt(undefined, null, '', 'invalid'), undefined);
  assert.equal(latestValidModifiedAt('1970-01-01T00:00:00.000Z').getTime(), 0);
  assert.equal(latestValidModifiedAt('invalid', editorial).toISOString(), editorial);
  assert.equal(latestValidModifiedAt(editorial, '2026-12-30T04:05:06Z').toISOString(), '2026-12-30T04:05:06.000Z');
});

test('sitemap dates only edited public pages, dated articles and services with known changes', async () => {
  const known = load('lib/services.ts').services.map(service => service.slug);
  const fixtures = known.map((slug, index) => ({ slug, updatedAt: index === 0 ? '2026-12-30T04:05:06Z' : index === 1 ? 'invalid' : '2026-11-22T00:00:00Z' }));
  fixtures.push({ slug: 'custom-valid', updatedAt: '2026-11-22T00:00:00Z' }, { slug: 'custom-invalid', updatedAt: 'invalid' }, { slug: 'constructor' });
  const result = await sitemapWithLookup(async () => fixtures)();
  for (const service of fixtures) {
    const entry = result.find(item => new URL(item.url).pathname === '/services/' + service.slug);
    assert(entry);
    const expected = known.includes(service.slug) ? service.slug === known[0] ? '2026-12-30T04:05:06.000Z' : expectedDate(service.slug)
      : service.slug === 'custom-valid' ? '2026-11-22T00:00:00.000Z' : undefined;
    assert.equal(entry.lastModified?.toISOString(), expected, service.slug);
    assert.equal(Object.hasOwn(entry, 'lastModified'), expected !== undefined);
  }
  for (const entry of result.filter(item => !new URL(item.url).pathname.startsWith('/services/'))) {
    const article = load('lib/articles.ts').articles.find(item => new URL(entry.url).pathname === '/polezno/' + item.slug);
    if (article) assert.equal(entry.lastModified.toISOString(), new Date(article.modified ?? article.published).toISOString());
    else if (['/', '/polezno', '/contacts'].includes(new URL(entry.url).pathname)) {
      assert.equal(entry.lastModified.toISOString(), new URL(entry.url).pathname === '/polezno' ? revised : editorial, entry.url);
    } else assert.equal(Object.hasOwn(entry, 'lastModified'), false);
  }
});

test('sitemap still propagates lookup failure and supports an intentionally empty catalogue', async () => {
  await assert.rejects(sitemapWithLookup(async () => { throw new Error('lookup unavailable'); })(), /lookup unavailable/);
  const result = await sitemapWithLookup(async () => [])();
  assert(result.length > 0);
  assert(!result.some(item => new URL(item.url).pathname.startsWith('/services/')));
});
