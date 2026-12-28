/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const test = require('node:test');
const ts = require('typescript');
const vm = require('node:vm');
const { load, root } = require('./module-loader.cjs');
const app = path.join(root, 'app');
function pages(directory = app) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? pages(file) : entry.name === 'page.tsx' ? [file] : [];
  });
}
function publicPath(file) {
  const parts = path.relative(app, path.dirname(file)).split(path.sep).filter(part => part && !/^\(.*\)$/.test(part));
  return '/' + parts.join('/');
}
function loadingAncestors(file) {
  const boundaries = [];
  for (let directory = path.dirname(file); ; directory = path.dirname(directory)) {
    for (const ext of ['js', 'jsx', 'ts', 'tsx']) {
      const loading = path.join(directory, 'loading.' + ext);
      if (fs.existsSync(loading)) boundaries.push(path.relative(app, loading).replaceAll(path.sep, '/'));
    }
    if (directory === app) return boundaries;
    assert(directory.startsWith(app + path.sep));
  }
}

test('route grouping preserves every public page URL without duplicate matches', () => {
  const paths = pages().map(publicPath).sort();
  assert.deepEqual(paths, ['/', '/admin', '/admin/telegram', '/contacts', '/login', '/politika', '/polezno', '/polezno/[slug]', '/services', '/services/[slug]', '/soglasie', '/soglasie-administratora', '/telegram'].sort());
  assert.equal(new Set(paths).size, paths.length);
  assert(fs.existsSync(path.join(app, 'layout.tsx')));
});

test('detail existence lookup has no ancestor or leaf automatic loading boundary', () => {
  const detail = pages().find(file => publicPath(file) === '/services/[slug]');
  assert(detail);
  assert.deepEqual(loadingAncestors(detail), []);
  assert.equal(path.relative(app, detail).replaceAll(path.sep, '/'), 'services/[slug]/page.tsx');
});

test('public pages have no automatic loading boundary while admin and login retain their group fallback', () => {
  for (const file of pages()) {
    const route = publicPath(file);
    const localPath = path.relative(app, file).replaceAll(path.sep, '/');
    if (['/admin', '/login'].includes(route)) {
      assert.deepEqual(loadingAncestors(file), ['(with-loading)/loading.tsx'], route);
      assert.equal(localPath, '(with-loading)' + route + '/page.tsx');
    } else {
      assert.deepEqual(loadingAncestors(file), [], route + ' must not require a streaming reveal script');
      assert.equal(localPath, route === '/' ? 'page.tsx' : route.slice(1) + '/page.tsx');
    }
  }
});

test('moved pages retain resolvable relative dependencies, including lawyer-approved JSON', () => {
  const config = ts.readConfigFile(path.join(root, 'tsconfig.json'), ts.sys.readFile);
  assert.equal(config.error, undefined);
  const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
  for (const file of pages()) {
    const imports = ts.preProcessFile(fs.readFileSync(file, 'utf8'), true, true).importedFiles;
    for (const imported of imports.filter(item => item.fileName.startsWith('.') || item.fileName.startsWith('@/'))) {
      const resolved = ts.resolveModuleName(imported.fileName, file, options, ts.sys).resolvedModule;
      assert(resolved, path.relative(root, file) + ': missing relative dependency ' + imported.fileName);
    }
  }
});

function pageWithLookup(file, getPublicServices) {
  const filename = path.join(root, file);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: filename,
  }).outputText;
  const fixtureModule = { exports: {} };
  const localRequire = name => {
    // Substitute only the database boundary; execute maintained route/component logic.
    if (name === '@/lib/services-db') return { getPublicServices };
    if (name.startsWith('@/')) {
      const base = name.slice(2);
      const suffix = ['.ts', '.tsx'].find(ext => fs.existsSync(path.join(root, base + ext)));
      assert(suffix, 'Unresolved dependency ' + name);
      return load(base + suffix);
    }
    return require(name);
  };
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(
    localRequire, fixtureModule, fixtureModule.exports);
  return fixtureModule.exports.default;
}

