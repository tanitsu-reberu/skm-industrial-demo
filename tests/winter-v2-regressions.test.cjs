/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');

// Runs the shipped modules, not a second implementation of their math/lifecycle.
function world({width=1000,height=800,local=true,reduced=false,flags={},offset=0,nativeRect=false,sourceOverrides={}}={}) {
  let now=offset, next=0, route='/', nodes=[], masks=[], modal=false, commands, effect, cleanup, deps;
  const controllers=[], refreshTimes=[], rectReads=new Map(), styleReads=new Map();
  const frames=new Map(), listeners=new Map(), vvListeners=new Map(), observers=[], paths=[];
  const target=(store)=>({addEventListener(k,f){if(!store.has(k))store.set(k,new Set());store.get(k).add(f);},removeEventListener(k,f){store.get(k)?.delete(f);}});
  const emit=(store,k,event={})=>{for(const f of [...(store.get(k)||[])])f(event);};
  class KeyframeEffect {
    constructor(frames,timing){this.frames=frames;this.timing=timing;}
    getKeyframes(){return this.frames;}
    getTiming(){return this.timing;}
  }
  class Element extends EventTarget {
    constructor(top=100,width=80,left=20) {super();this.box={top,left,width,height:100};this.dataset={snowSurface:'card'};this.tagName='DIV';this.style={setProperty(k,v,p=''){this[k]=v;(this.priorities??={})[k]=p;},getPropertyValue(k){return this[k]||'';},getPropertyPriority(k){return this.priorities?.[k]||'';},removeProperty(k){delete this[k];if(this.priorities)delete this.priorities[k];}};this.computed={display:'block',visibility:'visible',opacity:'1',transform:'none',borderTopLeftRadius:'0'};this.parentElement=null;}
    closest(selector){
      if(selector==='[data-no-snow], [inert], #mobile-navigation') {
        if(Object.hasOwn(this.dataset,'noSnow'))return this;
        for(let node=this.parentElement;node;node=node.parentElement)if(Object.hasOwn(node.dataset,'noSnow'))return node;
        return null;
      }
      return selector.startsWith('[data-snow-surface')?this:null;
    }
    matches(selector){return selector.includes('[data-no-snow]')&&Object.hasOwn(this.dataset,'noSnow');}
    contains(el){for(let node=el;node;node=node.parentElement)if(node===this)return true;return false;}
    getBoundingClientRect(){rectReads.set(this,(rectReads.get(this)||0)+1);const b=this.box,rect={...b,right:b.left+b.width,bottom:b.top+b.height};return nativeRect?Object.create(rect):rect;}
    setAttribute(k,v){this.attributes??={};this.attributes[k]=v;}
    hasAttribute(k){return Object.hasOwn(this.attributes||{},k);}
    appendChild(el){el.remove();el.parentElement=this;(this.children??=[]).push(el);return el;}
    remove(){if(this.parentElement)this.parentElement.children=(this.parentElement.children||[]).filter(el=>el!==this);this.parentElement=null;}
    get offsetParent(){for(let el=this.parentElement;el;el=el.parentElement)if(((el.style.position||el.computed.position)&&(el.style.position||el.computed.position)!=='static')||(el.computed.transform&&el.computed.transform!=='none'))return el;return null;}
    querySelectorAll(){return (this.children||[]).flatMap(el=>[el,...el.querySelectorAll()]);}
    getAnimations(){return this.animations||[];}
    animate(frames,timing){const animation={effect:new KeyframeEffect(frames,timing),startTime:now,currentTime:0,playbackRate:1,playState:'running',cancel(){this.playState='idle';},pause(){this.playState='paused';}};(this.animations??=[]).push(animation);return animation;}
  }
  let currentPath=[];
  let currentClips=[];const clipStack=[];
  const context=new Proxy({
    save(){clipStack.push([...currentClips]);},restore(){currentClips=clipStack.pop()||[];},
    beginPath(){currentPath=[];},rect(...a){currentPath.push(['rect',...a]);},moveTo(...a){currentPath.push(['move',...a]);},
    quadraticCurveTo(...a){currentPath.push(['curve',...a]);},lineTo(...a){currentPath.push(['line',...a]);},ellipse(...a){currentPath.push(['ellipse',...a]);},clip(rule){const clip={rule,path:[...currentPath]};currentClips.push(clip);paths.push({kind:'clip',...clip});},
    arc(...a){currentPath.push(['arc',...a]);},
    fill(){paths.push({kind:'fill',path:[...currentPath],clips:[...currentClips]});},drawImage(){paths.push({kind:'image'});},
    translate(...a){paths.push({kind:'translate',args:a});},
    setTransform(...a){paths.push({kind:'transform',args:a});},
    createRadialGradient(){return {addColorStop(){}};},
  },{get:(o,k)=>o[k]??(()=>{})});
  const canvas={width:300,height:150,style:{},box:{left:0,top:0},getBoundingClientRect(){rectReads.set(this,(rectReads.get(this)||0)+1);return this.box;},getContext:()=>context};
  const document={...target(listeners),documentElement:{dataset:{}},body:{},hidden:false,activeElement:null,
    createElement:()=>{const el=new Element();el.tagName='CANVAS';el.width=300;el.height=150;el.getContext=()=>context;return el;},querySelector:s=>s==='[role="dialog"], #mobile-navigation'&&modal?{}:null,
    querySelectorAll:s=>s==='nav.fixed'?[]:s.startsWith('form,')?masks:nodes};
  const window={...target(listeners),innerWidth:width,innerHeight:height,screen:{height},scrollY:0,devicePixelRatio:1,
    dispatchEvent(event){emit(listeners,event.type,event);return !event.defaultPrevented;},
    performance:{now:()=>now},localStorage:{getItem:()=>local?'true':'false',setItem(){}},location:{search:''},matchMedia:()=>({matches:false}),
    requestAnimationFrame:f=>{frames.set(++next,f);return next;},cancelAnimationFrame:id=>frames.delete(id),
    visualViewport:{...target(vvListeners),offsetTop:0,offsetLeft:0,width,height}};
  document.body=new Element(0,width,0);document.body.computed.position='static';
  const cache=new Map();
  const hooks={useRef:()=>({current:canvas}),useEffect(fn,d){effect={fn,d};},useState:v=>[v,()=>{}],useLayoutEffect(){},useCallback:fn=>fn};
  const overrides={react:hooks,'next/navigation':{usePathname:()=>route},'@/components/use-reduced-motion':{useReducedMotion:()=>reduced}};
  function load(file) {
    if(cache.has(file))return cache.get(file).exports;
    const m={exports:{}};cache.set(file,m);
    const code=ts.transpileModule(sourceOverrides[file]??fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    const req=name=>{
      if(Object.hasOwn(overrides,name))return overrides[name];
      if(name.startsWith('.'))return load(path.relative(root,path.resolve(root,path.dirname(file),name+'.ts')));
      if(name.startsWith('@/')) {
        const base=name.slice(2), loaded=load(['.ts','.tsx'].map(ext=>base+ext).find(f=>fs.existsSync(path.join(root,f))));
        const factory=base==='components/snow-surfaces'?'createSnowSurfaces':base==='components/snow-surfaces-v1'?'createSnowSurfacesV1':null;
        return factory?{...loaded,[factory]:(...args)=>{const controller=loaded[factory](...args);const refresh=controller.refresh;controller.refresh=(now,...rest)=>{refreshTimes.push(now);return refresh(now,...rest);};controllers.push(controller);return controller;}}:loaded;
      }
      return require(name);
    };
    vm.runInNewContext('(function(require,module,exports){'+code+'\n})',{window,document,performance:window.performance,getComputedStyle:el=>{styleReads.set(el,(styleReads.get(el)||0)+1);return {...el.computed,position:el.style.position||el.computed.position};},Element,
      MutationObserver:class {constructor(fn){this.fn=fn;observers.push(this);}observe(){}disconnect(){this.closed=true;}},
      Math,Float32Array,URLSearchParams,CustomEvent,KeyframeEffect,process:{env:flags},Set,Map})(req,m,m.exports);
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

test('natural boundary stream reaches all service and home FAQ roofs without direct deposits',()=>{
  for(const intensity of [40,90])for(const {width,roofWidth,count,height=800,start=180,gap=100,offset,buttonHeight=56} of [
    {width:390,roofWidth:350,count:3},
    {width:1000,roofWidth:960,count:3},
    {width:1920,roofWidth:1216,count:3},
    {width:2560,roofWidth:1216,count:3},
    {width:390,roofWidth:350,count:5},
    {width:1000,roofWidth:768,count:5},
    {width:1280,roofWidth:768,count:5},
    {width:1440,roofWidth:768,count:5},
    {width:1920,roofWidth:768,count:5},
    {width:2560,roofWidth:768,count:5},
    {width:1280,roofWidth:766.9333,count:5,height:960,start:341.8667,gap:77.0667,offset:250.6667,buttonHeight:64},
    {width:390,roofWidth:345.6,count:5,height:844,start:243.975,gap:93.0667,offset:16.5333,buttonHeight:80},
  ])for(const seed of width===2560?[20261208,20261209,20261210]:[20261208]) {
    const w=world({width,height,sourceOverrides:{'components/snowfall.tsx':fs.readFileSync(path.join(root,'components/snowfall.tsx'),'utf8').replace('const DEFAULT_SEED = 20261208;',`const DEFAULT_SEED = ${seed};`)}});
    const tops=Array.from({length:count},(_,i)=>start+i*gap),left=offset??(width-roofWidth)/2;
    const buttons=tops.map(top=>{const el=new w.Element(top,roofWidth,left);el.tagName='BUTTON';el.box.height=buttonHeight;el.dataset.snowSurface='faq';el.computed.position='relative';el.parentElement=w.document.body;return el;});
    const physics=w.load('lib/snow-physics.ts'),advance=physics.advanceParticleV2,births=[],seen=new WeakSet();
    physics.advanceParticleV2=(p,...args)=>{
      if(p.foreground&&!p.isAggregate&&!seen.has(p)){
        seen.add(p);births.push({x:p.x,y:p.y,radius:p.radius,size:p.size,mass:p.mass});
        assert(Number.isFinite(p.drift)&&Number.isFinite(p.vx));
        assert(p.y===-p.size||p.x===-p.radius||p.x===width+p.radius,'every new mass particle starts at a real viewport boundary');
      }
      return advance(p,...args);
    };
    w.setNodes(buttons);w.render(count===5?'/':'/services/fixture','SnowfallV2',intensity);w.run(35);
    const s=w.controller(),roofs=s.getSurfaceDiagnostics().filter(row=>tops.includes(row.rect.top));
    assert.equal(roofs.length,count);
    assert(roofs.every(row=>row.landings>0&&row.stored>0),JSON.stringify({width,roofWidth,count,intensity,seed,roofs}));
    approx(s.getLedger().in,births.reduce((sum,p)=>sum+p.mass,0),0.02);
    approx(s.getStats().ledgerError,0,0.02);
    for(const button of buttons)assert(button.children?.some(child=>child.hasAttribute('data-snow-cap')));
    const before=s.getLedger().stored;
    for(const delta of [80,-80]){
      w.emit('transitionrun',{type:'transitionrun',target:buttons[0].parentElement,propertyName:'grid-template-rows'});
      for(const button of buttons.slice(1))button.box.top+=delta;
      w.mutate();w.time(35000);s.refresh(35000,0);s.drawPowder(w.context,0,35000);
      approx(s.getLedger().stored,before,0.02);
      for(const button of buttons)assert(button.children?.some(child=>child.hasAttribute('data-snow-cap')),'natural pile survives accordion reflow');
      w.emit('transitionend',{type:'transitionend',target:buttons[0].parentElement,propertyName:'grid-template-rows'});
    }
    console.log(JSON.stringify({probe:'natural-faq',width,roofWidth,count,intensity,seed,seconds:35,landings:roofs.map(row=>({top:row.rect.top,count:row.landings}))}));
    w.destroy();
  }
});

test('FAQ boundary routing prioritizes missed roofs over roofs already reached',()=>{
  const w=world(),buttons=[180,280,380].map(top=>{
    const el=new w.Element(top,600,20);el.tagName='BUTTON';el.box.height=56;
    el.dataset.snowSurface='faq';el.computed.position='relative';el.parentElement=w.document.body;return el;
  });
  w.setNodes(buttons);const s=w.surface();w.time(1000);s.refresh(1000,0);
  assert(s.land(50,177,182,1,1000));
  for(let i=0;i<8;i++)assert.notEqual(s.nextBoundaryTarget().top,180,'successful upper roof must yield to both missed roofs');
  assert(s.land(50,277,282,1,1000));
  for(let i=0;i<8;i++)assert.equal(s.nextBoundaryTarget().top,380,'last missed roof keeps priority until a real landing');
  s.destroy();
});

test('closed answer masks cannot erase lower FAQ roofs; partial opening clips only visible text',()=>{
  const w=world(),clip=new w.Element(170,600,0),paragraph=new w.Element(170,600,0);
  clip.box.height=0;clip.computed.overflow='hidden';paragraph.box.height=350;paragraph.tagName='P';paragraph.parentElement=clip;
  const buttons=[100,300,500].map(top=>{const el=new w.Element(top,600,0);el.tagName='BUTTON';el.box.height=56;el.computed.position='relative';el.parentElement=w.document.body;return el;});
  w.setNodes(buttons);w.setMasks([paragraph]);
  const original=w.document.querySelectorAll;
  w.document.querySelectorAll=selector=>selector.startsWith('input, textarea, select, img, picture')?[paragraph]:original(selector);
  const geometry=w.load('components/snow-surfaces.ts').createWinterGeometryCache();
  geometry.begin(0,true);assert.equal(geometry.visibleRect(paragraph),null);
  clip.box.height=45;geometry.begin(1,true);const visible=geometry.visibleRect(paragraph);
  approx(visible.top,170);approx(visible.bottom,215);approx(visible.height,45);
  clip.box.height=0;geometry.begin(2,true);assert.equal(geometry.visibleRect(paragraph),null);
  const s=w.surface();w.time(1000);s.refresh(1000,0);
  for(const top of [100,300,500])assert(s.land(50,top-3,top+2,1,1000));
  const mass=s.getLedger().stored;w.paths.length=0;s.drawPowder(w.context,0,1000);
  for(const button of buttons)assert(button.children?.some(child=>child.hasAttribute('data-snow-cap')),'every question retains its own painted pile');
  assert(!w.paths.some(p=>p.kind==='clip'&&p.rule==='evenodd'&&p.path.some(v=>v[0]==='rect'&&v[2]===170&&v[4]===350)),'hidden paragraph must not mask lower piles');
  s.clipProtected(w.context,1000,800);
  assert(!w.paths.some(p=>p.kind==='clip'&&p.rule==='evenodd'&&p.path.some(v=>v[0]==='rect'&&v[2]===170&&v[4]===350)));
  approx(s.getLedger().stored,mass);s.destroy();
});

test('accordion layout transitions refresh sibling roofs until every layout property ends or cancels',()=>{
  const w=world(),panel=new w.Element(),sibling=new w.Element(300),outside=new w.Element(500);
  const geometry=w.load('components/snow-surfaces.ts').createWinterGeometryCache();
  geometry.begin(0,true);geometry.rect(sibling);geometry.rect(outside);
  geometry.motion({type:'transitionrun',target:panel,propertyName:'grid-template-rows'},10);
  for(let i=1;i<=5;i++) {
    sibling.box.top+=8;outside.box.top+=8;geometry.begin(10+i*16,false);
    approx(geometry.rect(sibling).top,sibling.box.top);approx(geometry.rect(outside).top,outside.box.top);
  }
  geometry.motion({type:'transitionrun',target:panel,propertyName:'height'},100);
  geometry.motion({type:'transitionend',target:panel,propertyName:'grid-template-rows'},110);
  geometry.begin(111,false);sibling.box.top+=10;geometry.begin(120,false);
  approx(geometry.rect(sibling).top,sibling.box.top);
  geometry.motion({type:'transitioncancel',target:panel,propertyName:'height'},130);
  geometry.begin(131,false);geometry.rect(sibling);w.resetReads();geometry.begin(147,false);geometry.rect(sibling);
  assert.equal(w.rectReads.size,0,'idle cache resumes after cancellation');
  geometry.clear();
});

test('a positioned FAQ roof carries its cap through sibling reflow without another JS paint',()=>{
  const w=world(),section=new w.Element(50,900,0),button=new w.Element(300,600,20);
  section.computed.transform='matrix(1,0,0,1,0,0)';section.parentElement=w.document.body;
  button.tagName='BUTTON';button.dataset.snowSurface='control';button.computed.position='relative';button.parentElement=section;
  w.setNodes([button]);const s=w.surface();w.time(1000);s.refresh(1000,0);
  assert(s.land(50,297,302,1,1000));s.drawPowder(w.context,0,1000);
  const cap=button.children?.find(el=>el.hasAttribute('data-snow-cap'));assert(cap,'cap must be attached to the question button');
  const localTop=parseFloat(cap.style.top),mass=s.getLedger().stored;
  for(const shift of [80,-40,120,-160]) {
    button.box.top+=shift;
    approx(parseFloat(cap.style.top),localTop);assert.equal(cap.parentElement,button);
    approx(s.getLedger().stored,mass);
  }
  s.destroy();
});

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

test('legacy local off cannot override admin setting; internal stop and resume reset clock',()=>{
  const w=world({width:390,height:844,local:false});w.render();assert(w.frames.size>0);w.bus.setLocalWinterPreference(false);assert.equal(w.frames.size,0);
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


test('winter actual stream at default 40 deposits naturally in 35s on buttons and cards (no manual land calls)', t => {
  const w=world({width:1365,height:618});
  const a=new w.Element(180,300,120), b=new w.Element(180,300,640);
  for(const el of [a,b]) {el.tagName='BUTTON';el.dataset.snowSurface='control';el.box.height=48;el.computed.borderTopLeftRadius='8';}
  const c=new w.Element(340,350,100), d=new w.Element(340,350,650);
  w.setNodes([a,b,c,d]);w.setMasks([a,b]);w.render('/','SnowfallV2',40);
  assert(w.controller().getSurfaceDiagnostics().every(s=>s.stored===0&&s.landings===0));
  // Discard recorded draw history per frame to bound this test's own memory.
  for(let i=1;i<=35*60;i++){w.tick(i*1000/60);w.paths.length=0;}
  const surfaces=w.controller().getSurfaceDiagnostics();
  t.diagnostic(JSON.stringify(surfaces));
  assert(surfaces.every(s=>s.landings>0&&s.pileHeight>0.1), 'each exposed roof needs actual natural deposits');
  assert(surfaces.every(s=>s.maxEdgeGap<0.01));
  assert(w.snapshot().bgCount+w.snapshot().fgCount<=100);approx(w.snapshot().ledgerError,0,0.01);
  w.destroy();
});

test('winter ordinary and sticky roofs keep their drawn pixels on the live edge through scale, nested scroll and return',()=>{
  const w=world(), parent=new w.Element(50,600,0), el=new w.Element(100,160,20);
  parent.box.height=500;parent.computed.overflow='auto';el.parentElement=parent;
  w.setNodes([el]);const s=w.surface();seed(w,s);let mass=s.getLedger().stored;
  for(const [at,top,left,width,transform] of [
    [1016,94,18,168,'matrix(1.05, 0, 0, 1.05, 0, -6)'],
    [1032,97,22,157,'matrix3d(0.98,0,0,0,0,0.98,0,0,0,0,1,0,0,2,0,1)'],
    [1048,81,22,157,'matrix3d(0.98,0,0,0,0,0.98,0,0,0,0,1,0,0,2,0,1)'],
    [1064,100,20,160,'none']]) {
    w.time(at);el.box={...el.box,top,left,width};el.computed.transform=transform;
    w.emit('transitionrun',{type:'transitionrun',target:el,propertyName:'transform'});
    w.emit('scroll',{target:parent});s.refresh(at,0);w.paths.length=0;s.drawPowder(w.context,0,at);
    const cap=w.paths.find(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='curve'));assert(cap,'scale must keep visible pile');
    assert(cap.path.filter(p=>p[0]==='curve').every(p=>p[2]<=top+0.001&&p[2]>=top-4.001));
    const diagnostic=s.getSurfaceDiagnostics()[0];assert(diagnostic.maxEdgeGap<0.01);approx(s.getLedger().stored,mass,0.002);
  }
  s.destroy();
});

test('winter parent header and anchor masks do not cut away a nested button exterior roof',()=>{
  const w=world(), header=new w.Element(0,1000,0), anchor=new w.Element(80,400,0), button=new w.Element(100,160,20);
  header.tagName='HEADER';header.box.height=180;anchor.tagName='A';anchor.parentElement=header;button.parentElement=anchor;
  button.tagName='BUTTON';button.dataset.snowSurface='control';button.box.height=48;
  w.setNodes([button]);w.setMasks([header,anchor,button]);const s=w.surface();seed(w,s);w.paths.length=0;s.drawPowder(w.context,0);
  const capIndex=w.paths.findIndex(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='curve'));assert(capIndex>=0);
  const before=w.paths.slice(0,capIndex).filter(p=>p.kind==='clip');
  assert(!before.some(p=>p.rule==='evenodd'&&p.path.some(v=>v[0]==='rect'&&v[2]===0&&v[4]===180)));
  s.destroy();
});

test('winter touch cancel, out-and-back swipe, scroll and cancel followed by up never shed or prevent activation',()=>{
  const w=world(),el=new w.Element();w.setNodes([el]);const s=w.surface();seed(w,s);
  let prevented=0;const ev={target:el,isPrimary:true,button:0,pointerId:4,clientX:50,clientY:100,pointerType:'touch',preventDefault(){prevented++;}};
  for(const cancel of [()=>w.emit('pointercancel',ev),()=>{w.emit('pointermove',{...ev,clientX:100});w.emit('pointermove',ev);},()=>w.emit('scroll')]) {
    w.emit('pointerdown',ev);cancel();w.emit('pointerup',ev);approx(s.getLedger().stored,5);
  }
  assert.equal(prevented,0);s.destroy();
});

test('winter modal policy pauses all controls and resumes same piles; clear emits powder at existing pile origin',()=>{
  const w=world(),el=new w.Element();w.setNodes([el]);const s=w.surface();seed(w,s);
  w.setModal(true);w.time(1100);w.mutate();s.refresh(1100,0.03);w.paths.length=0;s.drawPowder(w.context,0);
  assert(!w.paths.some(p=>p.kind==='fill'));assert(!s.land(50,90,110,1,1100));approx(s.getLedger().stored,5);
  w.setModal(false);w.time(1200);w.mutate();s.refresh(1200,0);s.clearVisible(1200);w.time(1300);s.refresh(1300,0.03);
  assert(s.getStats().dustCount>0);assert(s.getLedger().stored<5);approx(s.getStats().ledgerError,0,0.002);s.destroy();
});


test('canonical asset cache and security headers remain unchanged across environments',async()=>{
  const configs=[];
  for(const mode of ['development','test','production']) {
    const w=world({flags:{NODE_ENV:mode}});
    const rules=await w.load('next.config.ts').default.headers();
    const chunks=rules.find(rule=>rule.source==='/_next/static/chunks/:path*');
    assert.equal(chunks.headers.find(header=>header.key==='Cache-Control').value,
      'public, max-age=31536000, immutable');
    configs.push(rules.filter(rule=>!rule.headers.some(header=>header.key==='Cache-Control')));
  }
  assert.equal(JSON.stringify(configs[0]),JSON.stringify(configs[1]));
  assert.equal(JSON.stringify(configs[0]),JSON.stringify(configs[2]));
});

test('winter identical 35-second natural runs at low/default/high produce increasing actual deposits without gravity changes',t=>{
  const results=[];
  for(const intensity of [20,40,90]) {
    const w=world({width:1365,height:618}),el=new w.Element(300,1100,100);w.setNodes([el]);w.render('/','SnowfallV2',intensity);
    for(let i=1;i<=35*60;i++){w.tick(i*1000/60);w.paths.length=0;}
    const diagnostics=w.controller().getSurfaceDiagnostics();results.push({intensity,landings:diagnostics[0].landings,stored:diagnostics[0].stored});w.destroy();
  }
  t.diagnostic(JSON.stringify(results));assert(results[0].landings<results[1].landings&&results[1].landings<results[2].landings);assert(results[0].stored<results[1].stored&&results[1].stored<results[2].stored);
});


test('public contact dialog receives natural submit-edge snow above content, freezes page piles and preserves field masks',t=>{
  const w=world({width:1365,height:618}),page=new w.Element(180,700,100);
  w.setNodes([page]);w.render('/','SnowfallV2',40);
  for(let i=1;i<=35*60;i++){w.tick(i*1000/60);w.paths.length=0;}
  const controller=w.controller(),before=controller.getSurfaceDiagnostics()[0].stored;assert(before>0);
  const dialog=new w.Element(30,560,400);dialog.box.height=550;dialog.computed.position='fixed';
  const submit=new w.Element(440,500,430);submit.box.height=48;submit.tagName='BUTTON';submit.dataset.snowSurface='control';submit.parentElement=dialog;
  const input=new w.Element(100,500,430);input.box.height=48;input.tagName='INPUT';input.parentElement=dialog;
  const query=w.document.querySelector,queryAll=w.document.querySelectorAll;let open=true,blocking=false;
  w.document.querySelector=selector=>{
    if(selector==='[role="dialog"][data-winter-dialog="contact"]')return open?dialog:null;
    if(selector==='[role="dialog"]:not([data-winter-dialog="contact"]), #mobile-navigation')return blocking?{}:null;
    if(selector==='[role="dialog"], #mobile-navigation')return open?dialog:query(selector);
    return query(selector);
  };
  w.document.querySelectorAll=selector=>selector.startsWith('input, textarea')?[input]:queryAll(selector);
  w.setNodes([page,submit]);w.setMasks([dialog,input,submit]);w.time(35010);w.mutate();
  w.tick(35020);assert.equal(controller.isModalOpen(),false);assert.equal(controller.hasContactDialog(),true);
  assert.equal(w.canvas.style.zIndex,'51');assert(controller.getSurfaceDiagnostics().every(s=>s.stored===0));
  let protectedField=false,clippedDialog=false;
  for(let i=1;i<=35*60;i++){
    w.tick(35020+i*1000/60);
    protectedField ||= w.paths.some(p=>p.kind==='clip'&&p.rule==='evenodd'&&p.path.some(v=>v[0]==='rect'&&v[1]===430&&v[2]===100&&v[4]===48));
    clippedDialog ||= w.paths.some(p=>p.kind==='clip'&&!p.rule&&p.path.some(v=>v[0]==='rect'&&v[1]===400&&v[2]===30&&v[3]===560&&v[4]===550));
    w.paths.length=0;
  }
  const pile=controller.getSurfaceDiagnostics().find(s=>s.label==='controls:button:control');t.diagnostic(JSON.stringify(pile));
  assert(pile&&pile.landings>0&&pile.pileHeight>0.1);assert(pile.maxEdgeGap<0.01);assert(protectedField&&clippedDialog);
  // Another/security dialog still pauses the entire scene, even over contact.
  const stored=controller.getLedger().stored;blocking=true;w.time(70100);w.mutate();w.tick(70100);
  assert(controller.isModalOpen());w.tick(70500);approx(controller.getLedger().stored,stored,0.002);
  blocking=false;open=false;w.setNodes([page]);w.time(71000);w.mutate();w.tick(71000);
  assert.equal(w.canvas.style.zIndex,'');approx(controller.getSurfaceDiagnostics()[0].stored,before,0.002);
  approx(controller.getStats().ledgerError,0,0.01);w.destroy();
});


// Independent Canvas path containment, not the production rounded-edge helper.
function recordedPolygons(commands) {
  const polygons=[];let active=[],last=[0,0];
  const move=(x,y)=>{active=[[x,y]];polygons.push(active);last=[x,y];};
  const line=(x,y)=>{active.push([x,y]);last=[x,y];};
  for(const [kind,...p] of commands) {
    if(kind==='move')move(...p);
    else if(kind==='line')line(...p);
    else if(kind==='rect'){const [x,y,width,height]=p;move(x,y);line(x+width,y);line(x+width,y+height);line(x,y+height);}
    else if(kind==='curve'){
      const [x0,y0]=last,[cx,cy,x,y]=p;
      for(let i=1;i<=200;i++){const t=i/200,u=1-t;line(u*u*x0+2*u*t*cx+t*t*x,u*u*y0+2*u*t*cy+t*t*y);}
    } else if(kind==='ellipse'){
      const [x,y,rx,ry,rotation,start,end,reverse]=p;let span=end-start;
      if(reverse){while(span>0)span-=Math.PI*2;}else{while(span<0)span+=Math.PI*2;}
      const count=Math.ceil(Math.abs(span)/0.002);
      for(let i=0;i<=count;i++){const a=start+span*i/count;line(x+rx*Math.cos(a)*Math.cos(rotation)-ry*Math.sin(a)*Math.sin(rotation),y+rx*Math.cos(a)*Math.sin(rotation)+ry*Math.sin(a)*Math.cos(rotation));}
    } else assert.fail(`Unsupported recorded command: ${kind}`);
  }
  return polygons;
}
function polygonContains(polygons,x,y,rule='nonzero') {
  let winding=0;
  for(const polygon of polygons)for(let i=0,j=polygon.length-1;i<polygon.length;j=i++) {
    const a=polygon[j],b=polygon[i];if((a[1]>y)===(b[1]>y))continue;
    if(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1])>x)winding+=b[1]>a[1]?1:-1;
  }
  return rule==='evenodd'?Math.abs(winding)%2===1:winding!==0;
}
test('R1 actual corner fill intersected with its clips contains no CSS button interior pixels, including axis scaling',()=>{
  for(const [scaleX,scaleY] of [[1,1],[1.08,1.08],[1.12,0.94]])for(const rightCorner of [false,true]) {
    const w=world(),b=new w.Element(100,160*scaleX,20);b.box.height=48*scaleY;b.offsetWidth=160;b.offsetHeight=48;
    b.tagName='BUTTON';b.dataset.snowSurface='control';b.computed.borderTopLeftRadius='8';b.computed.transform=`matrix(${scaleX},0,0,${scaleY},0,0)`;
    w.setNodes([b]);const s=w.surface();w.time(1000);s.refresh(1000,0);
    const x=rightCorner?b.box.left+b.box.width-2.2*scaleX:b.box.left+2.2*scaleX;
    assert(s.land(x,90,120,1,1000));w.paths.length=0;s.drawPowder(w.context,0,1000);
    const fills=w.paths.filter(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='curve')).map(fill=>({poly:recordedPolygons(fill.path),clips:fill.clips.map(c=>({poly:recordedPolygons(c.path),rule:c.rule}))}));
    assert(fills.some(fill=>fill.clips.some(c=>c.poly.some(poly=>poly.length>200))),'roof clip needs curved geometry');
    let painted=0;
    for(let ix=1;ix<80;ix++){
      const localX=ix/10*scaleX,px=rightCorner?b.box.left+b.box.width-localX:b.box.left+localX;
      const cssEdge=b.box.top+8*scaleY*(1-Math.sqrt(1-((8*scaleX-localX)/(8*scaleX))**2));
      for(let iy=-80;iy<180;iy++){
        const py=b.box.top+iy/20*scaleY;
        if(!fills.some(f=>polygonContains(f.poly,px,py)&&f.clips.every(c=>polygonContains(c.poly,px,py,c.rule))))continue;
        painted++;assert(py<=cssEdge+0.02,`snow painted ${py-cssEdge}px inside CSS corner at ${px},${py}`);
      }
    }
    assert(painted>0,'corner pile must remain visible, not disappear');s.destroy();
  }
});

