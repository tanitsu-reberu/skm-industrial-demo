/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const ts = require('typescript');
const postcss = require('postcss');
const tailwind = require('tailwindcss');
const { load, root } = require('./module-loader.cjs');
const { Button } = load('components/ui/button.tsx');
const { cn } = load('lib/utils.ts');

// Evaluate the maintained submit attributes, including their real consent and
// pending conditions. No form handler or native validation behavior is replaced.
function submitAttributes(state) {
  const filename = path.join(root, 'components/contact-dialog.tsx');
  const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let submit;
  function visit(node) {
    if (ts.isJsxOpeningElement(node) && node.tagName.getText(source) === 'Button'
      && node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === 'type' && prop.initializer?.text === 'submit')) submit = node;
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert(submit, 'Maintained submit Button must exist');
  function evaluate(name) {
    const attr = submit.attributes.properties.find(prop => ts.isJsxAttribute(prop) && prop.name.getText(source) === name);
    assert(attr && ts.isJsxExpression(attr.initializer), name);
    return vm.runInNewContext(attr.initializer.expression.getText(source), { cn, ...state });
  }
  return { className: evaluate('className'), disabled: evaluate('disabled') };
}

function color(value, variables = {}) {
  value = value.replace(/var\((--[\w-]+)(?:,\s*([^)]*))?\)/g, (_, key, fallback) => variables[key] ?? fallback ?? assert.fail('Unresolved color variable ' + key));
  if (value === 'transparent') return [0, 0, 0, 0];
  if (/^#[\da-f]{6}$/i.test(value)) return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16)).concat(1);
  const match = /^rgba?\(([^)]+)\)$/.exec(value);
  assert(match, 'Unsupported maintained color: ' + value);
  const parts = match[1].trim().split(/[\s,/]+/);
  assert(parts.length === 3 || parts.length === 4, value);
  return parts.slice(0, 3).map(part => part.endsWith('%') ? parseFloat(part) * 2.55 : Number(part))
    .concat(parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : Number(parts[3]));
}

function over(front, back, alpha = front[3]) {
  return back.slice(0, 3).map((channel, i) => front[i] * alpha + channel * (1 - alpha));
}

