/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname,'..');
const modules = new Map();
function loadTs(file) {
 if(modules.has(file)) return modules.get(file).exports;
 const m={exports:{}}; modules.set(file,m);
 const source=fs.readFileSync(file,'utf8');
 const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)(name=>name.startsWith('.')?loadTs(path.resolve(path.dirname(file),name+'.ts')):require(name),m,m.exports);
 return m.exports;
}
const load = async () => ({...loadTs(path.join(root,'components/winter-details.tsx')),mountHatMotion:loadTs(path.join(root,'components/winter-hat/hat-motion.ts')).createHatMotion});

test('recovered owner artwork: decorative SVG, unique local references, no demo logo or executable markup', async () => {
  const {WinterHat} = await load();
  const html = renderToStaticMarkup(React.createElement(React.Fragment,null,React.createElement(WinterHat),React.createElement(WinterHat)));
  assert(!/<(?:script|image|foreignObject|iframe)\b/i.test(html));
  assert(html.includes('viewBox="-16 -64 224 136"'));
  assert(html.includes('aria-hidden="true"'));
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const [,id] of html.matchAll(/url\(#([^)]*)\)/g)) assert(ids.includes(id),id);
  assert.equal((html.match(/data-hat-flake=/g)||[]).length,24);
});
function fixture(reduced=false) {
  const listeners=new Map(),frames=new Map(),timers=new Map(),values=new Map();let seq=0,now=100;
  const target={addEventListener(k,f){listeners.set(this.label+':'+k,f);},removeEventListener(k){listeners.delete(this.label+':'+k);}};
  const media={...target,label:'media',matches:reduced};
  const node=()=>({setAttribute(){}});
  const win={...target,label:'window',performance:{now:()=>now},scrollY:0,matchMedia:()=>media,requestAnimationFrame(f){frames.set(++seq,f);return seq;},cancelAnimationFrame(i){frames.delete(i);},setTimeout(f){timers.set(++seq,f);return seq;},clearTimeout(i){timers.delete(i);},MutationObserver:class{observe(){}disconnect(){}},IntersectionObserver:class{observe(){}disconnect(){}}};
  const doc={...target,label:'document',defaultView:win,visibilityState:'visible',documentElement:{dataset:{}}};
  const el={...target,label:'element',ownerDocument:doc,dataset:{},style:{setProperty(k,v){values.set(k,v);},removeProperty(k){values.delete(k);},getPropertyValue:k=>values.get(k)||''},querySelectorAll:s=>Array.from({length:s.includes('flake')?12:2},node),getBoundingClientRect:()=>({left:0,top:0,width:56,height:68}),matches:()=>true};
  return {el,doc,media,values,listeners,frames,timers,step(){now+=16;const f=[...frames.values()];frames.clear();for(const fn of f)fn(now);}};
}
test('hover and release drive bounded finite spring transforms; cleanup removes every listener/timer/frame',async()=>{
 const {mountHatMotion}=await load(),f=fixture(),m=mountHatMotion(f.el);
 f.listeners.get('element:pointerenter')({pointerType:'mouse',movementX:3});
 for(let i=0;i<80;i++)f.step();
 assert(f.values.has('--hat-rot'));for(const v of f.values.values())assert(Number.isFinite(+v));
 assert(Math.abs(+f.values.get('--hat-rot'))<=14);
 f.listeners.get('element:pointerdown')({pointerType:'mouse'});f.step();
 f.listeners.get('element:pointerup')({pointerType:'mouse'});f.step();
 f.listeners.get('element:pointerleave')({pointerType:'mouse',movementX:2});
 m.destroy();assert.equal(f.listeners.size,0);assert.equal(f.timers.size,0);assert.equal(f.frames.size,0);assert.equal(f.values.size,0);assert.equal(f.el.dataset.hatMotion,undefined);
});
test('reduced motion creates no animation frames on hover or wind',async()=>{
 const {mountHatMotion}=await load(),f=fixture(true),m=mountHatMotion(f.el);
 f.listeners.get('element:pointerenter')({pointerType:'mouse',movementX:2});m.gust(100);assert.equal(f.frames.size,0);assert.equal(f.values.size,0);assert.equal(f.timers.size,0);m.destroy();
});
test('hidden document cancels animation and idle timer',async()=>{
 const {mountHatMotion}=await load(),f=fixture(),m=mountHatMotion(f.el);m.gust(60);assert(f.frames.size);f.doc.visibilityState='hidden';f.listeners.get('document:visibilitychange')();assert.equal(f.frames.size,0);assert.equal(f.timers.size,0);m.destroy();
});
test('real home link preserved; no demo click prevention or bundled React',()=>{
 const root=path.resolve(__dirname,'..'),brand=fs.readFileSync(path.join(root,'components/winter-brand.tsx'),'utf8'),code=fs.readFileSync(path.join(root,'components/winter-details.tsx'),'utf8');assert(brand.includes('href="/"'));assert(!brand.includes('preventDefault'));assert(!code.includes('createRoot'));assert(!code.includes('react.production.min'));assert(code.includes('from "react"'));
});

test('cancelled touch releases the hover pose instead of sticking after a scroll gesture',async()=>{
 const {mountHatMotion}=await load(),f=fixture(),m=mountHatMotion(f.el,{idle:false});
 f.listeners.get('element:pointerdown')({pointerType:'touch'});for(let i=0;i<60;i++)f.step();
 assert(+f.values.get('--brand-s')>1);
 f.listeners.get('element:pointercancel')({pointerType:'touch'});for(let i=0;i<600;i++)f.step();
 assert(Math.abs(+f.values.get('--brand-s')-1)<.001);assert.equal(f.frames.size,0);m.destroy();
});