test('R2 nonempty powder is discarded and accounted exactly once on page/contact entry and exit',()=>{
  for(const direction of ['entry','exit']) {
    const w=world({width:1365,height:618}),page=new w.Element(180,300,430),dialog=new w.Element(30,560,400),submit=new w.Element(440,500,430);
    for(const button of [page,submit]){button.tagName='BUTTON';button.dataset.snowSurface='control';button.box.height=48;}
    dialog.box.height=550;dialog.computed.position='fixed';submit.parentElement=dialog;
    let open=direction==='exit';const query=w.document.querySelector;
    w.document.querySelector=q=>q==='[role="dialog"][data-winter-dialog="contact"]'?open?dialog:null:q==='[role="dialog"]:not([data-winter-dialog="contact"]), #mobile-navigation'?null:q==='[role="dialog"], #mobile-navigation'?open?dialog:null:query(q);
    w.setNodes(open?[page,submit]:[page]);w.render('/','SnowfallV2',40);w.run(2);
    const s=w.controller(),target=open?submit:page,y=target.box.top;
    assert(s.land(500,y-10,y+10,2,2000));
    w.emit('pointerdown',{target,isPrimary:true,button:0,pointerId:1,clientX:500,clientY:y,pointerType:'mouse'});
    assert(s.getStats().dustCount>0);const before=s.getLedger().airborne,budget=s.getLedger().budgetOut;
    open=!open;w.setNodes(open?[page,submit]:[page]);w.time(2010);w.mutate();
    // This short paint cannot spawn a new arrival after the context budget resets.
    w.paths.length=0;w.tick(2050);assert.equal(s.getStats().dustCount,0);
    approx(s.getLedger().airborne,0,0.002);approx(s.getLedger().budgetOut-budget,before,0.002);
    const once=s.getLedger().budgetOut;s.refresh(2051,0);approx(s.getLedger().budgetOut,once);
    s.drawPowder(w.context,0,2051);assert(!w.paths.some(p=>p.kind==='fill'&&!p.path.some(v=>v[0]==='curve')));
    approx(s.getStats().ledgerError,0,0.01);w.destroy();
  }
});

