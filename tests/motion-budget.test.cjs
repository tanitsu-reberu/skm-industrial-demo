/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

function load(file, mocks, globals) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: {module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022, esModuleInterop:true},
  }).outputText;
  const fixtureModule = {exports:{}};
  vm.runInNewContext('(function(require,module,exports){'+code+'\n})', globals)(
    name => Object.hasOwn(mocks,name) ? mocks[name] : require(name), fixtureModule, fixtureModule.exports);
  return fixtureModule.exports;
}

function snow({reduced=false,hidden=false,width=1920,height=1080,dpr=2,coarse=false,screenHeight=height}={}) {
  let paints=0, next=0, buffers=0, canvasWidth=0, canvasHeight=0;
  let refs=0;
  const effects=[], frames=new Map(), listeners={};
  const ctx=new Proxy({clearRect(){paints++;},createRadialGradient(){return {addColorStop(){}};}}, {get:(target,key)=>target[key] ?? (()=>{})});
  const canvas={get width(){return canvasWidth;},set width(value){canvasWidth=value;buffers++;},get height(){return canvasHeight;},set height(value){canvasHeight=value;buffers++;},style:{},getContext:()=>ctx};
  const document={hidden,createElement:()=>({getContext:()=>ctx}),addEventListener:(k,fn)=>listeners[k]=fn,removeEventListener:k=>delete listeners[k]};
  const window={performance:{now:()=>100},innerWidth:width,innerHeight:height,devicePixelRatio:dpr,screen:{height:screenHeight},matchMedia:()=>({matches:coarse}),
    requestAnimationFrame:fn=>{frames.set(++next,fn);return next;},cancelAnimationFrame:id=>frames.delete(id),
    addEventListener:(k,fn)=>listeners[k]=fn,removeEventListener:k=>delete listeners[k]};
  const winterConfig = load('lib/winter-config.ts', {}, { window, process: { env: {} }, URLSearchParams });
  const winterBus = load('lib/winter-scene-bus.ts', { '@/lib/winter-config': winterConfig }, { window, Set });
  const physics = load('lib/snow-physics.ts',{}, {Math, Float32Array});
  const ledger = physics.createMassLedger();
  const {SnowfallV2:Snowfall}=load('components/snowfall.tsx',{
    // SnowfallV2 calls useRef twice: canvasRef first, then the live-scene handle (setLevel).
    react:{useRef:()=>(refs++===0?{current:canvas}:{current:null}),useEffect:fn=>effects.push(fn)},
    '@/components/snowfall-v1':{},
    // This raster/timing fixture has no DOM roofs or dialog. Supply the actual
    // controller contract, including its page/contact context and mass ledger.
    '@/components/snow-surfaces':{createSnowSurfaces:()=>({
      refresh(){},land(){return false;},wind(){return {x:0,y:0};},drawPowder(){},destroy(){},
      hasContactDialog:()=>false,isModalOpen:()=>false,getEmissionBounds:()=>null,nextBoundaryTarget:()=>null,
      getLedger:()=>ledger,clipProtected(){},invalidateGeometry(){},trimPowder(){},
      releasePending:()=>[],clearVisible(){},closeLedger(){},
    })},
    '@/lib/snow-physics':physics,
    '@/lib/winter-config':winterConfig,
    '@/lib/winter-scene-bus':winterBus,
    'next/navigation':{usePathname:()=> '/'},'@/components/use-reduced-motion':{useReducedMotion:()=>reduced},
  },{window,document,Math});
  Snowfall({intensity:80});effects[0]();const cleanup=effects[1]();
  return {canvas,document,window,listeners,frames,cleanup,paints:()=>paints,buffers:()=>buffers,
    tick(time){const active=[...frames];frames.clear();for(const [,fn] of active)fn(time);}};
}

test('snow caps raster area and draws at ~30fps on 60/120/144Hz displays',()=>{
  for(const hz of [60,120,144]) {
    const s=snow({width:3840,height:2160,dpr:2});
    assert(s.canvas.width*s.canvas.height<=4_000_000);
    for(let i=0;i<hz;i++)s.tick(100+i*1000/hz);
    assert(s.paints()<=33,`${hz}Hz caused ${s.paints()} paints`);
    assert(s.paints()>=25);s.cleanup();assert.equal(s.frames.size,0);
  }
});

test('snow pauses in hidden tabs and cancels listeners/frames on unmount',()=>{
  const s=snow();s.tick(100);s.document.hidden=true;s.listeners.visibilitychange();
  assert.equal(s.frames.size,0);const paints=s.paints();s.tick(5000);assert.equal(s.paints(),paints);
  s.document.hidden=false;s.listeners.visibilitychange();assert.equal(s.frames.size,1);
  s.cleanup();assert.equal(s.frames.size,0);assert.deepEqual(Object.keys(s.listeners),[]);
});

