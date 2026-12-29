/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');
const { load, root } = require('./module-loader.cjs');

const services = load('lib/services.ts').services.map(service => ({ ...service, gallery: [] }));
const articles = load('lib/articles.ts').articles;
const serviceGuide = load('lib/service-guides.ts').serviceGuide;
const serviceContent = load('lib/service-content.ts').serviceContent;
const filename = path.join(root, 'app/services/[slug]/page.tsx');
const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
    esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: filename,
}).outputText;
const fixture = { exports: {} };
function localRequire(name) {
  // Only public catalogue reads are replaced. Execute real presentation and content.
  if (name === '@/lib/services-db') return {
    getPublicServices: async () => services,
    getPublicServiceBySlug: async slug => services.find(service => service.slug === slug),
  };
  if (name.startsWith('@/')) {
    const file = ['.ts', '.tsx'].map(ext => name.slice(2) + ext).find(file => fs.existsSync(path.join(root, file)));
    assert(file, name);
    return load(file);
  }
  return require(name);
}
vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(localRequire, fixture, fixture.exports);

async function resolveJsonLd(node) {
  if (Array.isArray(node)) return Promise.all(React.Children.toArray(node).map(resolveJsonLd));
  if (!React.isValidElement(node)) return node;
  // React's synchronous SSR renderer cannot await the existing RSC JsonLd component.
  if (node.type === load('components/json-ld.tsx').JsonLd) return React.cloneElement(await node.type(node.props), { key: node.key });
  if (node.props.children === undefined) return node;
  return React.cloneElement(node, { children: await resolveJsonLd(node.props.children) });
}

test('all twelve service pages keep readable SSR content, native FAQ fallback, prices, images and destinations', async () => {
  assert.equal(services.length, 12);
  for (const service of services) {
    const html = renderToStaticMarkup(await resolveJsonLd(await fixture.exports.default({ params: Promise.resolve({ slug: service.slug }) })));
    const text = html.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&#x27;', "'").replaceAll('&quot;', '"');
    const guide = serviceGuide(service);
    const content = serviceContent(service.slug);
    const brief = guide.brief;
    assert.ok(brief, service.slug);
    assert.equal(text.split(brief.cta).length - 1, 2, service.slug + ': two contact actions');
    assert.equal(brief.rows.length, 3);
    for (const value of [brief.heading, ...brief.rows.flat()]) assert(text.includes(value), service.slug + ': ' + value);
    assert.equal(new Set(brief.related).size, 3);
    for (const slug of brief.related) {
      assert.notEqual(slug, service.slug);
      assert(services.some(other => other.slug === slug), 'Unknown related service ' + slug);
      assert(html.includes('href="/services/' + slug + '"'), service.slug + ': related ' + slug);
    }
    for (const value of [service.title, service.description, ...service.included,
      ...guide.situations, ...guide.costFactors, guide.prepare, content.boundaries,
      ...content.sequence, ...content.acceptance, ...guide.faq.flatMap(item => [item.question, item.answer])]) {
      assert(text.includes(value), service.slug + ': missing original content ' + value);
    }
    assert(text.includes('от ' + load('lib/utils.ts').formatMoney(service.price)), service.slug + ': original price');
    assert.equal((html.match(/<h1\b/g) ?? []).length, 1);
    assert(html.includes('id="service-questions"'));
    assert(html.includes('<noscript>'));
    assert.equal((html.match(/<details\b/g) ?? []).length, guide.faq.length);
    assert.equal((html.match(/role="region"/g) ?? []).length, guide.faq.length);
    assert(html.includes(encodeURIComponent(service.image)), 'Original service image must remain');
    for (const article of articles.filter(article => article.serviceSlugs.includes(service.slug))) {
      assert(html.includes('href="/polezno/' + article.slug + '"'));
      assert(text.includes(article.description));
    }
    assert(!/<a\b[^>]*>[^]*?<a\b/.test(html.split('</a>')[0]), 'No nested anchor in first link');
    const metadata = await fixture.exports.generateMetadata({ params: Promise.resolve({ slug: service.slug }) });
    assert.equal(metadata.alternates.canonical, '/services/' + service.slug);
    const schema = load('lib/structured-data.ts').serviceJsonLd(service);
    assert.equal(schema.serviceType, service.title);
    assert.deepEqual(schema.areaServed, ['Москва', 'Московская область']);
  }
});

test('each of the twelve services has its own questions and there is a safe fallback for new catalogue entries', () => {
  const faqs = services.flatMap(service => serviceGuide(service).faq);
  assert.equal(faqs.length, 36);
  for (const field of ['question', 'answer']) assert.equal(new Set(faqs.map(item => item[field])).size, 36);
  for (const slug of ['new-service', 'constructor', '__proto__']) {
    const guide = serviceGuide({...services[0],slug});
    assert.equal(guide.brief, undefined);
    assert.equal(guide.faq.length, 2);
    assert(guide.faq[0].answer.includes(services[0].included[0]));
  }
});

test('air balance worked example keeps the total flow and explains opposite room deviations', () => {
  const article = articles.find(item => item.slug === 'ventilyaciya-slabo-tyanet');
  assert(article.modified > article.published);
  const readings = article.sections.find(s => s.readings).readings;
  assert.equal(readings.reduce((sum,r) => sum + r.design, 0), 500);
  assert.equal(readings.reduce((sum,r) => sum + r.measured, 0), 500);
  assert.deepEqual(readings.map(r => r.measured - r.design), [-90,90]);
});