function denseRoof(w,s,el) {
  w.time(1000);s.refresh(1000,0);
  for(let pass=0;pass<6;pass++)for(let x=el.box.left+8;x<el.box.left+el.box.width-8;x+=16)
    s.land(x,el.box.top-14,el.box.top+14,2,1000);
  return s.getSurfaceDiagnostics().find(d=>d.rect.left===el.box.left);
}
const mouse=(target,x,y,extra={})=>({target,clientX:x,clientY:y,pointerType:'mouse',buttons:0,isPrimary:true,button:0,pointerId:1,...extra});

test('native body entry sheds a substantial dense button/card pile once, with bounded real chunk-to-powder mass and no geometry-triggered avalanche',t=>{
  for(const control of [false,true]) {
    const w=world(),el=new w.Element(180,600,20),far=new w.Element(400,200,780);
    if(control){el.tagName='BUTTON';el.dataset.snowSurface='control';el.box.height=48;}
    w.setNodes([el,far]);const s=w.surface();const before=denseRoof(w,s,el);denseRoof(w,s,far);
    const farMass=s.getSurfaceDiagnostics().find(d=>d.rect.left===780).stored;
    assert(before.stored>900,'fixture must challenge the old 32-U shedding ceiling');
    const e=mouse(el,320,el.box.top+el.box.height*0.7);w.time(2000);w.resetReads();
    w.emit('pointerover',e);assert.equal(w.rectReads.size,0,'native entry uses the shared geometry batch');
    const after=s.getSurfaceDiagnostics().find(d=>d.rect.left===20),interaction=after.lastInteraction;
    assert(interaction);assert.equal(interaction.kind,'entry');assert(interaction.removedMass>before.stored*0.35);
    assert(interaction.removedMass>300);approx(before.stored-after.stored,interaction.removedMass,0.001);
    assert(interaction.particles>=4&&interaction.particles<=8);approx(s.getSurfaceDiagnostics().find(d=>d.rect.left===780).stored,farMass);
    const airborne=s.getLedger().airborne,outBefore=s.getLedger().physicalOut;approx(airborne,interaction.removedMass,0.001);
    w.paths.length=0;s.drawPowder(w.context,0,2000);
    const chunks=w.paths.filter(p=>p.kind==='fill').flatMap(p=>p.path.filter(a=>a[0]==='arc'));
    assert(chunks.length>=4);assert(chunks.every(a=>a[2]<el.box.top&&a[3]>=1.6),'chunks originate visibly above the actual roof');
    // Middle down can position a real pointer without invoking the left press impulse.
    w.emit('pointerdown',{...e,button:1});approx(s.getLedger().stored,after.stored+farMass,0.001);
    const child=new w.Element();child.parentElement=el;
    w.emit('pointerover',{...e,target:child,relatedTarget:el});
    for(let i=1;i<=8;i++) {
      w.time(2000+i*40);el.box.top=180-i/2;el.box.width=600+i;
      w.emit('transitionrun',{type:'transitionrun',target:el,propertyName:'transform'});
      w.emit('pointerout',{...e,relatedTarget:null});w.emit('pointerover',e);
      s.refresh(2000+i*40,0.04);s.drawPowder(w.context,0.04,2000+i*40);
    }
    approx(s.getLedger().airborne,airborne,0.003);assert(s.getStats().dustCount<=64);
    assert(s.getStats().dustCount>interaction.particles,'real chunks split into lighter particles');
    w.paths.length=0;s.drawPowder(w.context,0,2350);
    const dust=w.paths.filter(p=>p.kind==='fill').flatMap(p=>p.path.filter(a=>a[0]==='arc'));
    assert(dust.every(a=>a[3]<=1.6));assert(dust.some(a=>a[2]<180));
    for(let i=0;i<30;i++)s.drawPowder(w.context,0.05,2400+i*50);
    approx(s.getLedger().airborne,0,0.001);approx(s.getLedger().physicalOut-outBefore,interaction.removedMass,0.003);
    approx(s.getStats().ledgerError,0,0.01);
    t.diagnostic(JSON.stringify({control,before:before.stored,...interaction}));s.destroy();
  }
});

