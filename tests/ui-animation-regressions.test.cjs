/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ts = require('typescript');
const postcss = require('postcss');
const tailwind = require('tailwindcss');
const root = path.resolve(__dirname, '..');

// Transpile maintained components, including their real utilities and child markup.
// Browser services are deterministic boundaries; no database, browser or network.
function loader(overrides = {}, globals = {}) {
  const cache = new Map();
  function load(file) {
    const filename = path.join(root, file);
    if (cache.has(filename)) return cache.get(filename).exports;
    const fixtureModule = { exports: {} };
    cache.set(filename, fixtureModule);
    const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
        esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX }, fileName: filename,
    }).outputText;
    function localRequire(name) {
      if (Object.hasOwn(overrides, name)) return overrides[name];
      if (name.startsWith('@/')) {
        assert(!/actions|services-db|\/db$/.test(name), 'Unexpected server dependency ' + name);
        const base = name.slice(2);
        const suffix = ['.ts', '.tsx'].find(ext => fs.existsSync(path.join(root, base + ext)));
        assert(suffix, name);
        return load(base + suffix);
      }
      return require(name);
    }
    vm.runInNewContext('(function(require,module,exports){' + code + '\n})', globals,
      { filename })(localRequire, fixtureModule, fixtureModule.exports);
    return fixtureModule.exports;
  }
  return load;
}

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree?.props) return [];
  return [tree, ...nodes(tree.props.children)];
}

// Small hook host for source effect/timer lifecycle tests. It executes callbacks
// and dependency cleanups; real React SSR below independently checks initial HTML.
// This does not claim to emulate browser focus, layout or React scheduling.
function runtime({ reduced = false, onSegment = () => {} } = {}) {
  let now = 0, nextId = 1, cursor = 0, dirty = false, component, props, tree;
  const slots = [], pending = [], tasks = new Map(), listeners = new Map(), observers = [];
  const media = new Map();
  function matchMedia(query) {
    if (!media.has(query)) {
      const callbacks = new Set();
      media.set(query, { matches: query.includes('reduced-motion') && reduced,
        addEventListener: (_, fn) => callbacks.add(fn), removeEventListener: (_, fn) => callbacks.delete(fn), callbacks });
    }
    return media.get(query);
  }
  const addEventListener = (name, fn) => {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
  };
  const removeEventListener = (name, fn) => listeners.get(name)?.delete(fn);
  const schedule = (fn, delay, interval = false) => {
    const id = nextId++; tasks.set(id, { fn, at: now + delay, delay, interval }); return id;
  };
  const window = { performance: { now: () => now }, innerHeight: 800, location: { origin: 'https://fixture.invalid', pathname: '/services' }, matchMedia, addEventListener, removeEventListener,
    setTimeout: (fn, delay) => schedule(fn, delay), clearTimeout: id => tasks.delete(id),
    setInterval: (fn, delay) => schedule(fn, delay, true), clearInterval: id => tasks.delete(id),
    requestAnimationFrame: fn => schedule(fn, 16), cancelAnimationFrame: id => tasks.delete(id) };
  class Element {
    getBoundingClientRect() { return { top: 1000 }; }
    contains(target) { return this === target; }
    focus() { document.activeElement = this; }
    querySelectorAll() { return []; }
  }
  const document = { body: { style: { overflow: '' } }, activeElement: new Element(),
    addEventListener, removeEventListener };
  class IntersectionObserver {
    constructor(callback) { this.callback = callback; this.connected = true; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.connected = false; }
    enter(value) { if (this.connected) { this.callback([{ isIntersecting: value }]); flush(); } }
  }
  function useState(initial) {
    const i = cursor++;
    if (!slots[i]) slots[i] = { value: typeof initial === 'function' ? initial() : initial };
    return [slots[i].value, value => {
      const next = typeof value === 'function' ? value(slots[i].value) : value;
      if (!Object.is(next, slots[i].value)) { slots[i].value = next; dirty = true; }
    }];
  }
  function useEffect(fn, deps) {
    const i = cursor++;
    const previous = slots[i];
    if (!previous || !deps || deps.some((item, index) => !Object.is(item, previous.deps[index]))) {
      pending.push(() => { previous?.cleanup?.(); slots[i] = { deps, cleanup: fn() }; });
    }
  }
  const hooks = { ...React, useState, useEffect, useLayoutEffect: useEffect,
    useMemo(fn, deps) {
      const i = cursor++;
      if (!slots[i] || deps.some((item, index) => !Object.is(item, slots[i].deps[index]))) {
        slots[i] = { deps, value: fn() };
      }
      return slots[i].value;
    },
    useId() { const i = cursor++; if (!slots[i]) slots[i] = { value: 'fixture-' + i }; return slots[i].value; },
    useRef(initial) { const i = cursor++; if (!slots[i]) slots[i] = { current: initial }; return slots[i]; },
    useSyncExternalStore(subscribe, getSnapshot) {
      useEffect(() => subscribe(() => { dirty = true; }), [subscribe]);
      return getSnapshot();
    } };
  const load = loader({ react: hooks, 'react-dom': { createPortal: children => children }, 'next/navigation': { usePathname: () => '/services' } },
    { window, document, Element, HTMLElement: Element, IntersectionObserver, URL,
      Intl: { Segmenter: class extends Intl.Segmenter {
        segment(text) { onSegment(); return super.segment(text); }
      } } });
  function flush() {
    let runs = 0;
    do {
      assert(++runs < 30, 'Effect loop'); dirty = false; cursor = 0; tree = component(props);
      for (const element of nodes(tree)) {
        const ref = element.props.ref;
        if (ref && typeof ref === 'object' && !ref.current) ref.current = new Element();
      }
      while (pending.length) pending.shift()();
    } while (dirty);
  }
  return { load, window, document, observers, tasks, media, Element,
    dispatch(name, event) { for (const fn of listeners.get(name) ?? []) fn(event); flush(); },
    mount(fn, values = {}) { component = fn; props = values; flush(); },
    update(values) { props = values; flush(); },
    get tree() { return tree; },
    act(fn) { fn(); flush(); },
    motion(value) { const item = matchMedia('(prefers-reduced-motion: reduce)'); item.matches = value;
      for (const fn of item.callbacks) fn(); flush(); },
    advance(ms) {
      const end = now + ms;
      while (true) {
        const due = [...tasks].filter(([, task]) => task.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, task] = due; now = task.at;
        if (task.interval) task.at += task.delay; else tasks.delete(id);
        task.fn(); flush();
      }
      now = end;
    },
    unmount() { for (const slot of slots) slot?.cleanup?.(); },
  };
}

