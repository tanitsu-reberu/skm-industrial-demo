import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './module-loader.cjs';

const { articles, getArticle } = load('lib/articles.ts');
const { services } = load('lib/services.ts');
const { serviceGuide } = load('lib/service-guides.ts');
const { serviceContent } = load('lib/service-content.ts');
const { generateMetadata } = load('app/polezno/[slug]/page.tsx');

test('seasonal and layout guides keep their URLs, publishing dates and five existing section destinations', async () => {
  for (const slug of ['podgotovka-chillera-k-sezonu', 'ventilyaciya-posle-pereplanirovki']) {
    const article = getArticle(slug);
    assert.equal(article.published, '2026-12-02');
    assert.equal(article.modified, '2026-12-30');
    assert.ok(article.sections.length >= 5);
    assert.equal(new Set(article.sections.map(x => x.title)).size, article.sections.length);
    assert.ok(article.sections.every(section => section.paragraphs.some(p => p.trim())));
    const meta = await generateMetadata({ params: Promise.resolve({ slug }) });
    assert.equal(meta.alternates.canonical, '/polezno/' + slug);
    assert.equal(meta.openGraph.publishedTime, article.published);
    assert.equal(meta.openGraph.modifiedTime, article.modified);
    assert.ok(article.sources.every(source => new URL(source.url).protocol === 'https:'));
  }
});

test('each decision has a specific next step and links the buyer to the corresponding guide', () => {
  const cases = [
    ['zapravka-i-obsluzhivanie-chillerov', 'smeta-na-zapravku-chillera', /кг|килограмм/, /контур/],
    ['modernizaciya-ventilyacii-i-holodosnabzheniya', 'ventilyaciya-posle-pereplanirovki', /наладк/, /останов/],
  ];
  for (const [slug, articleSlug, scope, constraint] of cases) {
    const service = services.find(item => item.slug === slug);
    assert.ok(getArticle(articleSlug).serviceSlugs.includes(service.slug));
    const guide = serviceGuide(service);
    const rows = guide.brief.rows;
    assert.equal(new Set(rows.map(([label]) => label)).size, 3);
    const delivery = serviceContent(slug);
    const text = [...rows.flat(), ...delivery.sequence, ...delivery.acceptance].join(' ');
    assert.match(text, scope);
    assert.match(text, constraint);
    assert.equal(guide.faq.length, 3);
    if (slug === 'zapravka-i-obsluzhivanie-chillerov') {
      const example = guide.faq.find(entry => /5 кг/.test(entry.answer));
      assert.ok(example, 'The estimate needs a worked example with the same assumed mass');
      const [needed, included, extra] = Array.from(example.answer.matchAll(/(\d+) кг/g), m => Number(m[1]));
      assert.equal(needed - included, extra, 'Charge only for the excess in a package estimate');
    }
    assert.doesNotMatch(service.description, /под новые арендаторов/);
  }
});

test('a worked example stays identifiable and distinct from an actual customer case', () => {
  const maintenance = getArticle('podgotovka-chillera-k-sezonu');
  const layout = getArticle('ventilyaciya-posle-pereplanirovki');
  for (const guide of [maintenance, layout]) {
    const text = guide.sections.flatMap(s => s.paragraphs).join(' ');
    assert.match(text, /условный пример/i);
    assert.ok(guide.sources.length >= 2);
    assert.ok(guide.sections.some(s => s.items?.length >= 3));
  }
  assert.equal(new Set(articles.map(a => a.description)).size, articles.length);
});
