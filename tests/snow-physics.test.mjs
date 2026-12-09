import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as physics from '../lib/snow-physics.ts';
const {advanceSnowflake,snowDelta,snowLanding,depositSnow,makeGust,windAt,advancePowder}=physics;
const flake=()=>({x:20,y:10,speed:30,drift:0,sway:0,phase:0,rotation:0,spin:0.2});
const native=createRequire(import.meta.url),ts=native('typescript');
function load(relative,imports={}){
  const source=readFileSync(new URL(relative,import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const loaded={exports:{}};
  new Function('require','module','exports',compiled)(name=>imports[name]??native(name),loaded,loaded.exports);
  return loaded.exports;
}
test('elapsed-time motion is bounded after a stall and independent of scroll',()=>{
  const moving=flake();advanceSnowflake(moving,0.02,1000);assert.equal(moving.y,10.6);
  advanceSnowflake(moving,20,21000);assert.equal(moving.y,12.1);
  for(const value of [-1,NaN,Infinity])assert.equal(snowDelta(value),0);
});
test('landing chooses the first crossed roof and respects edges and upward motion',()=>{
  const high={left:0,top:15,width:40},low={left:0,top:18,width:40};
  assert.equal(snowLanding(20,10,20,1,[low,high]),high);
  assert.equal(snowLanding(80,10,20,1,[high]),undefined);
  assert.equal(snowLanding(20,20,10,1,[high]),undefined);
});
test('deposition is local, starts at zero and saturates',()=>{
  const bins=Array(40).fill(0);assert.equal(bins.reduce((a,b)=>a+b),0);
  depositSnow(bins,0.2,1.3,4);assert.ok(bins[8]>1);assert.equal(bins[30],0);
  for(let i=0;i<1000;i++)depositSnow(bins,0.2,1.3,4);
  assert.equal(Math.max(...bins),4);assert.equal(bins[30],0);
});
test('only deliberate fast mouse movements produce bounded local gusts',()=>{
  assert.equal(makeGust({x:0,y:0},{x:2,y:0},20,1000),undefined);
  assert.equal(makeGust({x:0,y:0},{x:80,y:0},1000,1000),undefined);
  const fast=makeGust({x:0,y:0},{x:800,y:0},8,1000);assert.ok(fast);assert.ok(fast.vx<=408);assert.ok(fast.radius<=135);
  const g=makeGust({x:0,y:0},{x:30,y:0},20,1000);
  assert.ok(g);assert.ok(windAt(15,0,[g],1000).x>0);
  assert.deepEqual(windAt(500,500,[g],1000),{x:0,y:0});
  assert.deepEqual(windAt(15,0,[g],1800),{x:0,y:0});
  assert.ok(windAt(15,0,[g],1400).x<windAt(15,0,[g],1000).x);
});
test('wind bends only nearby flakes smoothly and powder expires',()=>{
  const near=flake(),far=flake(),g=makeGust({x:0,y:10},{x:40,y:10},20,1000);
  advanceSnowflake(near,0.03,1000,windAt(20,10,[g],1000));
  advanceSnowflake(far,0.03,1000,windAt(500,500,[g],1000));
  assert.ok(near.x>far.x);assert.ok(near.windX<240);
  const p={x:0,y:0,vx:20,vy:-5,life:0.1,duration:0.1,radius:1};
  for(let i=0;i<4;i++)advancePowder(p,0.05);
  assert.equal(p.life,0);assert.ok(p.vy>0);
});
test('all Button variants retain native/Slot content with no injected child decorations',()=>{
  const {Button}=load('../components/ui/button.tsx',{'@/lib/utils':{cn:(...v)=>v.filter(Boolean).join(' ')}});
  for(const variant of ['default','outline','secondary','ghost']){
    const html=renderToStaticMarkup(createElement(Button,{variant},'Действие'));
    assert.ok(html.includes('Действие'));assert.ok(!html.includes('snow-cap'));assert.ok(!html.includes('<svg'));
  }
  const anchor=renderToStaticMarkup(createElement(Button,{asChild:true},createElement('a',{href:'/services'},'Каталог')));
  assert.ok(anchor.startsWith('<a '));assert.ok(anchor.includes('href="/services"'));
});
function fixture(t,{reduced=false,width=600,top=114,headerBottom=0,opacity=1}={}){
  let now=0,reads=0,disconnected=false,powderArcs=0;const values=new Map();
  const box={left:20,top,width,height:100,right:20+width};
  const roof={dataset:{snowSurface:'card'},closest:()=>null,matches:()=>false,getBoundingClientRect:()=>{reads++;return {...box};}};
  const brand={getBoundingClientRect:()=>({left:0,top:10,width:60,height:72}),style:{setProperty:(k,v)=>values.set(k,v),removeProperty:k=>values.delete(k)}};
  class Target extends EventTarget{handlers=new Set();addEventListener(n,f,o){super.addEventListener(n,f,o);this.handlers.add(f);}removeEventListener(n,f,o){super.removeEventListener(n,f,o);this.handlers.delete(f);}}
  const doc=Object.assign(new Target(),{documentElement:{dataset:{}},body:{},hidden:false,
    querySelectorAll:selector=>selector==='nav.fixed'?[]:[roof],querySelector:selector=>selector==='.winter-brand'?brand:headerBottom?{getBoundingClientRect:()=>({bottom:headerBottom})}:null});
  // The actual cap renderer now owns a document-attached canvas, while powder
  // still uses the caller's fixed context. Record both through the same contour
  // collector below; all existing physics/shape assertions remain unchanged.
  doc.body.appendChild=canvas=>{canvas.parentElement=doc.body;};
  doc.createElement=()=>({width:300,height:150,style:{},offsetParent:null,
    setAttribute(){},getContext:()=>ctx,remove(){this.parentElement=null;}});
  const win=Object.assign(new Target(),{innerHeight:800,innerWidth:1000,scrollY:0});
  const saved=[];
  for(const [key,value] of Object.entries({document:doc,window:win,performance:{now:()=>now},getComputedStyle:()=>({display:'block',visibility:'visible',opacity:String(opacity)}),MutationObserver:class{observe(){}disconnect(){disconnected=true;}}})){
    saved.push([key,Object.getOwnPropertyDescriptor(globalThis,key)]);Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const {createSnowSurfaces}=load('../components/snow-surfaces.ts',{'@/lib/snow-physics':physics});
  const controller=createSnowSurfaces(true,reduced);
  const contours=[];let current=[],isCap=false;
  const ctx={setTransform(){},clearRect(){},save(){},restore(){},rect(){},clip(){},beginPath(){current=[];isCap=false;},moveTo(){isCap=true;},quadraticCurveTo(x,y){current.push({x,y});},lineTo(){},ellipse(){},closePath(){},arc(){isCap=false;if(this.fillStyle==='#edf3f8')powderArcs++;},fill(){if(isCap)contours.push([...current]);}};
  t.after(()=>{controller.destroy();assert.equal(values.size,0);assert.equal(doc.handlers.size,0);assert.equal(win.handlers.size,0);assert.deepEqual(doc.documentElement.dataset,{});
    if(!reduced)assert.ok(disconnected);
    for(const [key,descriptor] of saved)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else Reflect.deleteProperty(globalThis,key);
  });
  return {controller,box,doc,win,contours,powderArcs:()=>powderArcs,reads:()=>reads,time(value){now=value;},draw(dt=0,at=now){contours.length=0;controller.drawPowder(ctx,dt,at);},
    move(x,y,at,type='mouse'){now=at;const ev=Object.assign(new Event('pointermove'),{clientX:x,clientY:y,pointerType:type,buttons:0});doc.dispatchEvent(ev);}};
}
test('fresh and offscreen surfaces stay empty until a visible flake lands',t=>{
  const f=fixture(t);f.time(1000);f.controller.refresh(1000,0);f.draw();assert.equal(f.contours.length,0);
  assert.equal(f.controller.land(100,111,115,1,1000),true);f.draw();assert.ok(f.contours.length>0);
  f.box.top=1000;f.time(2000);f.doc.dispatchEvent(new Event('transitionend'));f.controller.refresh(2000,0);
  assert.equal(f.controller.land(100,999,1002,1,2000),false);
});
test('a new roof has a short entry grace period; reduced motion never starts wind or accumulation',t=>{
  const f=fixture(t,{reduced:true});f.move(50,100,1000);f.move(80,100,1020);f.controller.refresh(1020,0.03);
  assert.deepEqual(f.controller.wind(65,100,1020),{x:0,y:0});assert.equal(f.controller.land(100,111,115,1,1020),false);f.draw();assert.equal(f.contours.length,0);
});
test('local wind removes nearby deposits without clearing a distant part of the same card',t=>{
  const f=fixture(t);f.time(1000);f.controller.refresh(1000,0);
  f.controller.land(80,111,115,1,1000);f.controller.land(520,111,115,1,1000);f.draw();
  const height=(from,to)=>Math.min(...f.contours.flat().filter(p=>p.x>from&&p.x<to).map(p=>p.y));
  const near=height(40,120),far=height(480,560);
  f.move(50,114,1100);f.move(90,114,1120);f.controller.refresh(1120,0.05);f.draw();
  assert.ok(height(40,120)>near);assert.equal(height(480,560),far);
});
test('ordinary document scroll uses cached rects and preserves both-direction anchoring',t=>{
  const f=fixture(t);f.time(1000);f.controller.refresh(1000,0);const reads=f.reads();
  f.win.scrollY=80;f.box.top=34;f.time(1150);f.controller.refresh(1150,0.03);
  assert.equal(f.reads(),reads);assert.equal(f.controller.land(100,31,36,1,1150),true);
  f.win.scrollY=20;f.box.top=94;f.time(1160);f.controller.refresh(1160,0.01);
  assert.equal(f.controller.land(100,91,96,1,1160),true);
  assert.deepEqual(f.controller.wind(100,100,1160),{x:0,y:0});
});

test('motion events and a bounded fallback keep collision geometry current',t=>{
  const f=fixture(t);f.time(1000);f.controller.refresh(1000,0);
  f.box.top=100;f.time(1100);f.doc.dispatchEvent(new Event('transitionend'));f.controller.refresh(1100,0);
  assert.equal(f.controller.land(100,97,102,1,1100),true);assert.equal(f.controller.land(100,111,116,1,1100),false);
  f.box.top=90;f.time(2100);f.controller.refresh(2100,0);assert.equal(f.controller.land(100,87,92,1,2100),true);
});
test('a card behind the sticky header cannot paint snow on top of navigation',t=>{
  const f=fixture(t,{top:50,headerBottom:96});f.time(1000);f.controller.refresh(1000,0);
  assert.equal(f.controller.land(100,47,52,1,1000),false);f.draw();assert.equal(f.contours.length,0);
});

test('a small fresh deposit sheds actual powder under a mouse gust',t=>{
  const f=fixture(t);f.time(1000);f.controller.refresh(1000,0);
  assert.equal(f.controller.land(100,111,115,1,1000),true);
  f.move(70,114,1100);f.move(105,114,1120);
  for(let n=0;n<14;n++){const at=1120+n*40;f.time(at);f.controller.refresh(at,0.04);f.draw(0.04,at);}
  assert.ok(f.powderArcs()>0,'wind must emit removed snow, including a subpixel deposit');
});
test('ordinary button lift, sheen and arrow hover remain present',()=>{
  const css=readFileSync(new URL('../app/globals.css',import.meta.url),'utf8');
  for(const selector of ['.smooth-button:hover {','.smooth-button-primary:hover::before {','.smooth-button:hover .btn-arrow {'])assert.ok(css.includes(selector),selector);
});

test('snow caps do not float over a still-transparent reveal surface',t=>{
  const f=fixture(t,{opacity:0});f.time(1000);f.controller.refresh(1000,0);
  assert.equal(f.controller.land(100,111,115,1,1000),false);f.draw();assert.equal(f.contours.length,0);
});


test('snow remains visibly populated at default intensity on mobile and desktop',()=>{
 const mobile=physics.snowProfile(390,844,3,40,true),desktop=physics.snowProfile(1440,900,2,40,false);
 assert(mobile.count>=16 && mobile.count<=40);assert(desktop.count>=35 && desktop.count<=100);
 assert(mobile.radius[0]>=.8);assert(mobile.alpha[0]>=.45);
 assert(mobile.pixelRatio<=1.25);assert(mobile.pixelRatio**2*390*844<=900000);
});


// ---------- Winter v2 acceptance tests (PR3 / PR4 / PR5 / §13.2–13.3) ----------
const {
  createRng,
  stepSimulationClock,
  advanceParticleV2,
  createSurfaceState,
  sweptLanding,
  planAndDeposit,
  releasePendingRoundRobin,
  rebinSurfaceConservative,
  createMassLedger,
  ledgerDiscrepancy,
  totalSurfaceMass,
  binHeight,
  snowProfileV2,
  sampleParticleSpec,
  normalizedProfileL1,
  MAX_PENDING_PER_RECORD,
  MAX_RELEASE_PER_STEP,
} = physics;

test('PHY-03: 60/120/144 Hz simulation yields identical trajectories within 0.5 CSS px', () => {
  const simulate = (hz) => {
    const p = {
      x: 100, y: 0, vx: 6, vy: 20, vTerminal: 26, drift: 5, swayAmp: 4, swayPeriod: 8,
      phase: 0.7, rotation: 0, spin: 0.2, size: 6, radius: 3, alpha: 0.7, sprite: 0,
      kind: 'mid', foreground: true, depth: 'blocks', mass: 8,
    };
    let acc = 0, simTime = 0;
    const frameDt = 1 / hz;
    for (let f = 0; f < hz * 5; f++) {
      const res = stepSimulationClock(acc, frameDt, (dt) => {
        simTime += dt;
        advanceParticleV2(p, dt, simTime, { x: 18, y: 0 });
      });
      acc = res.accumulator;
    }
    return { x: p.x, y: p.y };
  };
  const r60 = simulate(60), r120 = simulate(120), r144 = simulate(144);
  assert.ok(Math.hypot(r60.x - r120.x, r60.y - r120.y) <= 0.5);
  assert.ok(Math.hypot(r120.x - r144.x, r120.y - r144.y) <= 0.5);
});

test('PHY-03 / GEO-01: sweptLanding picks first hit, respects depth plane and rounded contour', () => {
  const topBlock = createSurfaceState({ key: 'b1', generation: 1, depth: 'blocks', left: 100, top: 200, width: 120, height: 80, borderRadius: 12, maxHeight: 5, zOrder: 1, phase: 'eligible' });
  const lowBlock = createSurfaceState({ key: 'b2', generation: 2, depth: 'blocks', left: 100, top: 260, width: 120, height: 80, borderRadius: 12, maxHeight: 5, zOrder: 2, phase: 'eligible' });
  const ctrl = createSurfaceState({ key: 'c1', generation: 3, depth: 'controls', left: 100, top: 180, width: 120, height: 44, borderRadius: 8, maxHeight: 2.5, zOrder: 3, phase: 'eligible' });

  const hitBlock = sweptLanding(160, 170, 160, 290, 3, 'blocks', [lowBlock, topBlock, ctrl]);
  assert.equal(hitBlock?.surfaceKey, 'b1');
  const hitCtrl = sweptLanding(160, 170, 160, 290, 3, 'controls', [lowBlock, topBlock, ctrl]);
  assert.equal(hitCtrl?.surfaceKey, 'c1');
  // Rounded corner contour drops at the edge so snow never floats above corner
  assert.ok(topBlock.contour[0] > 0 && topBlock.contour[Math.floor(topBlock.contour.length / 2)] === 0);
});

test('MASS-01 / MASS-02: conservation ledger, pending cap 64 U, saturation reject, conservative resize & round-robin', () => {
  const s = createSurfaceState({ key: 'm1', generation: 1, depth: 'blocks', left: 0, top: 100, width: 80, height: 80, borderRadius: 0, maxHeight: 2, phase: 'eligible' });
  const ledger = createMassLedger(0);
  let totalPending = 0;

  // Deposit until saturated (no airborne slots)
  let rejected = 0;
  for (let i = 0; i < 60; i++) {
    const mass = 8;
    const res = planAndDeposit(s, 0.5, mass, 0, totalPending);
    if (res.accepted) {
      ledger.in += mass;
      ledger.stored += res.toBins;
      ledger.pending += res.toPending;
      totalPending += res.toPending;
      ledger.airborne += res.toAirborne;
    } else {
      rejected++;
    }
  }
  assert.ok(rejected > 0, 'saturated surface must reject deposit cleanly');
  assert.ok(s.pendingEjection <= MAX_PENDING_PER_RECORD + 1e-9);
  assert.ok(ledgerDiscrepancy(ledger) <= 1e-4);

  // Round-robin release capped at MAX_RELEASE_PER_STEP
  const { released } = releasePendingRoundRobin([s], 0, 4);
  assert.equal(released.length, 1);
  assert.ok(released[0].mass <= MAX_RELEASE_PER_STEP + 1e-9);
  ledger.pending -= released[0].mass;
  totalPending -= released[0].mass;
  ledger.airborne += released[0].mass;
  assert.ok(ledgerDiscrepancy(ledger) <= 1e-4);

  // Forced resize down: conservative rebin + explicit budgetOut
  const rebin = rebinSurfaceConservative(s, 40, 8, 0, 0.5, 0, totalPending);
  ledger.stored += rebin.deltaBins;
  ledger.pending += rebin.toPending;
  totalPending += rebin.toPending;
  ledger.budgetOut += rebin.budgetOut;
  assert.ok(rebin.budgetOut > 0, 'forced shrink under saturation must account budgetOut explicitly');
  assert.ok(ledgerDiscrepancy(ledger) <= 1e-4);
});

test('A06 §13.2 diversity fixture: 6 identical surfaces with seed 20261208 produce >= 4 distinct profiles (L1 > 5%) and repeat identically', () => {
  const run = () => {
    const rng = createRng(20261208);
    const surfaces = Array.from({ length: 6 }, (_, i) =>
      createSurfaceState({ key: `card-${i}`, generation: i + 1, depth: 'blocks', left: i * 180, top: 200, width: 160, height: 100, borderRadius: 8, maxHeight: 5, phase: 'eligible' }),
    );
    // 120 s at ~2 particles/s -> 240 boundary arrivals distributed across the 6 surfaces
    for (let step = 0; step < 240; step++) {
      const idx = Math.floor(rng() * surfaces.length);
      const u = 0.05 + rng() * 0.9;
      const spec = sampleParticleSpec(rng, false);
      planAndDeposit(surfaces[idx], u, spec.mass, 4, 0);
    }
    return surfaces;
  };
  const a = run(), b = run();
  for (let i = 0; i < 6; i++) {
    assert.ok(totalSurfaceMass(a[i]) > 0);
    assert.deepEqual(Array.from(a[i].massBins), Array.from(b[i].massBins));
    for (let k = 0; k < a[i].massBins.length; k++) assert.ok(binHeight(a[i], k) <= 5.01);
  }
  let distinctPairs = 0;
  const distinctIndices = new Set([0]);
  for (let i = 1; i < 6; i++) {
    let isNew = true;
    for (const j of distinctIndices) {
      if (normalizedProfileL1(a[i].massBins, a[j].massBins) <= 0.05) { isNew = false; break; }
      else distinctPairs++;
    }
    if (isNew) distinctIndices.add(i);
  }
  assert.ok(distinctIndices.size >= 4, `expected >= 4 distinct profiles, got ${distinctIndices.size}`);
  assert.ok(distinctPairs >= 4);
});

test('SNOW-02 reference viewport profiles match spec targets and degradation floor', () => {
  const m40 = snowProfileV2(390, 844, 3, 40, true, 0);
  const m95 = snowProfileV2(390, 844, 3, 95, true, 0);
  const d40 = snowProfileV2(1440, 900, 2, 40, false, 0);
  const d95 = snowProfileV2(1440, 900, 2, 95, false, 0);
  assert.equal(m40.count, 16);
  assert.equal(m95.count, 30);
  assert.equal(d40.count, 40);
  assert.equal(d95.count, 95);
  const mDeg = snowProfileV2(390, 844, 3, 40, true, 3);
  const dDeg = snowProfileV2(1440, 900, 2, 40, false, 3);
  assert.ok(mDeg.count >= 10 && mDeg.fps === 18);
  assert.ok(dDeg.count >= 24 && dDeg.fps === 24);
});

test('INT-03 & CFG-02: clearVisible clears visible piles over 450ms and winter mode precedence holds', (t) => {
  const f = fixture(t);
  f.time(1000); f.controller.refresh(1000, 0);
  assert.equal(f.controller.land(100, 111, 115, 1, 1000), true);
  assert.ok(f.controller.getLedger().stored > 0);
  f.controller.clearVisible(1100);
  // Mid-clear: deposition blocked
  assert.equal(f.controller.land(100, 111, 115, 1, 1300), false);
  // After 450 ms: stored is 0 and cleared accounts for it
  f.time(1600); f.controller.refresh(1600, 0.03);
  assert.equal(f.controller.getLedger().stored, 0);
  assert.ok(f.controller.getLedger().clearedByReason.clear > 0);

  const cfg = load('../lib/winter-config.ts');
  assert.equal(cfg.resolveWinterMode({ routeExcluded: true, globalEnabled: true, localEnabled: true, reducedMotion: false }), 'off');
  assert.equal(cfg.resolveWinterMode({ routeExcluded: false, globalEnabled: false, localEnabled: true, reducedMotion: false }), 'off');
  assert.equal(cfg.resolveWinterMode({ routeExcluded: false, globalEnabled: true, localEnabled: false, reducedMotion: false }), 'off');
  assert.equal(cfg.resolveWinterMode({ routeExcluded: false, globalEnabled: true, localEnabled: true, reducedMotion: true }), 'reduced');
  assert.equal(cfg.resolveWinterMode({ routeExcluded: false, globalEnabled: true, localEnabled: true, reducedMotion: false }), 'normal');
});


test('axis-aligned transforms include positive matrix3d scale/translation but reject skew, perspective and reflection',()=>{
  for(const value of ['none','matrix(1.05,0,0,0.98,10,-4)','matrix3d(1.05,0,0,0,0,0.98,0,0,0,0,1,0,10,-4,0,1)']) assert(physics.isAxisAlignedSnowTransform(value),value);
  for(const value of ['matrix(1,.01,0,1,0,0)','matrix(-1,0,0,1,0,0)','matrix3d(1,0,0,0,0,1,0,0,0,0,1,-.002,0,0,0,1)','matrix(NaN,0,0,1,0,0)']) assert(!physics.isAxisAlignedSnowTransform(value),value);
});

test('winter incoming flux grows with intensity without changing fall motion, and remains bounded on mobile',()=>{
  const low=physics.snowProfileV2(1365,618,1,20,false),normal=physics.snowProfileV2(1365,618,1,40,false),high=physics.snowProfileV2(1365,618,1,90,false);
  assert(low.entryRate<normal.entryRate&&normal.entryRate<high.entryRate);assert(normal.entryRate>5);
  const mobile=physics.snowProfileV2(390,844,3,40,true);assert(mobile.entryRate<normal.entryRate);assert(mobile.bgCount+mobile.fgCount<=40);
  const a={x:0,y:0,vx:0,vy:24,vTerminal:24,drift:0,swayAmp:0,swayPeriod:6,phase:0,rotation:0,spin:0};
  const b={...a};for(let i=0;i<120;i++){physics.advanceParticleV2(a,1/120,i/120);physics.advanceParticleV2(b,1/120,i/120);}assert.deepEqual(a,b);
});


test('R1 collision uses the analytical CSS corner, including a twice-crossed diagonal and elliptical scale',()=>{
  const s=physics.createSurfaceState({key:'corner',generation:1,depth:'controls',left:0,top:100,width:160,height:48,borderRadius:8,maxHeight:2.5,phase:'eligible'});
  s.contour.fill(100); // The sampled rendering contour is not the collision boundary.
  for(const ry of [8,6]) {
    s.borderRadiusY=ry;
    const hit=physics.sweptLanding(2.3,90,2.3,115,1,'controls',[s]);assert(hit);
    const expected=100+ry*(1-Math.sqrt(1-((8-2.3)/8)**2));assert(Math.abs(hit.contactY-expected)<1e-8);
  }
  s.borderRadiusY=8;
  const hit=physics.sweptLanding(7,98.8,0,102,1,'controls',[s]);assert(hit,'concave gap crosses twice despite negative endpoint gaps');
  assert(hit.toi>0&&hit.toi<0.34);
});