test('typewriter initial HTML contains complete visible text before JS, and reserves the same text space', () => {
  const { TypewriterText } = loader()('components/typewriter-text.tsx');
  const html = renderToStaticMarkup(React.createElement(TypewriterText, { text: 'Полный заголовок', triggerOnView: true }));
  assert.match(html, /skm-typewriter-live[^>]*>Полный заголовок/);
  assert.match(html, /skm-typewriter-ghost[^>]*>Полный заголовок/);
  const decorated = [...html.matchAll(/<span\b([^>]*)>/g)].filter(([, attrs]) => /\bdata-nosnippet=""/.test(attrs));
  assert.equal(decorated.length, 2);
  for (const [, attrs] of decorated) {
    assert.match(attrs, /aria-hidden="true"/);
    assert.match(attrs, /skm-typewriter-(?:ghost|live)/);
  }
  assert.match(html, /<span class="sr-only">Полный заголовок<\/span>/);
  assert.equal((html.match(/>Полный заголовок</g) || []).length, 3, 'Snippet hints retain all existing SSR animation layers');
});

test('typewriter segments once per text while preserving every timed reveal', (t) => {
  let segments = 0;
  const host = runtime({ onSegment: () => segments++ });
  const text = 'Монтаж и обслуживание вентиляции и холодоснабжения в Москве.';
  host.mount(host.load('components/typewriter-text.tsx').TypewriterText, { text, delayMs: 40 });
  const liveText = () => nodes(host.tree).find(node => node.props.className?.includes('skm-typewriter-live')).props.children[0];
  let reveals = 0;
  for (let elapsed = 32; elapsed <= 1800; elapsed += 32) {
    host.advance(32);
    const count = elapsed < 40 ? 0 : Math.min(text.length, Math.floor(Math.floor((elapsed - 40) / 32) * 32 / 26));
    assert.equal(liveText(), text.slice(0, count));
    if (count > 0) reveals++;
  }
  assert.equal(liveText(), text);
  t.diagnostic(JSON.stringify({ textGraphemes: text.length, segments, sampledReveals: reveals }));
  assert.equal(segments, 1, 'timer updates must reuse grapheme segmentation');
  const replacement = 'СКМ и\u0306 👨‍🔧 🇷🇺';
  host.update({ text: replacement, delayMs: 40 });
  host.advance(400);
  assert.equal(liveText(), replacement);
  assert.equal(segments, 2, 'changed text must invalidate the cached graphemes');
  host.unmount();
  assert.equal(host.tasks.size, 0);
});