function luminance(rgb) {
  const linear = rgb.map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test('enabled primary/unchecked submit text meets 4.5 contrast with actual hover colors and stacked sheen/press layers', async () => {
  const states = [
    { name: 'primary', props: {} },
    ...[false, true].map(consentChecked => {
      const props = submitAttributes({ consentChecked, contactRequestsEnabled: true, pending: false });
      assert.equal(props.disabled, false, 'Unchecked consent keeps submit enabled for native required validation');
      return { name: consentChecked ? 'submit checked' : 'submit unchecked', props };
    }),
  ].map(state => ({ ...state, classes: Button.render(state.props, null).props.className.split(/\s+/) }));
  const config = load('tailwind.config.ts').default;
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  const compiled = await postcss([tailwind({ ...config, content: [{ raw: states.flatMap(state => state.classes).join(' ') + ' bg-card', extension: 'html' }] })])
    .process(css, { from: undefined });
  function declarations(selector) {
    let result;
    compiled.root.walkRules(selector, rule => {
      result = Object.fromEntries(rule.nodes.filter(node => node.type === 'decl').map(node => [node.prop, node.value]));
    });
    assert(result, 'Missing maintained selector ' + selector);
    return result;
  }
  const card = declarations('.bg-card');
  const surface = color(card['background-color'], card);
  assert.equal(surface[3], 1, 'Dialog card is the opaque backing surface');

  function styles(classes, hover) {
    const selectors = new Set(classes.filter(token => !token.includes(':') || hover && token.startsWith('hover:'))
      .map(token => '.' + token + (token.startsWith('hover:') ? ':hover' : '')));
    if (hover) selectors.add('.smooth-button:hover');
    const result = {};
    compiled.root.walkRules(rule => {
      if (!selectors.has(rule.selector.replace(/\\/g, ''))) return;
      for (const decl of rule.nodes) if (decl.type === 'decl') result[decl.prop] = decl.value;
    });
    return result;
  }

  function overlayCandidates(pseudo) {
    const own = declarations('.smooth-button::' + pseudo);
    const colors = own.background.match(/rgba?\([^)]*\)|#[\da-f]{6}\b/gi);
    assert(colors?.length, 'Maintained overlay colors must be inspected');
    let opacity = 0;
    compiled.root.walkRules(rule => {
      if (rule.selector.startsWith('.smooth-button') && rule.selector.endsWith('::' + pseudo)) {
        for (const decl of rule.nodes) if (decl.prop === 'opacity') opacity = Math.max(opacity, Number(decl.value));
      }
    });
    assert(Number.isFinite(opacity) && opacity >= 0 && opacity <= 1);
    return [[0, 0, 0, 0], ...colors.map(value => {
      const rgba = color(value, own);
      rgba[3] *= opacity;
      return rgba;
    })];
  }
  const sheen = overlayCandidates('before');
  const press = overlayCandidates('after');
  const evidence = [];
  for (const state of states) for (const hover of [false, true]) {
    const actual = styles(state.classes, hover);
    const foreground = color(actual.color, actual);
    assert.equal(foreground[3], 1, 'Enabled text color remains opaque');
    const parentOpacity = Number(actual.opacity ?? 1);
    const background = over(color(actual['background-color'], actual), surface);
    // Include both overlays at their maximum simultaneously, including the
    // release transition after hover. This bounds the moving gradient's peak.
    const ratios = sheen.flatMap(first => press.map(second => {
      const layered = over(second, over(first, background));
      return contrast(over(foreground, surface, parentOpacity), over(layered, surface, parentOpacity));
    }));
    const minimum = Math.min(...ratios);
    evidence.push({ state: state.name, hover, parentOpacity, minimumContrast: minimum });
    assert(minimum >= 4.5, state.name + (hover ? ' hover' : '') + ': actual stacked contrast ' + minimum + ' < 4.5');
  }
  console.log('BUTTON_CONTRAST_EVIDENCE ' + JSON.stringify(evidence));
});

test('only pending/config-disabled submit states are disabled; unchecked consent stays native-validatable', () => {
  for (const consentChecked of [false, true]) {
    assert.equal(submitAttributes({ consentChecked, contactRequestsEnabled: true, pending: false }).disabled, false);
    // Disabled controls are excluded from the enabled-text contrast assertion.
    assert.equal(submitAttributes({ consentChecked, contactRequestsEnabled: true, pending: true }).disabled, true);
    assert.equal(submitAttributes({ consentChecked, contactRequestsEnabled: false, pending: false }).disabled, true);
  }
});

// Execute maintained client JSX with hook state supplied at the React boundary;
// no admin action, router transition or private data source is invoked.
function adminBadgeFixture(file, state) {
  const React = require('react');
  const fixture = { exports: {} };
  const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  const hooks = { ...React, useId: () => 'fixture', useRef: () => ({current: []}),
    useState: initial => [state ?? initial, () => {}], useEffect() {}, useTransition: () => [false, () => {}] };
  new Function('require', 'module', 'exports', compiled)(name => {
    if (name === 'react') return hooks;
    if (name === 'next/navigation') return {useRouter: () => ({})};
    if (name === '@/lib/actions') return new Proxy({}, {get: () => () => assert.fail('Admin action must not run')});
    if (name.startsWith('@/') || name === 'next/link') return new Proxy({}, {get: () => () => null});
    return require(name);
  }, fixture, fixture.exports);
  const walk = tree => Array.isArray(tree) ? tree.flatMap(walk) : tree?.props ? [tree, ...walk(tree.props.children)] : [];
  let tree;
  if (file.endsWith('admin-tabs.tsx')) tree = fixture.exports.AdminTabs({requests: null, services: null, appearance: null, security: null, newCount: 3, serviceCount: 12});
  else {
    tree = fixture.exports.AdminDashboard({contactRequests: [], counts: {new: 3, in_progress: 2, processed: 1}, status: 'new', query: '', page: 1, pageSize: 20, total: 0});
    tree = tree.type(tree.props); // real ContactRequestsPanel, no duplicated JSX
  }
  return walk(tree).filter(node => node.type === 'button' && node.props.className?.split(/\s+/).includes('bg-primary'))
    .map(button => ({parent: button.props.className, badge: walk(button.props.children).find(node => node.type === 'span' && node.props.className?.includes('text-xs'))}));
}

test('actual selected admin tab and request-status count badges meet small-text contrast on brand red', async t => {
  const fixtures = [
    ...['requests', 'services'].flatMap(state => adminBadgeFixture('components/admin-tabs.tsx', state).map(item => ({...item, name: state}))),
    ...adminBadgeFixture('components/admin-dashboard.tsx').map(item => ({...item, name: 'request status'})),
  ];
  assert.equal(fixtures.length, 3);
  const config = load('tailwind.config.ts').default;
  const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
  const compiled = await postcss([tailwind({...config, content: [{raw: fixtures.map(f => f.parent+' '+f.badge.props.className).join(' '), extension: 'html'}]})]).process(css, {from: undefined});
  const styles = className => {
    const selectors = new Set(className.split(/\s+/).map(token => '.'+token));
    const result = {};
    compiled.root.walkRules(rule => {
      if (selectors.has(rule.selector.replace(/\\/g, ''))) for (const decl of rule.nodes) if (decl.type === 'decl') result[decl.prop] = decl.value;
    });
    return result;
  };
  for (const fixture of fixtures) {
    assert(fixture.badge, fixture.name+' native counter span');
    const parent=styles(fixture.parent),badge=styles(fixture.badge.props.className);
    assert.equal(badge['font-size'], '0.75rem');
    const background=over(color(badge['background-color'],badge),color(parent['background-color'],parent));
    const ratio=contrast(color(badge.color,badge),background);
    assert(ratio>=4.5,fixture.name+' actual badge contrast '+ratio);
    t.diagnostic(JSON.stringify({name:fixture.name,fontSize:badge['font-size'],ratio}));
  }
});