test('entry rearms only after an actual exit; native press and fast body/roof sweeps remove real local mass without clearing distant roofs',()=>{
  const w=world(),el=new w.Element(180,700,20),far=new w.Element(500,180,800);w.setNodes([el,far]);const s=w.surface();
  denseRoof(w,s,el);denseRoof(w,s,far);const e=mouse(el,200,240);
  w.time(2000);w.emit('pointerover',e);const once=s.getLedger().stored;
  w.time(3000);w.emit('pointerover',e);approx(s.getLedger().stored,once);
  w.emit('pointermove',mouse(w.document.body,760,350));
  w.emit('pointerout',mouse(w.document.body,760,350,{relatedTarget:w.document.body}));
  w.time(3300);w.emit('pointerover',e);assert(s.getLedger().stored<once);
  const beforePress=s.getLedger().stored;w.time(3400);w.emit('pointerdown',e);assert(s.getLedger().stored<beforePress-30);
  assert.equal(s.getSurfaceDiagnostics().find(d=>d.rect.left===20).lastInteraction.kind,'press');
  const distant=s.getSurfaceDiagnostics().find(d=>d.rect.left===800).stored;
  const beforeSweep=s.getLedger().stored;w.time(3600);w.emit('pointermove',mouse(el,80,240));w.time(3620);w.emit('pointermove',mouse(el,200,240));
  assert(s.getLedger().stored<beforeSweep-5);approx(s.getSurfaceDiagnostics().find(d=>d.rect.left===800).stored,distant);
  assert.equal(s.getSurfaceDiagnostics().find(d=>d.rect.left===20).lastInteraction.kind,'sweep');
  approx(s.getStats().ledgerError,0,0.01);s.destroy();
});

