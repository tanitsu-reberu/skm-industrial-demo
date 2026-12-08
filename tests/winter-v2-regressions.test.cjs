/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

// Runs the shipped modules, not a second implementation of their math/lifecycle.
function world({width=1000,height=800,local=true,reduced=false,flags={},offset=0,nativeRect=false}={}) {
  let now=offset, next=0, route='/', nodes=[], masks=[], modal=false, commands, effect, cleanup, deps;
  const controllers=[], refreshTimes=[], rectReads=new Map(), styleReads=new Map();
  const frames=new Map(), listeners=new Map(), vvListeners=new Map(), observers=[], paths=[];
  const target=(store)=>({addEventListener(k,f){if(!store.has(k))store.set(k,new Set());store.get(k).add(f);},removeEventListener(k,f){store.get(k)?.delete(f);}});
  const emit=(store,k,event={})=>{for(const f of [...(store.get(k)||[])])f(event);};
  class Element extends EventTarget {
    constructor(top=100,width=80,left=20) {super();this.box={top,left,width,height:100};this.dataset={snowSurface:'card'};this.tagName='DIV';this.style={setProperty(){},removeProperty(){}};this.computed={display:'block',visibility:'visible',opacity:'1',transform:'none',borderTopLeftRadius:'0'};this.parentElement=null;}
    closest(selector){return selector.startsWith('[data-snow-surface')?this:null;} matches(){return false;} contains(el){for(let node=el;node;node=node.parentElement)if(node===this)return true;return false;}
    getBoundingClientRect(){rectReads.set(this,(rectReads.get(this)||0)+1);const b=this.box,rect={...b,right:b.left+b.width,bottom:b.top+b.height};return nativeRect?Object.create(rect):rect;}
  }
  let currentPath=[];
  const context=new Proxy({
    beginPath(){currentPath=[];},rect(...a){currentPath.push(['rect',...a]);},moveTo(...a){currentPath.push(['move',...a]);},
    quadraticCurveTo(...a){currentPath.push(['curve',...a]);},clip(rule){paths.push({kind:'clip',rule,path:[...currentPath]});},
    fill(){paths.push({kind:'fill',path:[...currentPath]});},drawImage(){paths.push({kind:'image'});},
    translate(...a){paths.push({kind:'translate',args:a});},
    createRadialGradient(){return {addColorStop(){}};},
  },{get:(o,k)=>o[k]??(()=>{})});
  const canvas={width:300,height:150,style:{},box:{left:0,top:0},getBoundingClientRect(){rectReads.set(this,(rectReads.get(this)||0)+1);return this.box;},getContext:()=>context};
  const document={...target(listeners),documentElement:{dataset:{}},body:{},hidden:false,activeElement:null,
    createElement:()=>({getContext:()=>context}),querySelector:s=>s==='[role="dialog"], #mobile-navigation'&&modal?{}:null,
    querySelectorAll:s=>s==='nav.fixed'?[]:s.startsWith('form,')?masks:nodes};
  const window={...target(listeners),innerWidth:width,innerHeight:height,screen:{height},scrollY:0,devicePixelRatio:1,
    performance:{now:()=>now},localStorage:{getItem:()=>local?'true':'false',setItem(){}},location:{search:''},matchMedia:()=>({matches:false}),
    requestAnimationFrame:f=>{frames.set(++next,f);return next;},cancelAnimationFrame:id=>frames.delete(id),
    visualViewport:{...target(vvListeners),offsetTop:0,offsetLeft:0,width,height}};
  const cache=new Map();
  const hooks={useRef:()=>({current:canvas}),useEffect(fn,d){effect={fn,d};},useState:v=>[v,()=>{}]};
  const overrides={react:hooks,'next/navigation':{usePathname:()=>route},'@/components/use-reduced-motion':{useReducedMotion:()=>reduced}};
  function load(file) {
    if(cache.has(file))return cache.get(file).exports;
    const m={exports:{}};cache.set(file,m);
    const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    const req=name=>{
      if(Object.hasOwn(overrides,name))return overrides[name];
      if(name.startsWith('@/')) {
        const base=name.slice(2), loaded=load(['.ts','.tsx'].map(ext=>base+ext).find(f=>fs.existsSync(path.join(root,f))));
        const factory=base==='components/snow-surfaces'?'createSnowSurfaces':base==='components/snow-surfaces-v1'?'createSnowSurfacesV1':null;
        return factory?{...loaded,[factory]:(...args)=>{const controller=loaded[factory](...args);const refresh=controller.refresh;controller.refresh=(now,...rest)=>{refreshTimes.push(now);return refresh(now,...rest);};controllers.push(controller);return controller;}}:loaded;
      }
      return require(name);
    };
    vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{window,document,performance:window.performance,getComputedStyle:el=>{styleReads.set(el,(styleReads.get(el)||0)+1);return el.computed;},Element,
      MutationObserver:class {constructor(fn){this.fn=fn;observers.push(this);}observe(){}disconnect(){this.closed=true;}},
      Math,Float32Array,URLSearchParams,process:{env:flags},Set,Map})(req,m,m.exports);
    return m.exports;
  }
  const bus=load('lib/winter-scene-bus.ts');
  const snowfall=()=>load('components/snowfall.tsx');
  return {window,document,canvas,context,paths,bus,load,Element,listeners,vvListeners,frames,observers,controllers,refreshTimes,rectReads,styleReads,
    controller(){return controllers.at(-1);},resetReads(){rectReads.clear();styleReads.clear();},
    setNodes(v){nodes=v;},setMasks(v){masks=v;},setModal(v){modal=v;},time(t){now=t;},
    emit(k,e){emit(listeners,k,e);},vv(k){emit(vvListeners,k);},mutate(){for(const o of observers)if(!o.closed)o.fn([]);},
    surface(){return load('components/snow-surfaces.ts').createSnowSurfaces(true,false);},
    render(nextRoute='/',version='SnowfallV2',intensity=95) {
      route=nextRoute;const component=version==='SnowfallV1'?load('components/snowfall-v1.tsx').SnowfallV1:snowfall()[version];const tree=component({intensity});
      if(effect && (!deps||effect.d.some((v,i)=>v!==deps[i]))) {cleanup?.();cleanup=effect.fn();deps=effect.d;}
      commands=bus.getSnowDebugSnapshot;return tree;
    },
    tick(t,reverse=false,afterEach){now=t;const active=[...frames.values()];if(reverse)active.reverse();frames.clear();for(const f of active){f(t);afterEach?.();}},
    run(seconds,start=offset){for(let i=1;i<=seconds*60;i++)this.tick(start+i*1000/60);},
    snapshot(){return commands();},destroy(){cleanup?.();},
  };
}
function approx(a,b,tol=0.0001){assert(Number.isFinite(a));assert(Math.abs(a-b)<tol,`${a} != ${b}`);}
function seed(w,s) {w.time(1000);s.refresh(1000,0);assert(s.land(50,97,102,1,1000));approx(s.getLedger().in,5);}

