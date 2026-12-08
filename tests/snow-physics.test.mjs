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
  const win=Object.assign(new Target(),{innerHeight:800,innerWidth:1000,scrollY:0});
  const saved=[];
  for(const [key,value] of Object.entries({document:doc,window:win,performance:{now:()=>now},getComputedStyle:()=>({display:'block',visibility:'visible',opacity:String(opacity)}),MutationObserver:class{observe(){}disconnect(){disconnected=true;}}})){
    saved.push([key,Object.getOwnPropertyDescriptor(globalThis,key)]);Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  }
  const {createSnowSurfaces}=load('../components/snow-surfaces.ts',{'@/lib/snow-physics':physics});
  const controller=createSnowSurfaces(true,reduced);
  const contours=[];let current=[],isCap=false;
  const ctx={beginPath(){current=[];isCap=false;},moveTo(){isCap=true;},quadraticCurveTo(x,y){current.push({x,y});},lineTo(){},closePath(){},arc(){isCap=false;if(this.fillStyle==='#edf3f8')powderArcs++;},fill(){if(isCap)contours.push([...current]);}};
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
test('scroll moves deposits with their surface without creating wind or measuring every frame',t=>{
  const f=fixture(t);f.time(1000);f.controller.refresh(1000,0);const reads=f.reads();
  f.win.scrollY=80;f.doc.dispatchEvent(new Event('scroll'));f.time(1150);f.controller.refresh(1150,0.03);
  assert.equal(f.reads(),reads);assert.equal(f.controller.land(100,31,36,1,1150),true);
  assert.deepEqual(f.controller.wind(100,100,1150),{x:0,y:0});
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