test('hover avalanche is suppressed during scroll, hidden, reduced motion and blocking dialog; touch swipe never triggers entry',()=>{
  for(const state of ['scroll','hidden','reduced','modal','touch']) {
    const w=world(),el=new w.Element(180,600,20);w.setNodes([el]);const s=state==='reduced'?w.load('components/snow-surfaces.ts').createSnowSurfaces(true,true):w.surface();
    if(state!=='reduced')denseRoof(w,s,el);
    const before=s.getLedger().stored;w.time(2000);
    if(state==='scroll')w.emit('scroll');if(state==='hidden')w.document.hidden=true;if(state==='modal')w.setModal(true);
    w.emit('pointerover',mouse(el,200,240,{pointerType:state==='touch'?'touch':'mouse'}));
    w.emit('transitionrun',{type:'transitionrun',target:el,propertyName:'transform'});
    approx(s.getLedger().stored,before);assert.equal(s.getStats().dustCount,0);s.destroy();
  }
});

test('HeaderNav ships exclusion on its three actual links only; CTA and logo remain eligible',()=>{
  const w=world(),tree=w.load('components/header-nav.tsx').HeaderNav();
  const walk=n=>!n?[]:Array.isArray(n)?n.flatMap(walk):n.props?[n,...walk(n.props.children)]:[];
  const links=walk(tree).filter(n=>n.props.href);
  assert.equal(links.length,3);assert(links.every(n=>Object.hasOwn(n.props,'data-no-snow')));
  const nodes=links.map(()=>{const el=new w.Element(40,100,20);el.tagName='A';el.dataset.noSnow='';return el;});
  const cta=new w.Element(140,200,20),logo=new w.Element(140,200,300);cta.tagName='BUTTON';logo.tagName='A';
  w.setNodes([...nodes,cta,logo]);const s=w.surface();w.time(1000);s.refresh(1000,0);
  assert.equal(s.getStats().trackedSurfaces,2);assert.equal(s.getStats().eligibleSurfaces,2);s.destroy();
});

test('natural equal active 15/30s runs at 20/40/90 measure first meaningful pile, coverage and mass, never prefill',t=>{
  const results=[];
  for(const intensity of [20,40,90]) {
    const w=world({width:1365,height:618}),el=new w.Element(180,1100,100);w.setNodes([el]);w.render('/','SnowfallV2',intensity);
    assert.equal(w.controller().getLedger().stored,0);
    const row={intensity,firstMeaningful:null};
    for(let i=1;i<=30*60;i++) {
      w.tick(i*1000/60);w.paths.length=0;
      if(i%6===0) {
        const d=w.controller().getSurfaceDiagnostics()[0];
        if(row.firstMeaningful===null&&d.stored>=30&&d.coverage>=0.02)row.firstMeaningful=i/60;
        if(i===15*60||i===30*60)row[i/60]={mass:d.stored,coverage:d.coverage,landings:d.landings};
      }
    }
    assert(w.snapshot().bgCount+w.snapshot().fgCount<=100);approx(w.snapshot().ledgerError,0,0.01);results.push(row);w.destroy();
  }
  t.diagnostic(JSON.stringify(results));
  for(const at of [15,30]) {
    assert(results[1][at].mass>results[0][at].mass*1.5&&results[2][at].mass>results[1][at].mass*1.35,'intensity must meaningfully change actual fill');
    assert(results[0][at].coverage<results[1][at].coverage&&results[1][at].coverage<results[2][at].coverage);
  }
  assert(results[1].firstMeaningful<12);assert(results[1][15].mass>=180);assert(results[1][30].coverage>=0.12);
});