test('flags default off and all four combinations select actual v1/v2 hat and snowfall implementations',()=>{
  const def=world();assert.deepEqual({...def.load('lib/winter-config.ts').getWinterFeatureFlags()},{winterHatV2:false,winterPhysicsV2:false});
  for(const hat of [0,1]) for(const physics of [0,1]) {
    const w=world({flags:{NEXT_PUBLIC_WINTER_HAT_V2:String(hat),NEXT_PUBLIC_WINTER_PHYSICS_V2:String(physics)}});
    const snow=w.load('components/snowfall.tsx');
    const tree=snow.Snowfall({intensity:95});
    if(physics)assert.equal(tree.type,snow.SnowfallV2);
    else {assert.equal(tree.type.name,'LegacySnowfall');const legacy=tree.type(tree.props);assert.equal(legacy.type,w.load('components/snowfall-v1.tsx').SnowfallV1);}
    // Header's actual JSX choice, without loading unrelated navigation/dialog clients.
    const source=fs.readFileSync(path.join(root,'components/header.tsx'),'utf8');
    const m={exports:{}};
    const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    new Function('require','module','exports',code)(name=>{
      if(name==='@/lib/winter-config')return w.load('lib/winter-config.ts');
      if(name==='@/components/winter-details')return w.load('components/winter-details.tsx');
      if(name==='@/components/winter-details-v1')return w.load('components/winter-details-v1.tsx');
      if(name.startsWith('@/')||name==='next/link')return new Proxy({}, {get:()=>()=>null});
      return require(name);
    },m,m.exports);
    const find=n=>!n?[]:Array.isArray(n)?n.flatMap(find):n.props?[n,...find(n.props.children)]:[];
    const h=find(m.exports.Header({winterEnabled:true}));
    assert(h.some(n=>n.type===w.load(hat?'components/winter-details.tsx':'components/winter-details-v1.tsx')[hat?'WinterHat':'WinterHatV1']));
    // Execute each full snow engine and its real surfaces through RAF.
    w.render('/',physics?'SnowfallV2':'SnowfallV1');w.run(2);
    assert(w.canvas.width>300);assert(w.paths.some(p=>p.kind==='image'));w.destroy();assert.equal(w.frames.size,0);
  }
});

