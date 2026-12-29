/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./module-loader.cjs');
const { landingUrl, referringPage, startAnalytics } = load('lib/analytics-traffic.ts');
const { analyticsPath, metrikaId } = load('lib/analytics-policy.ts');
const { announceAnalyticsGoal } = load('lib/analytics-events.ts');
const site = 'https://service-skm.ru';
const article = '/polezno/ventilyaciya-slabo-tyanet';
const service = '/services/balansirovka-i-naladka-ventilyacii';

test('analytics covers the entire published catalogue and articles without opening private routes', () => {
  const paths = ['/', '/services', '/contacts', '/politika', '/polezno',
    ...load('lib/services.ts').services.map(s => '/services/' + s.slug),
    ...load('lib/articles.ts').articles.map(a => '/polezno/' + a.slug)];
  assert.equal(paths.length,26);
  assert.equal(new Set(paths).size,paths.length);
  assert.equal(analyticsPath('/services/3d-vent'), '/services/3d-vent');
  for (const path of paths) assert.equal(analyticsPath(path), path);
  for (const path of ['/admin', '/admin/requests', '/api/contact', '/login', '/telegram', '/telegram/requests/1',
    '/polezno/x/y', '/services/test?name=Alice', '/polezno/#x', '//google.com', '/polezno/79000000000']) {
    assert.equal(analyticsPath(path), null);
    assert.equal(landingUrl(path, '?utm_source=yandex'), null);
  }
});

test('only agreed tags survive and a referrer cannot disclose private path, email, query or fragment', () => {
  const tags = '?utm_source=yandex_maps&utm_medium=profile&utm_campaign=skm_moscow';
  assert.equal(landingUrl(article, tags + '&utm_term=private&utm_content=mail%40t.ru&uid=10'), site + article + tags);
  assert.equal(landingUrl('/', '?yclid=1234567890123456789&name=private'), site + '/?yclid=1234567890123456789');
  assert.equal(landingUrl('/', '?utm_source=2gis&utm_medium=profile&yclid=79000000000'), site + '/?utm_source=2gis&utm_medium=profile');
  for (const query of ['?utm_medium=cpc','?utm_source=secret','?utm_source=vk&utm_source=2gis','?yclid=+79999999999','?yclid=1234567890123456&yclid=1', '?utm_source=vk&'+'a'.repeat(4100)]) {
    assert.equal(landingUrl('/',query),site + '/');
  }
  for (const source of ['', site + '/admin', 'https://yandex.ru.example.org/private', 'https://name:pass@google.com/',
    'https://www.google.ru:444/', 'mailto:private@example.com', 'https://unknown.example/', '//2gis.ru/a', 'not a url']) {
    assert.equal(referringPage(source), '');
  }
  assert.equal(referringPage('https://yandex.ru/search/?text=private'), 'https://yandex.ru/');
  assert.equal(referringPage(site+article+'?personal=1#private'),site + article);
});

// The test runs the real transport without calling a live counter or sending a lead.
function fixture(t) {
  const calls = [], scripts = [];
  const window = new EventTarget(), document = new EventTarget();
  window.location = { pathname: article, search: '?utm_source=yandex_maps&utm_medium=profile&phone=private' };
  window.ym = (...args) => { assert.equal(args[0],metrikaId); calls.push(args.slice(1)); };
  document.referrer = 'https://yandex.ru/maps/?text=private';
  document.head = { appendChild: s => scripts.push(s) };
  document.createElement = tag => { assert.equal(tag,'script'); return { remove() { this.removed = true; } }; };
  global.window = window;
  global.document = document;
  t.after(() => { delete global.window; delete global.document; });
  const a = startAnalytics('nonce');
  a.view(article);
  const next = path => { window.location.pathname = path; a.view(path); };
  return {a, calls, scripts, next, win: window};
}

test('SPA with slow/fast counter, duplicate renders, history, valid and discarded goals, clean teardown', t => {
  for (const loadAt of [0,1,2,3,4,5,6]) {
    const {a,calls,scripts,next} = fixture(t);
    const actions = [() => next(article), () => next(service), () => announceAnalyticsGoal('bad'),
      () => announceAnalyticsGoal('contact_request_success'), () => next(article), () => next('/contacts')];
    const script = scripts[0];
    assert.equal(script.nonce,'nonce');
    assert.equal(script.referrerPolicy,'no-referrer');
    actions.splice(loadAt,0,() => script.onload());
    for (const f of actions) f();
    assert.equal(scripts.length,1);
    assert.deepEqual(calls.map(c=>c[0]), ['init','hit','hit','reachGoal','hit','hit']);
    assert.equal(calls[0][1].defer,true);
    assert.equal(calls[0][1].webvisor,false);
    assert.equal(calls[0][1].referrer,'https://yandex.ru/');
    assert.equal(calls[1][1],site + article + '?utm_source=yandex_maps&utm_medium=profile');
    assert.equal(calls[2][1],site + service);
    assert.equal(calls[2][2].referer,site + article);
    assert.equal(calls[3][1],'contact_request_success');
    assert.equal(calls[4][2].referer,site + service);
    assert.ok(!JSON.stringify(calls).includes('private'));
    a.stop();
    announceAnalyticsGoal('contact_phone_click');
    assert.equal(calls.length,7);
    assert.equal(calls.at(-1)[0],'destruct');
    assert.equal(script.removed,true);
  }
});

test('late SDK cannot flush after withdrawal, loading failure or private navigation', t => {
  for (const reason of ['private','withdraw','block']) {
    const {a,calls,scripts,next} = fixture(t);
    const late = scripts[0].onload;
    announceAnalyticsGoal('contact_request_success');
    if (reason==='private') next('/admin');
    if (reason==='withdraw') a.stop();
    if (reason==='block') scripts[0].onerror();
    late();
    announceAnalyticsGoal('contact_phone_click');
    a.stop();
    assert.deepEqual(calls,[]);
  }
});

test('failed third-party calls never break the first-party path', t => {
  const {a,scripts,next,win} = fixture(t);
  scripts[0].onload();
  win.ym=()=>{throw new Error('SDK unavailable');};
  next(service);
  assert.doesNotThrow(()=>announceAnalyticsGoal('contact_request_success'));
  assert.doesNotThrow(()=>a.stop());
});