test('shed chunks above a nested header CTA survive ancestor masks while its label and other protected content remain masked',()=>{
  const w=world(),header=new w.Element(0,1000,0),anchor=new w.Element(80,400,0),button=new w.Element(100,160,20);
  header.tagName='HEADER';header.box.height=180;anchor.tagName='A';anchor.parentElement=header;button.parentElement=anchor;
  button.tagName='BUTTON';button.dataset.snowSurface='control';button.box.height=48;
  const field=new w.Element(230,160,20);field.tagName='INPUT';
  w.setNodes([button]);w.setMasks([header,anchor,button,field]);const s=w.surface();denseRoof(w,s,button);
  w.time(2000);w.emit('pointerover',mouse(button,100,130));w.paths.length=0;s.drawPowder(w.context,0,2000);
  const chunks=w.paths.filter(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='arc'));
  assert(chunks.length>0);
  for(const chunk of chunks) {
    const holes=chunk.clips.filter(c=>c.rule==='evenodd').flatMap(c=>c.path.filter(v=>v[0]==='rect'&&v[3]!==1000));
    assert(!holes.some(v=>v[2]===80&&v[3]===400),'wrapping anchor cannot erase exterior chunks');
    assert(holes.some(v=>v[2]===100&&v[3]===160),'own button label remains protected');
    assert(holes.some(v=>v[2]===230&&v[3]===160),'other protected content stays masked');
    assert(!chunk.clips.some(c=>c.rule==='evenodd'&&c.path.some(v=>v[0]==='rect'&&v[2]===0&&v[4]===180)));
  }
  approx(s.getStats().ledgerError,0,0.01);s.destroy();
});

test('ClearVisible empties the actual pile, holds an empty edge briefly and resumes natural contacts without restoring old mass',()=>{
  const w=world(),el=new w.Element(180,600,20);w.setNodes([el]);const s=w.surface();denseRoof(w,s,el);
  s.clearVisible(1100);w.time(1550);s.refresh(1550,0.03);approx(s.getLedger().stored+s.getLedger().pending,0);
  assert(!s.land(200,160,190,2,1700));s.refresh(1700,0.03);assert(!s.land(200,160,190,2,1700));
  w.time(2300);s.refresh(2300,0.03);assert(s.land(200,160,190,2,2300));approx(s.getLedger().stored,10,0.001);
  approx(s.getStats().ledgerError,0,0.01);s.destroy();
});

test('moving an element across a stationary pointer never rearms; real pointermove exit is required',()=>{
  const w=world(),el=new w.Element(180,600,20);w.setNodes([el]);const s=w.surface();denseRoof(w,s,el);
  const e=mouse(el,200,240);w.time(2000);w.emit('pointerover',e);const once=s.getLedger().stored;
  for(const [at,top] of [[2800,300],[3000,180],[3800,320],[4000,180]]) {
    w.time(at);el.box.top=top;w.emit('transitionrun',{type:'transitionrun',target:el,propertyName:'transform'});s.refresh(at,0);
    w.emit(top===180?'pointerover':'pointerout',{...e,relatedTarget:top===180?null:w.document.body});
    // Some platforms emit pointermove for layout changes too: identical mouse
    // coordinates must still not count as physical displacement.
    w.emit('pointermove',e);approx(s.getLedger().stored,once,0.001);
  }
  s.destroy();
});

test('saturated chunk release preserves fixed roof sections and mass limits, retaining unrepresentable snow',()=>{
  const w=world({width:1600,height:1000}),els=Array.from({length:9},(_,i)=>new w.Element(100+i*90,600,20));w.setNodes(els);const s=w.surface();
  for(const el of els)denseRoof(w,s,el);
  for(let i=0;i<7;i++){w.time(2000+i*10);w.emit('pointerover',mouse(els[i],320,els[i].box.top+40));}
  assert.equal(s.getStats().dustCount,56);
  for(const expected of [60,62]) {
    w.emit('pointerdown',mouse(els[7],30,els[7].box.top+40));assert.equal(s.getStats().dustCount,expected);
  }
  const target=els[8],before=s.getSurfaceDiagnostics().find(d=>d.rect.top===target.box.top).stored;
  w.time(2130);w.emit('pointerover',mouse(target,320,target.box.top+40));
  const after=s.getSurfaceDiagnostics().find(d=>d.rect.top===target.box.top);
  assert.equal(after.lastInteraction.particles,1);assert(after.lastInteraction.removedMass<=128.001);assert(after.stored>before-128.001);
  assert.equal(s.getStats().dustCount,63);
  const retained=s.getLedger().stored;w.emit('pointerdown',mouse(target,320,target.box.top+40));approx(s.getLedger().stored,retained);
  approx(s.getStats().ledgerError,0,0.01);s.destroy();
});

test('post-clear hold starts at merged clear completion and pauses through contact, hidden and blocking contexts',()=>{
  for(const pause of ['contact','hidden','modal']) {
    const w=world(),page=new w.Element(180,600,20),dialog=new w.Element(30,560,400);w.setNodes([page]);const s=w.surface();denseRoof(w,s,page);
    w.time(1100);s.clearVisible(1100);w.time(1300);s.refresh(1300,0.03);w.time(1400);s.clearVisible(1400);
    w.time(1600);s.refresh(1600,0.03);approx(s.getLedger().stored,0);
    let open=true;const query=w.document.querySelector;
    if(pause==='contact')w.document.querySelector=q=>q==='[role="dialog"][data-winter-dialog="contact"]'?open?dialog:null:q==='[role="dialog"]:not([data-winter-dialog="contact"]), #mobile-navigation'?null:q==='[role="dialog"], #mobile-navigation'?open?dialog:null:query(q);
    w.time(1700);if(pause==='hidden')w.document.hidden=true;if(pause==='modal')w.setModal(true);w.mutate();s.refresh(1700,0);
    w.time(5000);s.refresh(5000,0);open=false;w.document.hidden=false;w.setModal(false);w.time(5100);w.mutate();s.refresh(5100,0);
    assert(!s.land(200,160,190,2,5100),'paused context must not consume the empty-edge hold');
    w.time(5900);s.refresh(5900,0);assert(s.land(200,160,190,2,5900));approx(s.getStats().ledgerError,0,0.01);s.destroy();
  }
});

test('isolated legacy control clears retained offscreen piles in both flags; visible-only bus API retains its semantics',()=>{
  for(const version of ['SnowfallV1','SnowfallV2']) {
    const w=world(),els=[new w.Element(180,300,20),new w.Element(340,300,500)];w.setNodes(els);w.render('/',version,40);w.run(2);
    const s=w.controller();for(const el of els)for(let i=0;i<8;i++)assert(s.land(el.box.left+60,el.box.top-15,el.box.top+15,2,2000));
    w.paths.length=0;s.drawPowder(w.context,0,2000);assert(w.paths.some(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='curve')));
    const tops=els.map(el=>el.box.top);els.forEach(el=>{el.box.top-=4000;});w.window.scrollY=4000;w.time(3000);w.emit('scroll');w.tick(3000);
    const before=s.getLedger?.().stored;
    assert(w.bus.clearVisibleSnow());w.tick(3500);
    if(version==='SnowfallV2'){assert(before>0);approx(s.getLedger().stored,before,0.01);assert.equal(s.getStats().eligibleSurfaces,0);}
    const tree=w.load('components/winter-preferences.tsx').WinterPreferences({globalEnabled:true});
    const button=tree.props.children.find(n=>n?.type==='button'&&n.props.children==='Очистить снег');assert(button);
    w.time(3500);button.props.onClick();
    if(version==='SnowfallV2'){
      approx(s.getLedger().stored+s.getLedger().pending+s.getLedger().airborne,0,0.01);
      assert(s.getLedger().clearedByReason.clear>=before);approx(s.getStats().ledgerError,0,0.01);
    }
    els.forEach((el,i)=>{el.box.top=tops[i];});w.window.scrollY=0;w.time(3600);w.emit('scroll');s.refresh(3600,0);w.paths.length=0;s.drawPowder(w.context,0,3600);
    assert(!w.paths.some(p=>p.kind==='fill'&&p.path.some(v=>v[0]==='curve')),'returning to the previous roofs cannot restore their old caps');
    w.time(4000);s.refresh(4000,0);assert(!s.land(80,160,200,2,4000));
    w.time(4350);s.refresh(4350,0);assert(s.land(80,160,200,2,4350));w.destroy();
  }
});