test('live reduced motion reveals text, disconnects observers, cancels delay/interval and unsubscribes', () => {
  const host = runtime();
  host.mount(host.load('components/typewriter-text.tsx').TypewriterText,
    { text: 'Длинный заголовок для проверки таймеров', triggerOnView: true, delayMs: 20, speedMs: 20 });
  host.observers[0].enter(true);
  host.advance(65);
  assert(host.tasks.size > 0);
  const live = () => nodes(host.tree).find(node => node.props.className?.includes('skm-typewriter-live'));
  assert.notEqual(live().props.children[0], 'Длинный заголовок для проверки таймеров');
  host.motion(true);
  assert.equal(live().props.children[0], 'Длинный заголовок для проверки таймеров');
  assert.equal(host.tasks.size, 0);
  assert(host.observers.every(observer => !observer.connected));
  host.advance(1000);
  host.motion(false);
  host.observers.at(-1).enter(true);
  assert(host.tasks.size > 0);
  host.unmount();
  assert.equal(host.tasks.size, 0);
  assert([...host.media.values()].every(item => item.callbacks.size === 0));
});

test('offscreen reveals stay visible when focused, and live reduced motion disconnects the observer', () => {
  const host = runtime();
  host.mount(host.load('components/animated-section.tsx').AnimatedSection, { children: 'Content' });
  assert.equal(host.tree.props['data-reveal'], 'hidden');
  host.act(() => host.tree.props.onFocusCapture());
  assert.equal(host.tree.props['data-reveal'], 'visible');
  host.document.activeElement = host.tree.props.ref.current;
  host.observers[0].enter(false);
  assert.equal(host.tree.props['data-reveal'], 'visible');
  host.motion(true);
  assert.equal(host.tree.props['data-reveal'], 'visible');
  assert(host.observers.every(observer => !observer.connected));
  host.unmount();
});

test('menu close between its two opening frames cancels entry, immediately disables exit subtree and releases timers', () => {
  const host = runtime();
  host.mount(host.load('components/mobile-menu.tsx').MobileMenu);
  const trigger = () => nodes(host.tree).find(node => node.props['aria-label'] === 'Открыть меню');
  host.act(() => trigger().props.onClick());
  host.advance(16);
  const close = nodes(host.tree).find(node => node.props['aria-label'] === 'Закрыть меню');
  host.act(() => close.props.onClick());
  const shell = () => nodes(host.tree).find(node => node.props.inert !== undefined);
  assert.equal(shell().props.inert, true);
  assert.equal(shell().props['aria-hidden'], true);
  assert.match(shell().props.className, /pointer-events-none/);
  assert.equal(nodes(host.tree).find(node => node.props.role === 'dialog').props['aria-modal'], undefined);
  host.advance(16);
  assert.match(nodes(host.tree).find(node => node.props.role === 'dialog').props.className, /translate-x-full/);
  host.advance(260);
  assert.equal(shell(), undefined);
  assert.equal(host.document.body.style.overflow, '');
  host.unmount();
  assert.equal(host.tasks.size, 0);
  assert([...host.media.values()].every(item => item.callbacks.size === 0));
});

test('FAQ closed regions are inert/AX-hidden, opened region is exposed, and noscript includes native details', () => {
  const host = runtime();
  host.mount(host.load('components/faq-section.tsx').FaqSection);
  let regions = nodes(host.tree).filter(node => node.props.role === 'region');
  assert(regions.length > 0);
  assert(regions.every(node => node.props.inert && node.props['aria-hidden']));
  const button = nodes(host.tree).find(node => node.type === 'button');
  host.act(() => button.props.onClick());
  regions = nodes(host.tree).filter(node => node.props.role === 'region');
  assert.equal(regions[0].props.inert, false);
  assert.equal(regions[0].props['aria-hidden'], false);
  assert(nodes(host.tree).some(node => node.type === 'noscript'));
  assert.equal(nodes(host.tree).filter(node => node.type === 'details').length, regions.length);
  host.unmount();
});

