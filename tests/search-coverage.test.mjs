import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { load } from './module-loader.cjs';

const { services } = load('lib/services.ts');
const { articles } = load('lib/articles.ts');
const { siteConfig } = load('lib/site-config.ts');
const { organizationJsonLd, websiteJsonLd } = load('lib/structured-data.ts');
const { analyticsPath } = load('lib/analytics-policy.ts');

test('articles cover the full catalogue, link only to real services and supply relevant local images', () => {
  const links = new Set(articles.flatMap(a => a.serviceSlugs));
  assert.deepEqual(links, new Set(services.map(service => service.slug)));
  assert.equal(articles.length, 9);
  for (const article of articles) {
    assert.equal(new Set(article.serviceSlugs).size, article.serviceSlugs.length);
    assert.ok(article.sources.length > 0);
    assert.match(article.image.url, /^\/services\/[a-z0-9-]+\.jpg$/);
    assert.ok(article.image.alt.trim().length > 8);
    assert.equal(readFileSync('public' + article.image.url).subarray(0, 3).toString('hex'), 'ffd8ff');
  }
});

test('each public worksheet belongs to exactly one guide and is outside the analytics page list', () => {
  const guides = articles.filter(a => a.download);
  assert.equal(guides.length, 3);
  assert.equal(new Set(guides.map(a => a.download)).size, guides.length);
  for (const guide of guides) {
    const file = '/documents/' + guide.slug + '.xlsx';
    assert.equal(analyticsPath(file), null);
    assert.equal(readFileSync('public' + file).subarray(0,4).toString('hex'), '504b0304');
  }
});

test('the publisher is the same business as the contact page, with weekday office hours', () => {
  const business = organizationJsonLd();
  const website = websiteJsonLd();
  assert.equal(website.publisher['@id'],business['@id']);
  assert.equal(website.name,siteConfig.shortName);
  assert.equal(website.alternateName,siteConfig.businessName);
  assert.ok(business.alternateName.includes(website.name));
  assert.equal(business.address.streetAddress,siteConfig.office.address);
  assert.match(business.address.streetAddress,/Ракетный.*16.*7.*714/);
  assert.equal(business.hasMap,siteConfig.office.mapUrl);
  assert.match(business.hasMap,/^https:\/\/yandex\.ru\/maps\/org\/servis_kompressornykh_mashin\/10730181897\/$/);
  assert.equal(business.openingHoursSpecification.opens,'09:00');
  assert.equal(business.openingHoursSpecification.closes,'18:00');
  assert.deepEqual(business.openingHoursSpecification.dayOfWeek,['Monday','Tuesday','Wednesday','Thursday','Friday']);
});

function checkPreview(meta, path, type = 'website') {
  const og = meta.openGraph;
  assert.equal(og?.url, path, path);
  assert.equal(meta.alternates.canonical, path);
  assert.equal(og.type, type, path);
  assert.equal(og.title, meta.title, path);
  assert.equal(og.siteName, siteConfig.shortName, path);
  assert.equal(og.locale, 'ru_RU', path);
  assert.ok(og.description?.trim() && og.images[0]?.url && og.images[0]?.alt, path);
}

test('each public entry point and document shares its own canonical URL and title', () => {
  for (const path of ['/', '/services', '/contacts', '/polezno', '/politika', '/soglasie']) {
    const { metadata } = load('app' + (path === '/' ? '' : path) + '/page.tsx');
    checkPreview(metadata, path);
  }
});

test('each service preview uses the specific service title and image', async t => {
  const db = load('lib/services-db.ts');
  t.mock.method(db, 'getPublicServiceBySlug', async slug => services.find(s => s.slug === slug) ?? null);
  const { generateMetadata } = load('app/services/[slug]/page.tsx');
  for (const { slug, image } of services) {
    const meta = await generateMetadata({ params: Promise.resolve({ slug }) });
    checkPreview(meta, '/services/' + slug);
    assert.equal(meta.openGraph.images[0].url, image);
  }
  const missing = await generateMetadata({ params: Promise.resolve({ slug: 'no-such-service' }) });
  assert.equal(missing.robots.index, false);
});

test('guides keep their article type and topic-specific previews', async () => {
  const { generateMetadata } = load('app/polezno/[slug]/page.tsx');
  for (const { slug, image } of articles) {
    const meta = await generateMetadata({ params: Promise.resolve({ slug }) });
    checkPreview(meta, '/polezno/' + slug, 'article');
    assert.equal(meta.openGraph.images[0].url, image.url);
  }
});

test('IndexNow proof matches its file name and is excluded from page analytics', () => {
  const keys = readdirSync('public').filter(name => /^[a-f0-9]{32}\.txt$/.test(name));
  assert.equal(keys.length, 1);
  assert.equal(readFileSync('public/' + keys[0], 'utf8'),keys[0].slice(0,-4));
  assert.equal(analyticsPath('/' + keys[0]), null);
});
