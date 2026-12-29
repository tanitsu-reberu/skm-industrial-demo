/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const { load, root } = require('./module-loader.cjs');
const { twoGisCsv } = load('lib/two-gis-feed.ts');
const { landingUrl } = load('lib/analytics-traffic.ts');
const services = load('lib/services.ts').services.map(s => ({
  ...s, isActive: true, priceUnit: '', description: 'private full row', seoKeywords: 'editor-only',
}));

function feedWith(getPublicServices) {
  const filename = path.join(root, 'app/feeds/2gis.csv/route.ts');
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, fileName: filename,
  }).outputText;
  const fixture = { exports: {} };
  const lookup = name => name === '@/lib/services-db' ? { getPublicServices } : load(name.slice(2) + '.ts');
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(lookup, fixture, fixture.exports);
  return fixture.exports.GET;
}

test('robots retains all public and private paths and cleans just the asset recovery marker', async () => {
  const robots = load('app/robots.txt/route.ts');
  const response = robots.GET();
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://service-skm.ru').replace(/\/+$/, '');
  assert.equal(robots.dynamic, 'force-static');
  assert.match(response.headers.get('Content-Type'), /^text\/plain/);
  assert.deepEqual((await response.text()).trim().split('\n').filter(Boolean), [
    'User-Agent: *', 'Allow: /', 'Allow: /services', 'Allow: /services/',
    'Disallow: /admin', 'Disallow: /account', 'Disallow: /login', 'Disallow: /checkout',
    'Disallow: /telegram', 'Disallow: /api/', 'Clean-param: __skm_assets /',
    'Host: ' + base, 'Sitemap: ' + base + '/sitemap.xml',
  ]);
  assert.match(load('lib/asset-recovery.ts').assetRecoveryScript, /retryParam = "__skm_assets"/);
});

test('feed publishes priced cards with real local JPEGs and approved attribution only', async () => {
  const response = await feedWith(async () => services)();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  assert.match(response.headers.get('Content-Type'), /^text\/csv/);
  const csv = await response.text();
  assert.doesNotMatch(csv, /editor-only|private full row|_next|api\/|utm_term/);
  const [header, ...lines] = csv.trim().split('\r\n');
  assert.equal(header, 'name;price;category;currencyId;url;picture;description');
  assert.equal(lines.length, 12);
  for (const [i, line] of lines.entries()) {
    const [, price, category, currency, link, image] = line.split(';');
    assert.equal(price, String(services[i].price));
    assert.equal(category, services[i].category);
    assert.equal(currency, 'RUB');
    assert.match(line, / — от [\d ]+ ₽;/);
    assert.match(line, /От [\d ]+ ₽\./);
    const url = new URL(link);
    assert.equal(url.pathname, '/services/' + services[i].slug);
    assert.equal(url.searchParams.get('utm_source'), '2gis');
    assert.equal(landingUrl(url.pathname, url.search), link);
    assert.match(image, /^https:\/\/service-skm\.ru\/services\/[a-z0-9-]+\.jpg$/);
    const file = fs.readFileSync(path.join(root, 'public', new URL(image).pathname));
    assert.equal(file.readUInt16BE(0), 0xffd8);
  }
});

test('price changes, hidden services, private fields, quotes and unapproved images', () => {
  const changed = { ...services[0], price: 46300, priceUnit: 'за узел',
    shortDescription: 'Проверяем "А";\r\nзатем\t"Б".', image: 'https://example.org/stale.jpg' };
  const body = twoGisCsv([changed, { ...services[1], isActive: false }, { ...services[2], slug: 'unreviewed' }]);
  assert.equal(body.trim().split('\r\n').length, 2);
  assert.match(body, /от 46 300 ₽ \(за узел\);46300;/);
  assert.ok(body.includes('Проверяем ""А""; затем ""Б"".'));
  assert.doesNotMatch(body, /example\.org|\.jpg|unreviewed|\t|85 000/);
  assert.ok(!body.includes(services[1].slug));
});

test('fail closed on DB outage, empty data, repeated or invalid rows without leaking detail', async () => {
  const a = services[0];
  const bad = [[], [a, a], [{ ...a, price: 0 }], [{ ...a, price: NaN }],
    [{ ...a, title: ' \t=1+1' }], [{ ...a, category: '@x' }], [{ ...a, title: '<b>Чиллер</b>' }]];
  for (const read of [async () => { throw Error('private'); }, ...bad.map(data => async () => data)]) {
    const response = await feedWith(read)();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.equal(response.headers.get('Retry-After'), '300');
    assert.equal(await response.text(), '');
  }
});