test('initialized local off to on starts correctly sized v2 scene and fresh clock without resize event',()=>{
  const w=world({width:390,height:844,local:false});w.render();assert.equal(w.frames.size,0);
  w.bus.setLocalWinterPreference(true);w.run(60);
  assert.equal(w.canvas.style.width,'390px');assert.equal(w.canvas.style.height,'844px');
  assert(w.snapshot().bgCount>0);assert(w.snapshot().fgCount>0);assert(w.snapshot().simClock>59);
  w.bus.setLocalWinterPreference(false);const closed=w.bus.getLastClosedSnowLedger();approx(closed.airborne+closed.stored+closed.pending,0);approx(w.load('lib/snow-physics.ts').ledgerDiscrepancy(closed),0);
  w.bus.setLocalWinterPreference(true);assert.equal(w.snapshot().simClock,0);w.destroy();
});

test('clear then DOM removal accounts mass once and releases clearing record',()=>{
  const w=world();w.setNodes([new w.Element()]);const s=w.surface();seed(w,s);
  s.clearVisible(1100);w.setNodes([]);w.time(1200);w.mutate();s.refresh(1200,0.03);s.refresh(1600,0.03);
  const l=s.getLedger();approx(l.cleared,5);approx(l.stored,0);approx(s.getStats().ledgerError,0);assert.equal(s.getStats().trackedSurfaces,0);s.destroy();
});

test('clear resize grow/shrink with bins and pending stays finite, monotone and conserved',()=>{
  const w=world();const el=new w.Element();w.setNodes([el]);const s=w.surface();seed(w,s);
  // Fill the real controller through repeated contacts to create saturation/pending.
  for(let i=0;i<200;i++) {
    const l=s.getLedger();l.in+=5;l.airborne+=5;
    if(!s.landV2(50,90,50,110,2,'blocks',5,0,1000).landed){l.airborne-=5;l.physicalOut+=5;}
  }
  assert(s.getLedger().pending>0);
  s.clearVisible(1100);let before=s.getLedger().stored+s.getLedger().pending;
  for(const [at,width] of [[1200,240],[1300,32],[1400,160],[1600,80]]) {
    el.box.width=width;w.time(at);s.invalidateGeometry('resize');s.refresh(at,0.03);
    const l=s.getLedger();for(const v of Object.values(l))if(typeof v==='number')assert(Number.isFinite(v));
    assert(l.stored+l.pending<=before+0.001);before=l.stored+l.pending;approx(s.getStats().ledgerError,0,0.002);
  }
  approx(s.getLedger().stored+s.getLedger().pending,0);s.destroy();
});