test('reduced motion and initially hidden tabs never start a continuous snow loop',()=>{
  for(const options of [{reduced:true},{hidden:true}]){const s=snow(options);assert.equal(s.frames.size,0);assert.equal(s.paints(),1);s.cleanup();}
});

test('mobile address-bar resize storms do not recreate snow or reallocate canvas',()=>{
  const s=snow({width:390,height:844,coarse:true,screenHeight:915});
  const buffers=s.buffers();
  for(let i=0;i<100;i++){s.window.innerHeight=780+i;s.listeners.resize();}
  assert(s.frames.size<=2,'resize events must coalesce into one frame');
  s.tick(100);assert.equal(s.buffers(),buffers);assert.equal(s.canvas.style.height,'915px');
  s.cleanup();assert.equal(s.frames.size,0);
});

test('orientation changes still resize the snow canvas once',()=>{
  const s=snow({width:390,height:844,coarse:true,screenHeight:915});const buffers=s.buffers();
  s.window.innerWidth=844;s.window.innerHeight=390;s.window.screen.height=390;
  for(let i=0;i<30;i++)s.listeners.resize();s.tick(100);
  assert.equal(s.buffers(),buffers+2);assert.equal(s.canvas.style.width,'844px');assert.equal(s.canvas.style.height,'390px');
  s.cleanup();
});

test('typewriter uses the same character cadence for short and long headings',()=>{
  const at320=[];
  for (const length of [30,60]) {
  const effects=[],counts=[],timers=new Map(),intervals=new Map();let now=0,id=0,state=0;
  const text='A'.repeat(length);
  const window={performance:{now:()=>now},setTimeout:fn=>{timers.set(++id,fn);return id;},clearTimeout:id=>timers.delete(id),setInterval:(fn,delay)=>{intervals.set(++id,{fn,delay});return id;},clearInterval:id=>intervals.delete(id)};
  const {TypewriterText}=load('components/typewriter-text.tsx',{
    react:{useMemo:fn=>fn(),useRef:()=>({current:null}),useEffect:fn=>effects.push(fn),useState:initial=>{
      const index=state++;return [index===0?1:initial,value=>{if(index===2)counts.push(value);}];}},
    '@/lib/utils':{cn:()=>''},'@/components/use-reduced-motion':{useReducedMotion:()=>false},
  },{window,Math,IntersectionObserver:undefined});
  TypewriterText({text,delayMs:40});
  const cleanups=effects.map(fn=>fn());for(const fn of timers.values())fn();
  const interval=[...intervals.values()][0];assert.equal(interval.delay,32);
  for(now=32;now<=1800&&intervals.size;now+=32){interval.fn();if(now===320)at320.push(counts.at(-1));}
  assert.equal(counts.at(-1),text.length);assert(counts.length<=51);assert.equal(intervals.size,0);
  assert(now>=text.length*26 && now<=text.length*26+64);
  for(const fn of cleanups)fn?.();
  }
  assert.deepEqual(at320,[12,12]);
});


test('touch/DPR3 and narrow desktop use the calm mobile budget at 24fps',()=>{
  for(const coarse of [true,false]) for(const hz of [60,120,144]) {
    const s=snow({width:390,height:844,dpr:3,coarse});
    assert(s.canvas.width*s.canvas.height<=900_000);
    assert(s.canvas.width<=390*1.25);
    for(let i=0;i<hz;i++)s.tick(100+i*1000/hz);
    assert(s.paints()<=26);assert(s.paints()>=23);
    s.listeners.scroll();s.tick(1100);
    s.cleanup();assert.deepEqual(Object.keys(s.listeners),[]);
  }
});


test('TEXT-01: TypewriterText segments grapheme clusters without splitting combining marks or emoji', () => {
  const { segmentGraphemes } = load('components/typewriter-text.tsx', {
    react: { useRef: () => ({ current: null }), useEffect: () => {}, useState: (v) => [v, () => {}] },
    '@/lib/utils': { cn: () => '' },
    '@/components/use-reduced-motion': { useReducedMotion: () => false },
  }, { Intl, Array });
  // NFD 'й' = 'и' + combining breve (2 code units, 1 grapheme) + ZWJ emoji + flag
  const sample = 'СКМ и\u0306 👨‍🔧 🇷🇺';
  const clusters = segmentGraphemes(sample);
  assert.equal(clusters.join(''), sample);
  assert.equal(clusters.length, 9);
  assert.equal(clusters[4], 'и\u0306');
  assert.equal(clusters[6], '👨‍🔧');
  assert.equal(clusters[8], '🇷🇺');
});
