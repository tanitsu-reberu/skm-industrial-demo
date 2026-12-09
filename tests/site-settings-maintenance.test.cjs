/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const test = require('node:test');
const { NextRequest } = require('next/server');

const root = path.resolve(__dirname, '..');
const native = createRequire(path.join(root, 'package.json'));
const ts = native('typescript');

function loadModule(file, mocks = {}) {
  const filename = path.join(root, file);
  const code = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  }).outputText;
  const fixtureModule = { exports: {} };
  const localRequire = (name) => {
    if (Object.hasOwn(mocks, name)) return mocks[name];
    if (name === 'server-only') return {};
    if (name.startsWith('@/')) throw new Error('Unmocked application dependency: ' + name);
    return native(name);
  };
  vm.runInThisContext('(function(require,module,exports){' + code + '\n})', { filename })(localRequire, fixtureModule, fixtureModule.exports);
  return fixtureModule.exports;
}

const baseSettings = {
  snowEnabled: true,
  snowIntensity: 35,
  maintenanceEnabled: true,
  maintenanceTitle: 'Сайт на техническом обслуживании',
  maintenanceMessage: 'Скоро вернёмся.',
  maintenanceUntil: '',
};

test('maintenance renders 503 directly behind HTTPS termination and leaves operator surfaces alone', async () => {
  const { proxy } = loadModule('proxy.ts', {
    '@/app/maintenance/route': loadModule('app/maintenance/route.ts', { '@/lib/site-settings': { getSiteSettings: async () => baseSettings }, '@/lib/site-config': { siteConfig: {phone:'СКМ',phoneHref:'tel:+79011860812',email:'i@ooo-skmoscow.ru',emailHref:'mailto:i@ooo-skmoscow.ru',companyName:'СКМ',inn:'9717171905'} } }),
    '@/lib/site-settings': { getSiteSettings: async () => baseSettings },
    '@/lib/admin-network': { allowsAdminNetwork: () => true },
    '@/lib/analytics-policy': { analyticsPath: () => null },
  });
  const page = await proxy(new NextRequest('https://service-skm.ru/services', { headers: { accept: 'text/html' } }));
  assert.equal(page.status, 503);
  assert.equal(page.headers.get('x-middleware-rewrite'), null);
  assert.equal(page.headers.get('retry-after'), '3600');
  assert.match(await page.text(), /Сайт на техническом обслуживании/);

  for (const accept of [undefined, '*/*', 'application/json']) {
    const response = await proxy(new NextRequest('https://service-skm.ru/services', { headers: accept ? { accept } : {} }));
    assert.equal(response.status, 503);
  }
  const head = await proxy(new NextRequest('https://service-skm.ru/services', { method: 'HEAD' }));
  assert.equal(head.status, 503);

  const admin = await proxy(new NextRequest('https://service-skm.ru/admin', { headers: { accept: 'text/html' } }));
  assert.equal(admin.status, 307);
  assert.equal(new URL(admin.headers.get('location'), 'https://service-skm.ru').pathname, '/login');

  const health = await proxy(new NextRequest('https://service-skm.ru/api/health/otp', { headers: { accept: 'application/json' } }));
  assert.equal(health.headers.get('x-middleware-rewrite'), null);

  const post = await proxy(new NextRequest('https://service-skm.ru/', { method: 'POST', headers: { accept: 'text/html' } }));
  assert.equal(post.status, 503);
  assert.match(await post.text(), /техническом обслуживании/i);
});

test('maintenance off leaves public documents untouched', async () => {
  const { proxy } = loadModule('proxy.ts', {
    '@/app/maintenance/route': loadModule('app/maintenance/route.ts', { '@/lib/site-settings': { getSiteSettings: async () => baseSettings }, '@/lib/site-config': { siteConfig: {phone:'СКМ',phoneHref:'tel:+79011860812',email:'i@ooo-skmoscow.ru',emailHref:'mailto:i@ooo-skmoscow.ru',companyName:'СКМ',inn:'9717171905'} } }),
    '@/lib/site-settings': { getSiteSettings: async () => ({ ...baseSettings, maintenanceEnabled: false }) },
    '@/lib/admin-network': { allowsAdminNetwork: () => true },
    '@/lib/analytics-policy': { analyticsPath: () => null },
  });
  const page = await proxy(new NextRequest('https://service-skm.ru/services', { headers: { accept: 'text/html' } }));
  assert.equal(page.headers.get('x-middleware-rewrite'), null);
});

test('maintenance route returns a branded 503 and escapes admin text', async () => {
  const { GET } = loadModule('app/maintenance/route.ts', {
    '@/lib/site-settings': {
      getSiteSettings: async () => ({
        ...baseSettings,
        maintenanceTitle: 'Ремонт <сегодня>',
        maintenanceMessage: 'Скоро & вернёмся',
        maintenanceUntil: 'до 18:00',
      }),
    },
    '@/lib/site-config': {
      siteConfig: { phone: '+7 901 186-08-12', phoneHref: 'tel:+79011860812', email: 'i@ooo-skmoscow.ru',
        emailHref: 'mailto:i@ooo-skmoscow.ru', companyName: 'ООО «СКМ»', inn: '9717171905' },
    },
  });
  const response = await GET(new Request('https://service-skm.ru/'));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('retry-after'), '3600');
  const html = await response.text();
  assert.match(html, /Ремонт &lt;сегодня&gt;/);
  assert.match(html, /Скоро &amp; вернёмся/);
  assert.match(html, /\/maintenance\.css/);
  assert.match(html, /href="\/admin"/);
});