test('193 candidates retain visible focus first; scrolling evicted DOM back creates empty generation; 65 active prioritizes focus',()=>{
  const w=world();const els=Array.from({length:193},(_,i)=>new w.Element(i?2000:100));w.setNodes(els);w.document.activeElement=els[0];
  const s=w.surface();seed(w,s);assert.equal(s.getStats().trackedSurfaces,192);assert.equal(s.getStats().eligibleSurfaces,1);
  // Sequential exposures exercise actual selection/reentry without mass archive.
  for(let i=1;i<193;i++) {els[i-1].box.top=2000;els[i].box.top=100;w.document.activeElement=els[i];w.time(2000+i*1000);w.emit('scroll');s.refresh(2000+i*1000,0);s.refresh(2800+i*1000,0);assert(s.getStats().trackedSurfaces<=192);}
  els[192].box.top=2000;els[0].box.top=100;w.time(200000);w.emit('scroll');s.refresh(200000,0);s.refresh(201000,0);
  approx(s.getStats().ledgerError,0,0.001);assert(s.getStats().evictions>0);approx(s.getLedger().stored,0);approx(s.getLedger().clearedByReason.eviction,5);
  // Fresh 65-visible scene proves controller active priority, not a duplicate sort test.
  s.closeLedger();s.destroy();
  const visible=Array.from({length:65},()=>new w.Element());w.setNodes(visible);w.document.activeElement=visible[64];const a=w.surface();w.time(202000);a.refresh(202000,0);a.refresh(203000,0);
  assert.equal(a.getStats().eligibleSurfaces,64);assert.equal(a.getStats().budgetExcludedSurfaces,1);
  // Only last focused element receives mass: unique geometry before rerank.
  visible[64].box.left=300;w.time(204000);a.invalidateGeometry('filter');a.refresh(204000,0);assert(a.land(330,97,102,1,204000));a.destroy();
});

test('populated desktop to mobile and adaptive degradation enforce actual particle/dust caps with mass export',()=>{
  const w=world({width:1440,height:900});w.render();w.run(120);assert(w.snapshot().fgCount>40);
  w.window.innerWidth=390;w.window.innerHeight=844;w.window.screen.height=844;w.emit('resize');w.tick(120100);
  let snap=w.snapshot();assert(snap.bgCount+snap.fgCount<=40);assert(snap.dustCount<=24);assert(snap.ledger.budgetOut>0);approx(snap.ledgerError,0,0.002);
  // Real CPU-window branch: synthetic CPU timer advances 10ms per read.
  let cpuNow=120100;w.window.performance.now=()=>{cpuNow+=10;return cpuNow;};
  w.run(15,120100);snap=w.snapshot();assert(snap.profileTier>0);assert(snap.bgCount+snap.fgCount<=40);approx(snap.ledgerError,0,0.002);w.destroy();
});

test('swept first root catches the confirmed shallow slope and picks earliest root across multiple segments',()=>{
  const w=world();const p=w.load('lib/snow-physics.ts');
  const s=p.createSurfaceState({key:'s',generation:1,depth:'blocks',left:0,top:100,width:80,height:100,borderRadius:0,maxHeight:5,phase:'eligible'});
  s.massBins[4]=4*s.densityFactor*8;
  const hit=p.sweptLanding(25,97.7,27,97.9,2,'blocks',[s]);assert(hit);approx(hit.toi,0.9545454505,0.00001);
  const later={...s,key:'later',top:101};assert.equal(p.sweptLanding(5,90,75,105,2,'blocks',[later,s]).surfaceKey,'s');
});

test('public route changes close all airborne/stored mass and start empty generation; cleanup removes RAF/listeners',()=>{
  const w=world();w.setNodes([new w.Element()]);w.render('/');w.run(60);assert(w.snapshot().ledger.in>0);
  w.render('/services');const final=w.bus.getLastClosedSnowLedger();assert(final.clearedByReason.route>0);approx(final.airborne+final.stored+final.pending,0);approx(w.load('lib/snow-physics.ts').ledgerDiscrepancy(final),0,0.002);
  assert.equal(w.snapshot().simClock,0);approx(w.snapshot().ledger.in,0);w.destroy();assert.equal(w.frames.size,0);
  for(const set of [...w.listeners.values(),...w.vvListeners.values()])assert.equal(set.size,0);
});