test('full-scene clear respects security pause and public-contact scene isolation',()=>{
  const w=world(),page=new w.Element(180,300,20),dialog=new w.Element(30,560,400),submit=new w.Element(440,500,430);submit.parentElement=dialog;
  w.setNodes([page,submit]);const s=w.surface();denseRoof(w,s,page);denseRoof(w,s,submit);
  const before=s.getLedger().stored;w.setModal(true);assert.equal(s.clearScene(2000),false);approx(s.getLedger().stored,before);
  w.setModal(false);let open=true;const query=w.document.querySelector;
  w.document.querySelector=q=>q==='[role="dialog"][data-winter-dialog="contact"]'?open?dialog:null:q==='[role="dialog"]:not([data-winter-dialog="contact"]), #mobile-navigation'?null:q==='[role="dialog"], #mobile-navigation'?open?dialog:null:query(q);
  w.time(2100);w.mutate();s.refresh(2100,0);assert(s.clearScene(2100,true));assert(s.getLedger().stored>0);
  open=false;w.time(2200);w.mutate();s.refresh(2200,0);const retained=s.getSurfaceDiagnostics().find(d=>d.rect.left===20);assert(retained.stored>0);
  const once=s.getLedger().cleared;assert(s.clearScene(2200,true));approx(s.getLedger().stored+s.getLedger().pending+s.getLedger().airborne,0,0.01);
  assert(s.getLedger().cleared>once);const twice=s.getLedger().cleared;s.clearScene(2200,true);approx(s.getLedger().cleared,twice,0.01);
  approx(s.getStats().ledgerError,0,0.01);s.destroy();
});

test('contact footer clear cannot cancel or merge into a suspended background clear animation',()=>{
  const w=world(),page=new w.Element(180,600,20),dialog=new w.Element(30,560,400),submit=new w.Element(440,500,430);submit.parentElement=dialog;
  dialog.box.height=550;
  w.setNodes([page]);const s=w.surface();denseRoof(w,s,page);s.clearVisible(1100);w.time(1200);s.refresh(1200,0.03);
  let open=true;const query=w.document.querySelector;
  w.document.querySelector=q=>q==='[role="dialog"][data-winter-dialog="contact"]'?open?dialog:null:q==='[role="dialog"]:not([data-winter-dialog="contact"]), #mobile-navigation'?null:q==='[role="dialog"], #mobile-navigation'?open?dialog:null:query(q);
  w.setNodes([page,submit]);w.time(1300);w.mutate();s.refresh(1300,0);w.time(2100);s.refresh(2100,0);
  const background=s.getLedger().stored;assert(s.land(500,420,460,2,2100));assert(s.getLedger().stored>background);
  assert(s.clearScene(2100));approx(s.getLedger().stored,background,0.01);
  open=false;w.time(2200);w.mutate();s.refresh(2200,0);w.time(2600);s.refresh(2600,0);approx(s.getLedger().stored,0,0.01);
  assert(!s.land(200,160,190,2,2700));approx(s.getStats().ledgerError,0,0.01);s.destroy();
});

test('compositor-only root scroll carries the painted cap without RAF, events or geometry refresh',()=>{
  for(const delta of [20,-20,6,-6]) {
    const w=world({width:1009,height:543}),el=new w.Element(180,500,20);
    el.parentElement=w.document.body;w.setNodes([el]);const s=w.surface();
    w.time(1000);s.refresh(1000,0);assert(s.land(50,177,182,1,1000));
    w.paths.length=0;s.drawPowder(w.context,0,1000);
    const layers=w.document.body.children?.filter(el=>el.hasAttribute('data-snow-cap'))||[];
    assert.equal(layers.length,1,'cap must have a document-attached raster, not a fixed-canvas curve');
    const layer=layers[0],matrix=w.paths.filter(p=>p.kind==='transform').at(-1)?.args;
    assert(matrix);const roofPixel=matrix[3]*180+matrix[5];
    const roofInLayer=roofPixel/layer.height*parseFloat(layer.style.height);
    const oldReads=[...w.rectReads.values()].reduce((a,b)=>a+b,0);
    // The compositor moves document pixels before it delivers a scroll event.
    // No controller refresh, draw, clock tick or getBoundingClientRect here.
    w.window.scrollY+=delta;el.box.top-=delta;
    const displayedCapBase=parseFloat(layer.style.top)-w.window.scrollY+roofInLayer;
    approx(displayedCapBase,el.box.top);
    assert.equal([...w.rectReads.values()].reduce((a,b)=>a+b,0),oldReads);
    assert.equal(s.getSurfaceDiagnostics()[0].maxEdgeGap,Math.abs(delta),'sampled geometry is deliberately stale');
    s.destroy();assert.equal(w.document.body.children.length,0);
  }
});

test('compositor cap hosts preserve owner clips and follow sticky, nested scroll and owner transforms',()=>{
  for(const mode of ['owner','clipped-cta','sticky','inner-scroll']) {
    const w=world(),host=new w.Element(50,800,0),el=new w.Element(180,500,20);
    host.box.height=700;
    host.computed.position=mode==='sticky'?'sticky':'relative';host.parentElement=w.document.body;
    host.scrollTop=0;host.scrollLeft=0;el.parentElement=host;
    el.computed.position=mode==='owner'?'relative':'static';
    if(mode==='clipped-cta') {el.computed.overflow='hidden';host.computed.transform='matrix(1, 0, 0, 1, 0, 0)';}
    if(mode==='inner-scroll')host.computed.overflow='auto';
    w.setNodes([el]);const s=w.surface();w.time(1000);s.refresh(1000,0);assert(s.land(50,177,182,1,1000));
    w.paths.length=0;s.drawPowder(w.context,0,1000);
    const attachment=mode==='owner'?el:host;
    const layer=attachment.children?.find(node=>node.hasAttribute('data-snow-cap'));
    assert(layer,mode);
    assert.match(layer.style.cssText,/pointer-events:none/);
    if(mode==='clipped-cta')assert.equal(el.computed.overflow,'hidden');
    const matrix=w.paths.filter(p=>p.kind==='transform').at(-1).args;
    const roofInLayer=(matrix[3]*180+matrix[5])/layer.height*parseFloat(layer.style.height);
    if(mode==='owner')el.box.top-=4; // compositor-owned hover translation
    if(mode==='sticky')host.box.top-=8;
    if(mode==='inner-scroll')host.scrollTop=20;
    const displayedBase=attachment.box.top+parseFloat(layer.style.top)-(attachment.scrollTop||0)+roofInLayer;
    const expected=mode==='owner'?176:mode==='sticky'?172:mode==='inner-scroll'?160:180;
    approx(displayedBase,expected);
    s.destroy();assert.equal(attachment.children.length,0);
  }
});

test('cap rasters are bounded across 64 owners and removed on empty clear, modal pause and destroy',()=>{
  const w=world({width:1600,height:1000}),els=Array.from({length:64},(_,i)=>new w.Element(100+i*10,1000,20));
  for(const el of els)el.parentElement=w.document.body;
  w.setNodes(els);const s=w.surface();w.time(1000);s.refresh(1000,0);
  for(const el of els) {const l=s.getLedger();l.in+=5;l.airborne+=5;s.landV2(50,el.box.top-5,50,el.box.top+2,1,'blocks',5,0,1000);}
  s.drawPowder(w.context,0,1000);
  const layers=()=>w.document.body.children?.filter(el=>el.hasAttribute('data-snow-cap'))||[];
  assert(layers().length>0);assert(layers().length<=64);
  assert(layers().reduce((sum,c)=>sum+c.width*c.height,0)<=4_000_000);
  s.clearScene(1100);s.refresh(1600,0);s.drawPowder(w.context,0,1600);assert.equal(layers().length,0);
  w.time(2400);s.refresh(2400,0);assert(s.land(50,97,102,1,2400));s.drawPowder(w.context,0,2400);assert(layers().length>0);
  w.setModal(true);s.refresh(2500,0);assert.equal(layers().length,0);
  s.destroy();assert.equal(layers().length,0);
});