test('service FAQ shares home interactions, preserves service answers and closes the previous question', () => {
  const host = runtime();
  const items = [
    { question: 'Drainage fixture?', answer: 'Drainage acceptance fixture.' },
    { question: 'Scope fixture?', answer: 'Agreed scope fixture.' },
  ];
  host.mount(host.load('components/faq-section.tsx').FaqSection, {
    items, title: 'Service fixture', headingId: 'service-questions', embedded: true,
  });
  const triggers = () => nodes(host.tree).filter(node => node.type === 'button');
  const regions = () => nodes(host.tree).filter(node => node.props.role === 'region');
  assert.equal(triggers().length, items.length);
  assert.equal(host.tree.props.id, undefined, 'Embedded FAQ must not introduce the home #faq anchor');
  assert(nodes(host.tree).some(node => node.type === 'h2' && node.props.id === 'service-questions'));
  for (let index = 0; index < items.length; index++) {
    assert.equal(triggers()[index].props.type, 'button');
    assert.equal(triggers()[index].props['aria-controls'], regions()[index].props.id);
    assert.equal(regions()[index].props['aria-labelledby'], triggers()[index].props.id);
  }
  host.act(() => triggers()[0].props.onClick());
  assert.equal(regions()[0].props.inert, false);
  host.act(() => triggers()[1].props.onClick());
  assert.equal(regions()[0].props.inert, true);
  assert.equal(regions()[1].props.inert, false);
  host.act(() => triggers()[1].props.onClick());
  assert(regions().every(node => node.props.inert && node.props['aria-hidden']));
  const fallback = nodes(host.tree).find(node => node.type === 'noscript');
  const details = nodes(fallback).filter(node => node.type === 'details');
  assert.equal(details.length, items.length);
  assert.deepEqual(nodes(fallback).filter(node => node.type === 'p').map(node => node.props.children), items.map(item => item.answer));
  host.unmount();
  assert.equal(host.tasks.size, 0);
});

test('route progress ignores modifiers/external links and clears all delayed work on unmount', () => {
  const host = runtime();
  host.mount(host.load('components/route-progress.tsx').RouteProgress);
  const target = new host.Element();
  let href = '/contacts';
  target.closest = () => ({ target: '', hasAttribute: () => false, getAttribute: () => href });
  const click = { target, button: 0, defaultPrevented: false };
  host.dispatch('click', { ...click, ctrlKey: true });
  assert.equal(host.tasks.size, 0);
  href = 'https://elsewhere.invalid/';
  host.dispatch('click', click);
  assert.equal(host.tasks.size, 0);
  href = '/contacts';
  host.dispatch('click', click);
  host.advance(70);
  assert.match(host.tree.props.className, /scale-x-\[0\.72\]/);
  host.unmount();
  assert.equal(host.tasks.size, 0);
});

test('popular services render a single real anchor per card without nested links or buttons', () => {
  const load = loader();
  const { PopularServicesGrid } = load('components/popular-services-grid.tsx');
  const services = load('lib/services.ts').services.slice(0, 3);
  const html = renderToStaticMarkup(React.createElement(PopularServicesGrid, { services }));
  assert.equal((html.match(/<a\b/g) ?? []).length, services.length);
  assert(!html.includes('<button'));
  assert(!/<a\b[^>]*>[\s\S]*?<a\b/.test(html.split('</a>')[0]));
  for (const service of services) assert(html.includes('href="/services/' + service.slug + '"'));
});

test('checkbox keeps native form name/value, required/disabled/defaultChecked and accessible label association', () => {
  const { Checkbox } = loader()('components/ui/checkbox.tsx');
  const html = renderToStaticMarkup(React.createElement('label', { htmlFor: 'fixture-consent' },
    React.createElement(Checkbox, { id: 'fixture-consent', name: 'privacyConsent', required: true,
      disabled: true, defaultChecked: true, value: 'on' }), 'Consent'));
  assert.match(html, /for="fixture-consent"/);
  for (const fragment of ['type="checkbox"', 'id="fixture-consent"', 'name="privacyConsent"', 'required=""', 'disabled=""', 'checked=""', 'value="on"']) assert(html.includes(fragment), fragment);
});