test('renderer applies protected rects and visual viewport clip before actual particle draw, including overlap',()=>{
  const w=world();const form=new w.Element(100,300),photo=new w.Element(110,200),fixed=new w.Element(700,1000,0);
  w.setMasks([form,photo,fixed]);w.render();w.paths.length=0;w.run(2);
  const image=w.paths.findIndex(p=>p.kind==='image');assert(image>=0);
  const clips=w.paths.slice(0,image).filter(p=>p.kind==='clip');assert(clips.length>=4);assert.equal(clips.filter(p=>p.rule==='evenodd').length,3);
  w.window.visualViewport.offsetTop=50;w.window.visualViewport.height=500;w.vv('resize');w.paths.length=0;w.tick(2100);
  assert(w.paths.some(p=>p.kind==='clip'&&p.path.some(r=>r[0]==='rect'&&r[2]===50&&r[4]===500)));w.destroy();
});

test('caps follow real DOM geometry in both scroll directions, nested scroll, toolbar/visualViewport, fixed/sticky and CSS motion',()=>{
  for(const legacy of [false,true]) {
    const w=world();const el=new w.Element();el.computed.position='sticky';w.setNodes([el]);const s=legacy?w.load('components/snow-surfaces-v1.ts').createSnowSurfacesV1(true,false):w.surface();
    w.time(1000);s.refresh(1000,0);assert(s.land(50,97,102,1,1000));
    let at=1000;
    for(const [scroll,top,left,transform] of [[80,20,20,'none'],[20,80,20,'none'],[200,30,20,'none'],[220,30,20,'none'],[180,44,40,'matrix(1, 0, 0, 1, 20, -2)'],[180,40,40,'matrix(1, 0, 0, 1, 20, -6)']]) {
      w.window.scrollY=scroll;el.box.top=top;el.box.left=left;el.computed.transform=transform;w.emit('transitionrun',{type:'transitionrun',target:el,propertyName:'transform'});
      w.window.visualViewport.offsetTop=20;w.window.visualViewport.height=620;w.vv('scroll');
      at+=16;w.time(at);s.refresh(at,0);w.paths.length=0;s.drawPowder(w.context,0,at);
      const fill=w.paths.find(p=>p.kind==='fill');assert(fill,`missing ${legacy?'v1':'v2'} cap at ${at}`);
      const points=fill.path.filter(p=>p[0]==='curve');assert(points.length>0);
      assert(points.every(p=>p[2]<=top+1.01 && p[2]>=top-6));assert(points.every(p=>p[1]>=left&&p[1]<=left+80));
    }
    {
      // Rotation/skew is unsupported: hide stale roof rather than float it.
      el.computed.transform='matrix(0.9, 0.1, -0.1, 0.9, 0, 0)';w.emit('transitionrun',{type:'transitionrun',target:el,propertyName:'transform'});s.refresh(at+16,0);w.paths.length=0;s.drawPowder(w.context,0,at+16);assert(!w.paths.some(p=>p.kind==='fill'));
    }
    s.destroy();
  }
});


test('canvas visual viewport origin is compensated for both real renderers',()=>{
  for(const version of ['SnowfallV1','SnowfallV2']) {
    const w=world();w.canvas.box={left:7,top:37};w.render('/',version);w.run(1);
    assert(w.paths.some(p=>p.kind==='translate'&&p.args[0]===-7&&p.args[1]===-37));w.destroy();
  }
});

