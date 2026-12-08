import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { advanceSnowflake, snowDelta, snowLanding, accumulateSnow, shedSnow, advancePowder } from '../lib/snow-physics.ts';

const flake=()=>({x:20,y:10,speed:30,drift:0,sway:0,phase:0,rotation:0,spin:0.2});
test('motion uses elapsed seconds; a long stall cannot create a catch-up burst',()=>{
  const moving=flake();advanceSnowflake(moving,0.02,1000);assert.equal(moving.y,10.6);
  advanceSnowflake(moving,20,21000);assert.equal(moving.y,12.1);
  for(const value of [-1,NaN,Infinity])assert.equal(snowDelta(value),0);
});
test('landing chooses the first crossed roof and respects edges and upward motion',()=>{
  const high={left:0,top:15,width:40},low={left:0,top:18,width:40};
  assert.equal(snowLanding(20,10,20,1,[low,high]),high);
  assert.equal(snowLanding(80,10,20,1,[high]),undefined);
  assert.equal(snowLanding(20,20,10,1,[high]),undefined);
  assert.equal(snowLanding(20,16,20,1,[high]),undefined);
});
test('accumulation saturates; hover and press shed finite amounts without a negative cap',()=>{
  let fill=0.42;for(let i=0;i<10000;i++)fill=accumulateSnow(fill,0.033,true);
  assert.ok(fill<=0.72&&fill>0.71);
  assert.ok(shedSnow(fill,true)<shedSnow(fill,false));
  assert.equal(shedSnow(0,true),0.08);
});
test('re-anchoring a roof during scroll cannot change snow velocity',()=>{
  const one=flake(),two=flake();
  snowLanding(one.x,one.y,one.y,1,[{left:0,top:400,width:100}]);
  snowLanding(two.x,two.y,two.y,1,[{left:0,top:50,width:100}]);
  advanceSnowflake(one,0.03,1000);advanceSnowflake(two,0.03,1000);
  assert.deepEqual(one,two);
});
test('shed powder follows bounded gravity and expires',()=>{
  const p={x:0,y:0,vx:20,vy:-5,life:0.1,duration:0.1,radius:1};
  for(let i=0;i<4;i++)advancePowder(p,0.05);
  assert.equal(p.life,0);assert.ok(p.vy>0);assert.ok(p.x>0&&p.x<4);
});

const native=createRequire(import.meta.url),ts=native('typescript');
function load(relative,imports={}){
  const source=readFileSync(new URL(relative,import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const loaded={exports:{}};
  new Function('require','module','exports',compiled)(name=>imports[name]??native(name),loaded,loaded.exports);
  return loaded.exports;
}
test('winter button preserves native content and Radix asChild single-anchor contract',()=>{
  const details=load('../components/winter-details.tsx');
  const {Button}=load('../components/ui/button.tsx',{'@/components/winter-details':details,'@/lib/utils':{cn:(...values)=>values.filter(Boolean).join(' ')}});
  const primary=renderToStaticMarkup(createElement(Button,null,'Отправить заявку'));
  assert.ok(primary.includes('data-snow-surface="button"'));assert.ok(primary.includes('aria-hidden="true"'));
  assert.ok(primary.includes('Отправить заявку'));
  const anchor=renderToStaticMarkup(createElement(Button,{asChild:true},createElement('a',{href:'/services'},'Каталог')));
  assert.ok(anchor.startsWith('<a '));assert.ok(anchor.includes('href="/services"'));assert.ok(!anchor.includes('snow-cap'));
});

test('controller follows completed transforms, catches missed events and cleans up', (t) => {
  const box={left:20,top:114,width:200,height:100,right:220};let reads=0,disconnected=false;
  const styles=new Map();
  const roof={closest:()=>null,matches:()=>false,getBoundingClientRect:()=>{reads++;return {...box};},
    style:{setProperty:(k,v)=>styles.set(k,v),removeProperty:k=>styles.delete(k)}};
  const doc=Object.assign(new EventTarget(),{documentElement:{dataset:{}},body:{},hidden:false,querySelectorAll:()=>[roof]});
  for(const [key,value] of Object.entries({document:doc,window:Object.assign(new EventTarget(),{innerHeight:800,innerWidth:1000}),
    MutationObserver:class{observe(){}disconnect(){disconnected=true;}}})){
    const saved=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>saved?Object.defineProperty(globalThis,key,saved):Reflect.deleteProperty(globalThis,key));
  }
  const {createSnowSurfaces}=load('../components/snow-surfaces.ts',{'@/lib/snow-physics':{accumulateSnow,advancePowder,shedSnow,snowLanding}});
  const controller=createSnowSurfaces(true,false);
  try{
    controller.refresh(1000,0);let at=1000;
    for(const event of ['animationend','transitionend']){
      const oldTop=box.top,before=reads;box.top-=14;doc.dispatchEvent(new Event(event));
      controller.refresh(at+179,0);assert.equal(reads,before);
      at+=180;controller.refresh(at,0);assert.equal(reads,before+1);
      assert.equal(controller.land(100,box.top-2,box.top+1,1,at),true);
      assert.equal(controller.land(100,oldTop-2,oldTop+1,1,at),false);
    }
    const before=reads;box.top-=14;
    controller.refresh(at+999,0);assert.equal(reads,before);
    controller.refresh(at+1000,0);assert.equal(reads,before+1);
    assert.equal(controller.land(100,box.top-2,box.top+1,1,at+1000),true);
  }finally{controller.destroy();}
  assert.ok(disconnected);assert.equal(styles.size,0);assert.deepEqual(doc.documentElement.dataset,{});
});