test('compiled CSS preserves focus visibility, no-JS/reduced-motion fallback, zero motion delays and menu layering', async () => {
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  const config = loader()('tailwind.config.ts').default;
  const header = fs.readFileSync(path.join(root, 'components/header.tsx'), 'utf8');
  const result = await postcss([tailwind({ ...config, content: [{ raw: header, extension: 'tsx' }] })]).process(css, { from: undefined });
  const parsed = result.root;
  const media = condition => parsed.nodes.filter(node => node.type === 'atrule' && node.name === 'media' && node.params === condition);
  function hasRule(groups, selector, prop, value) {
    return groups.some(group => { let found = false; group.walkRules(selector, rule => {
      if (rule.nodes.some(node => node.prop === prop && node.value === value)) found = true;
    }); return found; });
  }
  for (const condition of ['(prefers-reduced-motion: reduce)', '(scripting: none)']) {
    assert(hasRule(media(condition), '.skm-typewriter-ghost', 'visibility', 'visible'));
    assert(hasRule(media(condition), '.skm-typewriter-live', 'display', 'none'));
  }
  assert(hasRule(media('(scripting: none)'), '.skm-accordion-list', 'display', 'none'));
  assert(hasRule([parsed], '.reveal-section:focus-within', 'opacity', '1'));
  for (const prop of ['animation-delay', 'transition-delay']) {
    let found = false;
    for (const group of media('(prefers-reduced-motion: reduce)')) group.walkDecls(prop, decl => {
      if (decl.value === '0ms' && decl.important) found = true;
    });
    assert(found, prop);
  }
  let layering = false;
  parsed.walkRules(rule => {
    if (rule.selector.includes(':has(#mobile-navigation)') && rule.nodes.some(node => node.prop === 'z-index' && node.value === '50')) layering = true;
  });
  assert(layering, 'Header menu stacking context must cover bottom navigation z-40');
});

test('admin security event table exposes a named keyboard-focusable scroll region with compiled visible focus', async () => {
  const load = loader({
    '@/lib/admin-security': { getAdminSecuritySnapshot: async () => ({sessions: [], events: [{id:1,created_at:'2026-12-08T00:00:00Z',event:'fixture',outcome:'ok',target:null,agent:null}], total:1}),
      revokeAdminSessionAction: () => assert.fail('Revoke action must not execute') },
    '@/lib/utils': {formatDate: () => '08.12.2026'},
    '@/components/typewriter-text': {TypewriterText: ({text}) => text},
  });
  const tree = await load('components/admin-security.tsx').AdminSecurity({});
  const all=nodes(tree),region=all.find(node=>node.props.role==='region');
  assert(region);assert.equal(region.type,'div');assert.equal(region.props.tabIndex,0);
  assert(region.props.className.split(/\s+/).includes('overflow-x-auto'));
  assert.equal(region.props.onKeyDown,undefined,'Native scrolling keys stay with the browser');
  const heading=all.find(node=>node.props.id===region.props['aria-labelledby']);
  assert.equal(heading?.type,'h3');assert(heading.props.children.includes('Журнал событий ('));
  assert(nodes(region).some(node=>node.type==='table'));assert(nodes(region).some(node=>node.type==='th'));
  const html=renderToStaticMarkup(tree);assert.match(html,/role="region"[^>]*tabindex="0"/);
  const config=loader()('tailwind.config.ts').default;
  const compiled=await postcss([tailwind({...config,content:[{raw:region.props.className,extension:'html'}]})])
    .process(fs.readFileSync(path.join(root,'app/globals.css'),'utf8'),{from:undefined});
  let visible=false;
  compiled.root.walkRules('.focus-ring:focus-visible',rule=>{
    if(rule.nodes.some(decl=>decl.prop==='box-shadow'&&decl.value.includes('--tw-ring-shadow')))visible=true;
  });
  assert(visible,'Maintained focus-ring produces a visible focus ring');
});