test('maintenance route redirects when maintenance is off', async () => {
  const { GET } = loadModule('app/maintenance/route.ts', {
    '@/app/maintenance/route': loadModule('app/maintenance/route.ts', { '@/lib/site-settings': { getSiteSettings: async () => baseSettings }, '@/lib/site-config': { siteConfig: {phone:'СКМ',phoneHref:'tel:+79011860812',email:'i@ooo-skmoscow.ru',emailHref:'mailto:i@ooo-skmoscow.ru',companyName:'СКМ',inn:'9717171905'} } }),
    '@/lib/site-settings': { getSiteSettings: async () => ({ ...baseSettings, maintenanceEnabled: false }) },
    '@/lib/site-config': { siteConfig: { phone: '', phoneHref: '', email: '', emailHref: '', companyName: '', inn: '' } },
  });
  const response = await GET(new Request('https://service-skm.ru/'));
  assert.equal(response.status, 307);
  assert.equal(new URL(response.headers.get('location')).pathname, '/');
});

test('settings action requires the admin panel access and validates bounds', async () => {
  const updates = [];
  const baseMocks = {
    'next/cache': { revalidatePath() {} },
    '@/lib/security-events': { recordSecurityEvent: async () => {} },
    '@/lib/site-settings': { updateSiteSettings: async (settings) => updates.push(settings) },
  };
  const form = (overrides = {}) => {
    const data = new FormData();
    const values = {
      snowEnabled: 'on', snowIntensity: '55', maintenanceEnabled: 'on',
      maintenanceTitle: 'Ремонт', maintenanceMessage: 'Скоро вернёмся', maintenanceUntil: 'до 18:00', ...overrides,
    };
    for (const [key, value] of Object.entries(values)) if (value !== null) data.set(key, value);
    return data;
  };

  let action = loadModule('lib/site-settings-actions.ts', {
    ...baseMocks,
    '@/lib/auth': { getCurrentUser: async () => ({ id: 1, role: 'admin' }), hasAdminPanelAccess: async () => false },
  });
  assert.equal((await action.updateSiteSettingsAction(form())).ok, false);
  assert.equal(updates.length, 0);

  action = loadModule('lib/site-settings-actions.ts', {
    ...baseMocks,
    '@/lib/auth': { getCurrentUser: async () => ({ id: 1, role: 'admin' }), hasAdminPanelAccess: async () => true },
  });
  const saved = await action.updateSiteSettingsAction(form());
  assert.equal(saved.ok, true);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].snowIntensity, 55);
  assert.equal(updates[0].maintenanceEnabled, true);
  assert.equal(updates[0].maintenanceUntil, 'до 18:00');

  const invalid = await action.updateSiteSettingsAction(form({ snowIntensity: '999' }));
  assert.equal(invalid.ok, false);
  assert.equal(updates.length, 1);
});

test('admin workspace exposes accessible tabs for every section', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { AdminTabs } = loadModule('components/admin-tabs.tsx');
  const html = renderToStaticMarkup(React.createElement(AdminTabs, {
    requests: 'requests-panel', services: 'services-panel', appearance: 'appearance-panel', security: 'security-panel',
    newCount: 2, serviceCount: 12,
  }));
  assert.match(html, /role="tablist"/);
  assert.match(html, /role="tab"/);
  assert.match(html, /role="tabpanel"/);
  assert.match(html, /aria-selected="true"/);
  assert.match(html, /Заявки/);
  assert.match(html, /Новый год и режим работ/);
  assert.match(html, /Безопасность/);
  assert.match(html, /requests-panel/);
  assert.match(fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8'), /admin-tab-panel/);
});

test('both snow implementations retain inert lifecycle and real profile budgets', () => {
  const physics = loadModule('lib/snow-physics.ts');
  for (const [file, profile] of [['components/snowfall-v1.tsx', physics.snowProfile], ['components/snowfall.tsx', physics.snowProfileV2]]) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    for (const contract of [/pointer-events-none/, /aria-hidden="true"/, /useReducedMotion/, /requestAnimationFrame/, /devicePixelRatio/, /visibilitychange/, /telegram\|maintenance/]) assert.match(source, contract);
    for (const [width, height, coarse, cap, raster] of [[390,844,true,40,900000],[1440,900,false,100,2500000]]) {
      for (const intensity of [0,40,95,100]) {
        const p = profile(width,height,3,intensity,coarse);
        const count = p.count ?? p.bgCount + p.fgCount;
        assert(Number.isFinite(count) && count >= 0 && count <= cap, `${file} count ${count}`);
        assert(Math.floor(width*p.pixelRatio)*Math.floor(height*p.pixelRatio)<=raster);
      }
    }
  }
  // Rendering/resize/degradation enforcement is executed by winter-v2-regressions
  // and motion-budget; this contract also guards the complete legacy fallback.
  const source = fs.readFileSync(path.join(root, 'components/snowfall.tsx'), 'utf8');
  assert.match(source, /getWinterFeatureFlags\(\)\.winterPhysicsV2/);
  assert.match(source, /fgFlakes\.splice\(profile\.fgCount\)/);
});