test('clipped CTA mirrors native transform timeline without snow RAF, including press origin, scale and borders',()=>{
  for(const [a,d,tx,ty] of [[1,1,0,-1.5],[.962,.962,0,1]]) {
    const w=world(),host=new w.Element(50,800,0),el=new w.Element(180,500,20);
    host.computed.position='relative';host.box.height=700;host.clientTop=2;host.clientLeft=3;
    host.parentElement=w.document.body;el.parentElement=host;el.computed.position='relative';el.computed.overflow='hidden';
    el.computed.transformOrigin='125px 30px';el.computed.transform='matrix(1, 0, 0, 1, 0, 0)';
    const frames=[{transform:'matrix(1, 0, 0, 1, 0, 0)',offset:0,easing:'linear',composite:'replace'},
      {transform:`matrix(${a}, 0, 0, ${d}, ${tx}, ${ty})`,offset:1,easing:'linear',composite:'replace'}];
    const source=el.animate(frames,{duration:300,easing:'linear',fill:'both'});source.startTime=1000;
    w.setNodes([el]);const s=w.surface();w.time(1000);s.refresh(1000,0);assert(s.land(50,177,182,1,1000));
    w.paths.length=0;s.drawPowder(w.context,0,1000);
    const layer=host.children.find(c=>c.hasAttribute('data-snow-cap')),mirror=layer.getAnimations()[0];
    assert(mirror);assert.equal(mirror.startTime,source.startTime);assert.equal(mirror.playbackRate,source.playbackRate);
    assert.deepEqual(mirror.effect.getKeyframes().map(f=>f.transform),frames.map(f=>f.transform));
    const origin=layer.style.transformOrigin.split(' ').map(parseFloat),matrix=w.paths.filter(p=>p.kind==='transform').at(-1).args;
    const localRoof=(matrix[3]*180+matrix[5])/layer.height*parseFloat(layer.style.height);
    // At timeline end the compositor evaluates the copied effect independently
    // of the snow paint loop. Apply the actual cloned endpoint to the raster.
    w.time(1300);
    const displayed=host.box.top+host.clientTop+parseFloat(layer.style.top)+d*localRoof+origin[1]*(1-d)+ty;
    approx(displayed,180+30*(1-d)+ty);
    assert.equal(el.computed.overflow,'hidden');
    s.destroy();assert.equal(mirror.playState,'idle');
  }
});

test('hidden visibility removes cap rasters and native animation mirrors without another refresh',()=>{
  const w=world(),el=new w.Element();el.parentElement=w.document.body;w.setNodes([el]);const s=w.surface();seed(w,s);
  s.drawPowder(w.context,0,1000);assert.equal(w.document.body.children.length,1);
  const mass=s.getLedger().stored;w.document.hidden=true;w.emit('visibilitychange');
  assert.equal(w.document.body.children.length,0);approx(s.getLedger().stored,mass);
  w.document.hidden=false;w.time(2000);w.emit('visibilitychange');s.refresh(2000,0);s.drawPowder(w.context,0,2000);
  assert.equal(w.document.body.children.length,1);approx(s.getLedger().stored,mass);s.destroy();
});

test('static scroll-root leases preserve fractional borders, scale and RTL scroll without a snow frame',()=>{
  for(const delta of [-20,20]) {
    const w=world(),outer=new w.Element(20,1200,0),scroll=new w.Element(80,1000,0),el=new w.Element(180,500,20);
    outer.computed.position='relative';outer.parentElement=w.document.body;
    scroll.parentElement=outer;scroll.computed.position='static';scroll.computed.overflow='auto';scroll.box.height=875;
    scroll.offsetWidth=800;scroll.offsetHeight=700;scroll.clientLeft=2;scroll.clientTop=3;scroll.scrollLeft=-10.5;scroll.scrollTop=7.25;
    el.parentElement=scroll;scroll.children=[el];w.setNodes([el]);const s=w.surface();w.time(1000);s.refresh(1000,0);assert(s.land(50,177,182,1,1000));
    w.paths.length=0;s.drawPowder(w.context,0,1000);
    const layer=scroll.children.find(c=>c.hasAttribute('data-snow-cap'));assert(layer);
    assert.equal(scroll.style.position,'relative');assert.equal(layer.offsetParent,scroll);
    const matrix=w.paths.filter(p=>p.kind==='transform').at(-1).args;
    const y=(matrix[3]*180+matrix[5])/layer.height*parseFloat(layer.style.height);
    const x=(matrix[0]*50+matrix[4])/layer.width*parseFloat(layer.style.width);
    scroll.scrollTop+=delta;scroll.scrollLeft-=delta/2;
    approx(scroll.box.top+(scroll.clientTop-scroll.scrollTop+parseFloat(layer.style.top)+y)*1.25,180-delta*1.25);
    approx(scroll.box.left+(scroll.clientLeft-scroll.scrollLeft+parseFloat(layer.style.left)+x)*1.25,50+delta/2*1.25);
    s.destroy();assert.equal(scroll.style.getPropertyValue('position'),'');assert.equal(scroll.style.getPropertyPriority('position'),'');
  }
});

test('host leases refcount and restore exact static!important while preserving inner absolute anchors and author edits',()=>{
  for(const external of [false,true]) {
    const w=world(),scroll=new w.Element(80,900,0),inner=new w.Element(),absolute=new w.Element(),a=new w.Element(180,200,20),b=new w.Element(180,200,400);
    scroll.parentElement=w.document.body;scroll.box.height=700;scroll.computed.position='static';scroll.computed.overflow='auto';scroll.style.setProperty('position','static','important');
    inner.computed.position='relative';inner.parentElement=scroll;absolute.computed.position='absolute';absolute.parentElement=inner;inner.children=[absolute];
    a.parentElement=b.parentElement=scroll;scroll.children=[a,b,inner];const originalParent=absolute.offsetParent;
    w.setNodes([a,b]);const s=w.surface();w.time(1000);s.refresh(1000,0);assert(s.land(50,177,182,1,1000));assert(s.land(450,177,182,1,1000));
    s.drawPowder(w.context,0,1000);assert.equal(scroll.style.position,'relative');assert.equal(absolute.offsetParent,originalParent);
    for(let i=0;i<4;i++)s.drawPowder(w.context,0,1000); // repeated paint must not acquire more leases
    w.setNodes([b]);s.invalidateGeometry('filter');w.time(1100);s.refresh(1100,0);s.drawPowder(w.context,0,1100);
    assert.equal(scroll.style.position,'relative','second cap still owns its lease');
    if(external)scroll.style.setProperty('position','sticky','important');
    s.destroy();assert.equal(scroll.style.position,external?'sticky':'static');assert.equal(scroll.style.getPropertyPriority('position'),'important');
    assert.equal(absolute.offsetParent,originalParent);
  }
});

test('an absolute child anchored outside the scroll root is preserved by leasing a safe owner branch',()=>{
  const w=world(),outer=new w.Element(0,1000,0),scroll=new w.Element(80,900,0),absolute=new w.Element(),el=new w.Element(180,500,20);
  outer.computed.position='relative';outer.parentElement=w.document.body;scroll.parentElement=outer;scroll.computed.position='static';scroll.computed.overflow='auto';scroll.box.height=700;
  absolute.computed.position='absolute';absolute.parentElement=scroll;el.parentElement=scroll;scroll.children=[absolute,el];
  const oldParent=absolute.offsetParent;w.setNodes([el]);const s=w.surface();w.time(1000);s.refresh(1000,0);assert(s.land(50,177,182,1,1000));s.drawPowder(w.context,0,1000);
  assert.equal(scroll.style.getPropertyValue('position'),'');assert.equal(absolute.offsetParent,oldParent);
  const layer=el.children.find(c=>c.hasAttribute('data-snow-cap'));assert(layer);assert.equal(el.style.position,'relative');
  el.box.top-=20;scroll.scrollTop=20;assert.equal(layer.offsetParent,el); // the whole host shares inner scroll
  s.destroy();assert.equal(el.style.getPropertyValue('position'),'');assert.equal(absolute.offsetParent,oldParent);
});

test('cap attachment repairs real childList removal and reparenting without duplicate leases or lost mass',()=>{
  const w=world(),el=new w.Element(),other=new w.Element();el.computed.position='relative';el.parentElement=w.document.body;w.setNodes([el]);const s=w.surface();seed(w,s);
  s.drawPowder(w.context,0,1000);const canvas=el.children[0],mass=s.getLedger().stored;
  for(const reparent of [false,true]) {
    canvas.remove();if(reparent)other.appendChild(canvas);
    for(const observer of w.observers)observer.fn([{type:'childList',target:el,addedNodes:[],removedNodes:[canvas]}]);
    s.drawPowder(w.context,0,1016);assert.equal(canvas.parentElement,el);assert.equal(el.children.length,1);assert.equal(other.children?.length||0,0);approx(s.getLedger().stored,mass);
  }
  s.destroy();assert.equal(el.children.length,0);
});