test('both engines clip internal scroll containers and hide unsupported transformed ancestors',()=>{
  for(const legacy of [false,true]) {
    const w=world();const el=new w.Element(),ancestor=new w.Element(95,200,0);ancestor.box.height=50;ancestor.computed.overflow='auto';el.parentElement=ancestor;w.setNodes([el]);
    const s=legacy?w.load('components/snow-surfaces-v1.ts').createSnowSurfacesV1(true,false):w.surface();
    w.time(1000);s.refresh(1000,0);assert(s.land(50,97,102,1,1000));
    w.paths.length=0;s.drawPowder(w.context,0,1000);
    assert(w.paths.some(p=>p.kind==='clip'&&p.path.some(r=>r[0]==='rect'&&r[2]===95&&r[4]===50)));
    ancestor.computed.transform='matrix(0.9, 0.1, -0.1, 0.9, 0, 0)';w.emit('transitionrun',{type:'transitionrun',target:ancestor,propertyName:'transform'});s.refresh(1016,0);w.paths.length=0;s.drawPowder(w.context,0,1016);assert(!w.paths.some(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='curve')));s.destroy();
  }
});

test('clear then LRU eviction is atomic; native first click/tap/keyboard handlers stay actionable',()=>{
  const w=world();const el=new w.Element();w.setNodes([el]);const s=w.surface();seed(w,s);
  let prevented=0,activated=0;
  el.addEventListener('click',()=>activated++);
  const event={target:el,isPrimary:true,button:0,pointerId:1,clientX:50,clientY:100,pointerType:'touch',preventDefault(){prevented++;}};
  w.emit('pointerdown',event);approx(s.getLedger().stored,5);
  w.emit('pointerup',{...event,clientX:80});approx(s.getLedger().stored,5); // scroll: no tap shed
  w.emit('pointerdown',event);w.emit('pointerup',event);assert(el.dispatchEvent(new Event('click',{cancelable:true})));assert(s.getLedger().stored<5);
  w.emit('keydown',{...event,key:'Enter'});assert.equal(prevented,0);assert.equal(activated,1);
  s.clearVisible(1100);el.box.top=2000;
  const incoming=Array.from({length:192},()=>new w.Element());w.setNodes([el,...incoming]);w.time(1200);s.invalidateGeometry('filter');s.refresh(1200,0);s.refresh(1600,0);
  approx(s.getStats().ledgerError,0,0.001);assert.equal(s.getStats().trackedSurfaces,192);s.closeLedger();approx(s.getStats().ledgerError,0,0.001);s.destroy();
});

test('both engines honor global off and excluded security/service routes without RAF',()=>{
  for(const version of ['SnowfallV1','SnowfallV2'])for(const route of ['/admin','/login','/telegram','/maintenance','/soglasie-administratora']) {
    const w=world();assert.equal(w.render(route,version),null);assert.equal(w.frames.size,0);w.destroy();
    const off=world();assert.equal(off.render('/',version,0),null);assert.equal(off.frames.size,0);off.destroy();
  }
});
const pileHeight=(w,s,top=100)=>{
  w.paths.length=0;s.drawPowder(w.context,0);
  const points=w.paths.filter(p=>p.kind==='fill').flatMap(p=>p.path.filter(v=>v[0]==='curve'));
  return points.length?Math.max(0,...points.map(p=>top+1-p[2])):0;
};
function loadRendererPile(w,version) {
  const s=w.controller();
  if(version==='SnowfallV2') {
    for(let i=0;i<200;i++) {
      const l=s.getLedger();l.in+=5;l.airborne+=5;
      if(!s.landV2(50,90,50,110,2,'blocks',5,0,w.window.performance.now()).landed){l.airborne-=5;l.physicalOut+=5;}
    }
    assert(s.getLedger().stored>0);assert(s.getLedger().pending>0);
  } else for(let i=0;i<10;i++)assert(s.land(50,90,110,2,w.window.performance.now()));
  return s;
}

