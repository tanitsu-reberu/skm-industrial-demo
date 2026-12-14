import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../lib/snow-physics.ts';

const mk = (rng, mobile = false) => {
  const s = P.sampleAmbientSpec(rng, mobile), r = rng;
  return {
    x: 100, y: 0, vx: 0, vy: s.vTerminal, vTerminal: s.vTerminal, drift: 0, swayAmp: 3 + r() * 6, swayPeriod: 4 + r() * 5,
    swayAmp2: 1.2, phase: r() * 6.28, phase2: r() * 6.28, rotation: 0, spin: 0.2, tilt: 0, tiltSpeed: 1, age: 0,
    size: s.size, radius: s.size / 2, alpha: s.alpha, sprite: s.sprite, kind: s.kind, foreground: false, depth: 'blocks', mass: 0,
  };
};

test('ambient density follows the slider and stays inside hard caps', () => {
  const at = (level, w = 1440, h = 900, mobile = false, tier = 0) => P.snowProfileV2(w, h, 1, level, mobile, tier);
  assert.equal(at(0).ambientCount, 0);
  assert.ok(at(100).ambientCount >= at(40).ambientCount * 1.5, 'high intensity must visibly add flakes');
  assert.ok(at(10).ambientCount < at(40).ambientCount);
  for (const level of [10, 40, 100]) {
    assert.ok(at(level, 5120, 2880).ambientCount <= 200);
    assert.ok(at(level, 390, 844, true).ambientCount <= 64);
  }
  assert.ok(at(40, 1440, 900, false, 1).ambientCount < at(40).ambientCount);
  assert.ok(at(40, 1440, 900, false, 3).ambientCount < at(40, 1440, 900, false, 2).ambientCount);
});

test('mass-carrying pools are unchanged by the ambient layer', () => {
  const p = P.snowProfileV2(1440, 900, 1, 40, false, 0);
  assert.equal(p.bgCount, 8); assert.equal(p.fgCount, 59); assert.equal(p.entryRate, 20);
  const m = P.snowProfileV2(390, 844, 3, 40, true, 0);
  assert.ok(m.bgCount + m.fgCount <= 40);
});

test('breeze is bounded, deterministic and spatially coherent', () => {
  let max = 0;
  for (let t = 0; t < 600; t += 0.37) for (const [x, y] of [[0, 0], [700, 450], [1440, 900]]) {
    const w = P.breezeAt(x, y, t); assert.ok(Number.isFinite(w.x) && Number.isFinite(w.y));
    max = Math.max(max, Math.abs(w.x)); assert.ok(Math.abs(w.y) <= 1.6 + 1e-9);
    assert.deepEqual(w, P.breezeAt(x, y, t));
    const near = P.breezeAt(x + 5, y + 5, t); assert.ok(Math.abs(near.x - w.x) < 0.4);
  }
  assert.ok(max <= 12 && max > 4, `breeze peak ${max}`);
});

test('ambient flakes fall at their terminal speed, flutter sideways and never blow up', () => {
  const rng = P.createRng(42);
  for (const dtSeconds of [1 / 120, 1 / 30, 0.05]) {
    for (let n = 0; n < 40; n++) {
      const f = mk(rng, n % 2 === 0); const y0 = f.y; let t = 0, maxVx = 0, minX = f.x, maxX = f.x;
      for (let i = 0; i < 20 / dtSeconds; i++) {
        t += dtSeconds; const w = P.breezeAt(f.x, f.y, t);
        P.advanceAmbient(f, dtSeconds, t, w);
        assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y) && Number.isFinite(f.tilt));
        maxVx = Math.max(maxVx, Math.abs(f.vx)); minX = Math.min(minX, f.x); maxX = Math.max(maxX, f.x);
      }
      const mean = (f.y - y0) / 20;
      assert.ok(Math.abs(mean / f.vTerminal - 1) < 0.15, `mean fall ${mean} vs ${f.vTerminal}`);
      assert.ok(maxVx < 60, `lateral speed ${maxVx}`);
      assert.ok(maxX - minX > 4, 'flake must visibly sway');
    }
  }
});

test('zero or invalid steps are inert; tumble stays visible', () => {
  const f = mk(P.createRng(1)); const copy = { ...f };
  P.advanceAmbient(f, 0, 1); P.advanceAmbient(f, -1, 1); assert.deepEqual(f, copy);
  for (let a = -10; a < 10; a += 0.05) { const s = P.tumbleScale(a); assert.ok(s >= 0.3 - 1e-12 && s <= 1 + 1e-12); }
});

test('ambient spec mix and ranges', () => {
  const rng = P.createRng(9), count = { far: 0, mid: 0, near: 0 };
  for (let i = 0; i < 4000; i++) {
    const s = P.sampleAmbientSpec(rng, false); count[s.kind]++;
    assert.ok(s.size >= 2.6 && s.size <= 11 && s.alpha >= 0.32 && s.alpha <= 0.8 && s.vTerminal >= 11 && s.vTerminal <= 35);
    assert.ok(s.sprite >= 0 && s.sprite <= 4);
  }
  assert.ok(count.far > count.mid && count.mid > count.near);
});

test('pointer speed expires: an old fast sweep cannot boost a later calm hover', () => {
  const calm = P.arrivalScale(0, 0, 0);
  assert.equal(calm, 0.88);
  assert.ok(P.arrivalScale(2500, 1000, 1050) > 1.1);
  assert.equal(P.arrivalScale(2500, 1000, 3000), calm);
  assert.equal(P.arrivalScale(2500, -Infinity, 3000), calm);
  assert.equal(P.arrivalScale(NaN, 0, 10), calm);
  assert.ok(P.arrivalScale(1e9, 0, 10) <= 1.15);
  assert.equal(P.smoothPointerSpeed(3000, 0, 100, 5000), 100);
  const blended = P.smoothPointerSpeed(1000, 0, 200, 50);
  assert.ok(blended < 1000 && blended > 200);
  assert.equal(P.smoothPointerSpeed(500, 0, -5, 10), 0);
});