test('catalog resolves data before returning its synchronous child directly, without a streaming boundary', async () => {
  let resolveServices;
  let calls = 0;
  const lookup = new Promise(resolve => { resolveServices = resolve; });
  const page = pageWithLookup('app/services/page.tsx', () => { calls++; return lookup; });
  let settled = false;
  const pending = page().then(value => { settled = true; return value; });
  await Promise.resolve();
  assert.equal(calls, 1);
  assert.equal(settled, false, 'No catalogue shell before data is available');
  const services = [{ ...load('lib/services.ts').services[0], slug: 'fixture-only', title: 'Resolved fixture',
    seoKeywords: 'editor-only', updatedAt: '2026-12-28', sortOrder: 10 }];
  resolveServices(services);
  const catalog = await pending;
  assert.notEqual(catalog.type, React.Suspense);
  assert.equal(catalog.props.services, services);
  assert.equal(typeof catalog.type, 'function');
  const body = catalog.type(catalog.props);
  assert.equal(body.then, undefined, 'Child cannot suspend on its own database lookup');
  function descendants(node) {
    if (Array.isArray(node)) return node.flatMap(descendants);
    return node?.props ? [node, ...descendants(node.props.children)] : [];
  }
  const tree = descendants(body);
  assert(!tree.some(node => node.type === React.Suspense));
  assert(tree.some(node => node.type === 'h1'));
  const filter = tree.find(node => node.type === load('components/service-filter.tsx').ServiceFilter);
  assert(filter);
  const {slug, title, shortDescription, category, price, estimatedDuration, image, included} = services[0];
  assert.deepEqual(filter.props.services, [{slug, title, shortDescription, category, price, estimatedDuration, image, included}]);
  assert.deepEqual(filter.props.categories, load('lib/services.ts').serviceCategories);
  assert.equal(calls, 1);
  // Render the actual resolved child through PageTransition/ServiceFilter, rather
  // than checking only the outer page element. Automatic route ancestors are
  // independently checked above; the production no-JS probe remains essential.
  const html = renderToStaticMarkup(body);
  assert.match(html, /<h1\b/);
  assert.match(html, /href="\/services\/fixture-only"/);
  assert(!/<[^>]+(?:hidden=""[^>]*id="S:|id="S:[^"]*"[^>]*hidden)/.test(html));
});

test('catalogue lookup failure rejects the page before any content is returned', async () => {
  const page = pageWithLookup('app/services/page.tsx', async () => { throw new Error('fixture lookup failed'); });
  await assert.rejects(page(), /fixture lookup failed/);
});

test('home awaits public services before returning its complete heading and native FAQ component tree', async () => {
  let resolveServices;
  const lookup = new Promise(resolve => { resolveServices = resolve; });
  const page = pageWithLookup('app/page.tsx', () => lookup);
  let settled = false;
  const pending = page().then(value => { settled = true; return value; });
  await Promise.resolve();
  assert.equal(settled, false);
  const services = [{ ...load('lib/services.ts').services[0], slug: 'fixture-only', title: 'Resolved fixture',
    seoKeywords: 'editor-only', updatedAt: '2026-12-28', sortOrder: 10 }];
  resolveServices(services);
  const body = await pending;
  function descendants(node) {
    if (Array.isArray(node)) return node.flatMap(descendants);
    return node?.props ? [node, ...descendants(node.props.children)] : [];
  }
  const tree = descendants(body);
  assert(tree.some(node => node.type === 'h1'));
  assert(tree.some(node => node.type === load('components/faq-section.tsx').FaqSection));
  assert(!tree.some(node => node.type === React.Suspense));
  const popular = tree.find(node => node.type === load('components/popular-services-grid.tsx').PopularServicesGrid);
  assert(popular);
  const {slug, title, shortDescription, category, price} = services[0];
  assert.deepEqual(popular.props.services, [{slug, title, shortDescription, category, price}]);
});