test('round1 resize uses monotone renderer time in both RAF orders, offsets and modes with nonzero pending',()=>{
  for(const version of ['SnowfallV1','SnowfallV2'])for(const reverse of [false,true])for(const offset of [0,10000]) {
    const w=world({offset});const el=new w.Element();w.setNodes([el]);w.render('/',version);w.run(2);
    const s=loadRendererPile(w,version);w.time(offset+2100);assert(w.bus.clearVisibleSnow());
    let lastHeight=pileHeight(w,s),lastMass=version==='SnowfallV2'?s.getLedger().stored+s.getLedger().pending:0,callbacks=0;
    const inspect=()=>{
      callbacks++;
      if(version==='SnowfallV2') {
        const l=s.getLedger();assert(l.stored+l.pending<=lastMass+0.002);lastMass=l.stored+l.pending;approx(s.getStats().ledgerError,0,0.003);
      }
      const h=pileHeight(w,s);assert(h<=5.001);if(version==='SnowfallV1')assert(h<=lastHeight+0.001);lastHeight=h;
    };
    for(const [at,width] of [[2200,1100],[2250,900],[2300,1200]]) {
      w.window.innerWidth=width;w.emit('resize');assert(w.frames.size>=2);
      const callsBefore=w.refreshTimes.length;
      w.tick(offset+at,reverse,inspect);
      assert(w.refreshTimes.length>callsBefore);
      for(const timestamp of w.refreshTimes.slice(callsBefore))assert(timestamp>=offset+at,`renderer timestamp reversed to ${timestamp}`);
      // Direct malformed/backward caller is harmless too; resize itself must
      // supply real monotone time (asserted above through refresh instrumentation).
      s.refresh(0,0);inspect();
    }
    assert(callbacks>=9);assert(lastHeight<5);w.destroy();
  }
});

test('round1 real renderer clear freezes bins/pending through modal and hidden pause and resumes only remaining active time',()=>{
  for(const version of ['SnowfallV1','SnowfallV2'])for(const reverse of [false,true]) {
    const offset=10000,w=world({offset}),el=new w.Element();w.setNodes([el]);w.render('/',version);w.run(2);
    const s=loadRendererPile(w,version);
    const value=()=>version==='SnowfallV2'?s.getLedger().stored+s.getLedger().pending:pileHeight(w,s);
    w.time(offset+2100);w.bus.clearVisibleSnow();w.tick(offset+2150,reverse);const partial=value();assert(partial>0);
    w.time(offset+2200);w.setModal(true);w.mutate();
    const ledger=version==='SnowfallV2'?JSON.stringify(s.getLedger()):null;
    for(const at of [2250,2600,10000]){w.tick(offset+at,reverse);if(ledger)assert.equal(JSON.stringify(s.getLedger()),ledger);}
    if(version==='SnowfallV2')assert.equal(s.releasePending(10).length,0);
    w.time(offset+10100);w.setModal(false);w.mutate();w.tick(offset+10100,reverse);approx(value(),partial,0.003);
    w.tick(offset+10150,reverse);const resumed=value();assert(resumed>0&&resumed<partial);
    w.time(offset+10200);w.document.hidden=true;w.emit('visibilitychange');assert.equal(w.frames.size,0);
    w.time(offset+20000);w.document.hidden=false;w.emit('visibilitychange');approx(value(),resumed,0.003);
    w.tick(offset+20000,reverse);approx(value(),resumed,0.003);
    w.tick(offset+20050,reverse);assert(value()>0&&value()<resumed);
    if(version==='SnowfallV2')approx(s.getStats().ledgerError,0,0.003);
    w.destroy();
  }
});

test('round1 idle real-renderer batches stay below 10Hz for roofs, shared ancestors, masks and canvas in both modes',t=>{
  for(const version of ['SnowfallV1','SnowfallV2']) {
    const w=world(),shared=new w.Element(0,1000,0);shared.box.height=800;shared.computed.overflow='hidden';
    const els=Array.from({length:64},()=>new w.Element());for(const el of els)el.parentElement=shared;
    const masks=Array.from({length:64},()=>new w.Element(300));w.setNodes(els);w.setMasks(masks);w.render('/',version);w.run(2);w.resetReads();w.run(1,2000);
    for(const [el,count] of w.rectReads)assert(count<=10,`${version} idle rect ${count} for ${el===shared?'ancestor':el===w.canvas?'canvas':'element'}`);
    for(const count of w.styleReads.values())assert(count<=10,`${version} idle style ${count}`);
    assert.equal(w.rectReads.get(w.canvas)||0,0);assert((w.rectReads.get(shared)||0)<=2);
    t.diagnostic(JSON.stringify({version,seconds:1,roofMaxReads:Math.max(...els.map(el=>w.rectReads.get(el)||0)),maskMaxReads:Math.max(...masks.map(el=>w.rectReads.get(el)||0)),sharedAncestorReads:w.rectReads.get(shared)||0,canvasReads:w.rectReads.get(w.canvas)||0}));
    w.destroy();
  }
});

test('round1 motion refreshes only the affected subtree and shares ancestor/mask reads across real paint',t=>{
  for(const version of ['SnowfallV1','SnowfallV2']) {
    const w=world(),shared=new w.Element(0,1000,0);shared.box.height=800;shared.computed.overflow='hidden';
    const els=Array.from({length:64},()=>new w.Element());for(const el of els)el.parentElement=shared;
    w.setNodes(els);w.setMasks(els);w.render('/',version);w.run(2);
    w.time(2100);w.emit('transitionrun',{type:'transitionrun',target:els[0],propertyName:'transform'});w.tick(2100);w.resetReads();
    for(let i=1;i<=15;i++){els[0].box.top=100-i/10;els[0].computed.transform=`matrix(1, 0, 0, 1, 0, ${-i/10})`;w.tick(2100+i*1000/30);}
    assert((w.rectReads.get(els[0])||0)>=10);for(const el of els.slice(1))assert((w.rectReads.get(el)||0)<=1);
    assert((w.rectReads.get(shared)||0)<=1);
    t.diagnostic(JSON.stringify({version,motionSeconds:.5,movingReads:w.rectReads.get(els[0])||0,stationaryMaxReads:Math.max(...els.slice(1).map(el=>w.rectReads.get(el)||0)),sharedAncestorReads:w.rectReads.get(shared)||0}));
    w.emit('transitionend',{type:'transitionend',target:els[0],propertyName:'transform'});w.tick(2650);w.resetReads();w.run(.5,2650);
    assert((w.rectReads.get(els[0])||0)<=1);w.destroy();
  }
});

test('round1 document scroll reuses ordinary rects while sticky/fixed/inner-scroll follow actual geometry in both modes',()=>{
  for(const version of ['SnowfallV1','SnowfallV2']) {
    const w=world({nativeRect:true}),els=Array.from({length:64},()=>new w.Element());els[1].computed.position='sticky';els[2].computed.position='fixed';
    const inner=new w.Element(0,500,0);inner.box.height=800;inner.computed.overflow='auto';els[3].parentElement=inner;
    const protectedText=new w.Element(300);w.setNodes(els);w.setMasks([protectedText]);w.render('/',version);w.run(2);
    const s=w.controller();assert(s.land(50,97,102,1,2000));w.resetReads();
    for(let i=1;i<=12;i++){
      const scroll=i*2;w.window.scrollY=scroll;for(const el of els)if(!['sticky','fixed'].includes(el.computed.position))el.box.top=100-scroll;
      protectedText.box.top=300-scroll;w.time(2000+i*1000/30);w.emit('scroll');w.tick(2000+i*1000/30);
      w.paths.length=0;s.drawPowder(w.context,0);const curves=w.paths.filter(p=>p.kind==='fill').flatMap(p=>p.path.filter(v=>v[0]==='curve'));
      assert(curves.some(p=>p[2]<101-scroll&&p[2]>95-scroll));
    }
    assert((w.rectReads.get(els[0])||0)<=4);assert((w.rectReads.get(els[1])||0)>=10);assert((w.rectReads.get(els[2])||0)>=10);
    assert((w.rectReads.get(inner)||0)<=12);
    // An inner-scroll event invalidates only that container's descendants.
    w.resetReads();els[3].box.top-=5;w.emit('scroll',{target:inner});w.tick(2500);assert((w.rectReads.get(els[3])||0)>0);w.destroy();
  }
});
