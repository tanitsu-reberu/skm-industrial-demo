/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'components/winter-details.tsx'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const loaded={exports:{}};new Function('require','module','exports',compiled)(require,loaded,loaded.exports);const Hat=loaded.exports.WinterHat;
const artwork=fs.readFileSync(path.join(root,'assets/winter/skm-hat-matte-v1-static.svg'),'utf8');
const css=fs.readFileSync(path.join(root,'app/globals.css'),'utf8');
const paths=s=>[...s.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(m=>m[1]);
test('matte derivative paths match the exported static asset, without scripts or replacement logo',()=>{
 const html=renderToStaticMarkup(React.createElement(Hat));assert.deepEqual(paths(html),paths(artwork));
 assert(!/<(?:script|image|style|foreignObject)\b/i.test(html));assert(!/on\w+=/.test(html));assert(html.includes('aria-hidden="true"'));
 assert(html.includes('viewBox="-16 -64 224 136"'));
});
test('palette is matte: winter tokens defined, no pink glare, no running shine, no blue edge',()=>{
 for(const t of ['cap-lit','cap-base','cap-shade','cap-stitch','fur-lit','fur-base','fur-shade','fur-edge','snow-core','snow-pile'])assert(css.includes('--winter-'+t+':'),t);
 const html=renderToStaticMarkup(React.createElement(Hat));
 assert(!/ff9d92|ffb3a8|ef5a55|aab6cc|3d4b66|gShine|winter-hat-shine/i.test(html));
 assert(!/winter-hat-shine|winter-owner-shine/.test(css.split("/* Preserved 863ee5d")[0]));
 assert(css.includes(".winter-hat-v1 .winter-hat-shine { animation: winter-baseline-shine"));
 assert(/--winter-cap-base:\s*#a50712/.test(css));
});
test('refined UI-icon motion contract: quiet breath 9s, soft glint 7s, spring hover + mouseleave settle + click pop',()=>{
 assert(/winter-hat-idle \{ animation: winter-matte-breath 9s[^}]*infinite/.test(css));
 assert(/winter-hat-pom \{ animation: winter-matte-pom-breath 9s[^}]*infinite/.test(css));
 assert(/winter-hat-glint \{ animation: winter-matte-glint 7s[^}]*infinite/.test(css));
 assert(/winter-matte-greet \.55s cubic-bezier\(\.34,1\.56,\.64,1\)/.test(css));
 assert(/winter-brand-settling \.winter-hat-pom-hover \{ animation: winter-matte-pom-settle \.55s/.test(css));
 assert(/winter-brand-popping \.winter-hat-press \{ animation: winter-matte-pop \.34s/.test(css));
 assert(/scale\(1\.02, \.92\)/.test(css));
 assert(/clamp\(-6\.5deg, var\(--hat-wind/.test(css));assert(/clamp\(-18deg, calc\(var\(--hat-pom-wind/.test(css));
 assert(/@media \(prefers-reduced-motion: no-preference\)/.test(css));
 assert(/will-change: transform/.test(css));
 assert(/\.winter-header \.winter-brand:hover[^{]*\{ transform: scale\(1\.07\)/.test(css));
 assert(/\.winter-header \.winter-brand:active \{ transform: scale\(\.95\)/.test(css));
 assert(/\.winter-header \.winter-brand img \{ transform: none !important/.test(css));
});
test('pompom joint: neck end stays inside the pompom silhouette over +-30deg rotation and +-4 unit translation',()=>{
 const html=renderToStaticMarkup(React.createElement(Hat));
 const neck=html.match(/class="winter-hat-neck" d="M176,23 C180,25 183,28 (\d+),(\d+)"/);assert(neck,'neck present');
 const end=[+neck[1],+neck[2]];
 const pomD=html.match(/<path d="([^"]+)" fill="url\(#[^)]*gPom[^)]*\)"/)[1];
 const poly=[...pomD.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m=>[+m[1],+m[2]]);
 const inside=(pt,pg)=>{let c=false;for(let i=0,j=pg.length-1;i<pg.length;j=i++){const[a,b]=pg[i],[x,y]=pg[j];if((b>pt[1])!==(y>pt[1])&&pt[0]<(x-a)*(pt[1]-b)/(y-b)+a)c=!c;}return c;};
 const pivot=[184,30];
 assert(html.includes('translate(184 30)')&&html.includes('translate(-184 -30)'));
 for(const [tx,ty] of [[0,0],[4,-4],[-4,4],[4,4],[-4,-4]])for(let deg=-30;deg<=30;deg+=0.5){const r=deg*Math.PI/180,cs=Math.cos(r),sn=Math.sin(r);
  const rot=poly.map(([x,y])=>[tx+pivot[0]+(x-pivot[0])*cs-(y-pivot[1])*sn,ty+pivot[1]+(x-pivot[0])*sn+(y-pivot[1])*cs]);
  assert(inside(end,rot),'gap at '+deg);
  const d=Math.min(...rot.map(([x,y])=>Math.hypot(x-end[0],y-end[1])));assert(d>=3,'overlap < 1px@56 at '+deg);}
});
test('two hat instances have unique IDs and every gradient/clip/filter reference resolves',()=>{
 const html=renderToStaticMarkup(React.createElement(React.Fragment,null,React.createElement(Hat),React.createElement(Hat)));
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 for(const [,id] of html.matchAll(/url\(#([^)]*)\)/g))assert(ids.includes(id),`unresolved ${id}`);
});
test('cuff and contact shadow stay outside the animated fabric pivots',()=>{
 const html=renderToStaticMarkup(React.createElement(Hat));const stack=[];let checked=0;
 for(const token of html.matchAll(/<g\b[^>]*>|<\/g>/g)){
  const tag=token[0];if(tag==='</g>'){stack.pop();continue;}
  if(/class="winter-hat-(?:band|contact-shadow)"/.test(tag)){
   assert(!stack.some(s=>/winter-hat-(?:flex|idle|hover|press)/.test(s)));checked++;
  }stack.push(tag);
 }assert.equal(checked,2);
});


test('archived owner assets match the documented SHA256 values on every checkout',()=>{
 const crypto=require('node:crypto'),readme=fs.readFileSync(path.join(root,'assets/winter/README.md'),'utf8');
 for(const name of ['animated','static']){
  const file='owner-hat-'+name+'.svg',digest=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'assets/winter',file))).digest('hex');
  assert(readme.includes(file+' SHA256: `'+digest+'`'));
 }
});



test('HAT-02 144 Hz shipped CSS/hierarchy keeps stroked neck contact <= 0.5 CSS px; disconnected mutation fails',()=>{
 const postcss=require('postcss');
 const I=[1,0,0,1,0,0],T=(x,y)=>[1,0,0,1,x,y];
 const mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
 const pt=(m,p)=>[m[0]*p[0]+m[2]*p[1]+m[4],m[1]*p[0]+m[3]*p[1]+m[5]];
 const html=renderToStaticMarkup(React.createElement(Hat));
 // Read actual rendered ancestors, transforms, path data and stroke width, not a second hand-built hierarchy.
 const brand={attrs:{class:'winter-brand'},parent:{attrs:{class:'winter-header'},parent:null}};
 function hierarchy(markup){const nodes=[],stack=[brand];
 for(const m of markup.matchAll(/<(\/)?([\w]+)\b([^>]*?)(\/?)>/g)){
  if(m[1]){stack.pop();continue;}
  const node={tag:m[2],attrs:Object.fromEntries([...m[3].matchAll(/([\w:-]+)="([^"]*)"/g)].map(v=>[v[1],v[2]])),parent:stack.at(-1)};
  nodes.push(node);if(!m[4])stack.push(node);
 }
 const neck=nodes.find(n=>n.attrs.class==='winter-hat-neck'),pom=nodes.find(n=>n.tag==='path'&&/^url\(#[^)]*-gPom\)$/.test(n.attrs.fill||''));assert(neck&&pom);return {neck,pom};}
 const {neck,pom}=hierarchy(html);
 function contour(d){let last;const out=[];for(const [,cmd,coords] of d.matchAll(/([MC])([^MCZ]+)/g)){const v=coords.match(/-?[\d.]+/g).map(Number);if(cmd==='M'){last=v;out.push(v);continue;}assert.equal(v.length,6);const [x,y]=last;for(let k=1;k<=32;k++){const t=k/32,q=1-t;out.push([q*q*q*x+3*q*q*t*v[0]+3*q*t*t*v[2]+t*t*t*v[4],q*q*q*y+3*q*q*t*v[1]+3*q*t*t*v[3]+t*t*t*v[5]]);}last=v.slice(4);}return out;}
 const silhouette=contour(pom.attrs.d),neckEnd=contour(neck.attrs.d).at(-1),radius=+neck.attrs['stroke-width']/2;
 function distance(p,poly){let inside=false,best=Infinity;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const a=poly[j],b=poly[i],dx=b[0]-a[0],dy=b[1]-a[1];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;const u=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/(dx*dx+dy*dy||1)));best=Math.min(best,Math.hypot(p[0]-a[0]-u*dx,p[1]-a[1]-u*dy));}return inside?0:best;}
 const easing=(name,x)=>{
  if(name==='linear')return x;
  const known={ease:[.25,.1,.25,1],'ease-in':[.42,0,1,1],'ease-out':[0,0,.58,1],'ease-in-out':[.42,0,.58,1]};
  const c=known[name]||(name.match(/^cubic-bezier\(([^)]+)\)$/)?.[1].split(',').map(Number));assert(c,'unsupported easing '+name);
  const curve=(t,a,b)=>3*(1-t)*(1-t)*t*a+3*(1-t)*t*t*b+t*t*t;let lo=0,hi=1;
  for(let i=0;i<32;i++){const m=(lo+hi)/2;if(curve(m,c[0],c[2])<x)lo=m;else hi=m;}return curve((lo+hi)/2,c[1],c[3]);
 };
 function transforms(value,wind){
  value=(value||'none').replace(/clamp\(-([\d.]+)deg, var\(--hat-wind, 0deg\), [\d.]+deg\)/g,(_,limit)=>`${Math.max(-limit,Math.min(+limit,wind[0]))}deg`)
   .replace(/clamp\(-([\d.]+)deg, calc\(var\(--hat-pom-wind, 0deg\) \* ([\d.]+)\), [\d.]+deg\)/g,(_,limit,k)=>`${Math.max(-limit,Math.min(+limit,wind[1]*k))}deg`);
  assert(!value.includes('clamp('),'unhandled transform '+value);
  return [...value.matchAll(/(\w+)\(([^)]*)\)/g)].map(([,name,v])=>({name,v:v.match(/-?[\d.]+/g).map(Number)}));
 }
 function matrix(list){return list.reduce((m,{name,v})=>{let n;const rad=(v[0]||0)*Math.PI/180;if(name==='translate')n=T(v[0],v[1]||0);else if(name==='translateY')n=T(0,v[0]);else if(name==='translateX')n=T(v[0],0);else if(name==='rotate')n=[Math.cos(rad),Math.sin(rad),-Math.sin(rad),Math.cos(rad),0,0];else if(name==='scale')n=[v[0],0,0,v[1]??v[0],0,0];else if(name==='skewX')n=[1,0,Math.tan(rad),1,0,0];else assert.fail('unsupported transform '+name);return mul(m,n);},I);}
 function interpolate(a,b,u){const out=[];for(let i=0;i<Math.max(a.length,b.length);i++){const name=a[i]?.name||b[i].name;assert(!a[i]||!b[i]||a[i].name===b[i].name,'incompatible transform lists');const count=Math.max(a[i]?.v.length||0,b[i]?.v.length||0),identity=name==='scale'?1:0;out.push({name,v:Array.from({length:count},(_,j)=>{const x=a[i]?.v[j]??(name==='scale'?a[i]?.v[0]:undefined)??identity,y=b[i]?.v[j]??(name==='scale'?b[i]?.v[0]:undefined)??identity;return x+(y-x)*u;})});}return matrix(out);}
 function measure(sheet,markup=html){
  const {neck,pom}=hierarchy(markup);
  const ast=postcss.parse(sheet),rules=[],keyframes=new Map();
  ast.walkAtRules('keyframes',at=>keyframes.set(at.params,at.nodes.flatMap(frame=>frame.selector.split(',').map(offset=>({at:parseFloat(offset)/100,transform:frame.nodes.find(d=>d.prop==='transform')?.value||'none',ease:frame.nodes.find(d=>d.prop==='animation-timing-function')?.value}))).sort((a,b)=>a.at-b.at)));
  ast.walkRules(rule=>{if(rule.parent.type==='atrule'&&rule.parent.name==='keyframes')return;for(let p=rule.parent;p;p=p.parent)if(p.type==='atrule'&&p.name==='media'&&/reduced-motion: reduce|forced-colors/.test(p.params))return;
   if(!/winter-hat|winter-brand/.test(rule.selector)||/data-snow-paused/.test(rule.selector))return;
   for(const selector of rule.selector.split(','))rules.push({selector:selector.trim(),decl:Object.fromEntries(rule.nodes.filter(n=>n.type==='decl').map(d=>[d.prop,d.value])),specificity:(selector.match(/[.:\[]/g)||[]).length});
  });
  function matches(node,selector,state){const parts=selector.split(/\s+/);let n=node;for(let i=parts.length-1;i>=0;i--){const part=parts[i],check=x=>{
   if(part==='*')return true;if(/\[|>/.test(part))return false;
   for(const cls of part.matchAll(/\.([\w-]+)/g))if(!(x.attrs.class||'').split(' ').includes(cls[1])&&!(x===brand&&state.classes.includes(cls[1])))return false;
   for(const pseudo of part.matchAll(/:([\w-]+)/g))if(!state[pseudo[1]])return false;
   const tag=part.match(/^[a-z]+/);return !tag||tag[0]===x.tag;
  };if(i===parts.length-1){if(!n||!check(n))return false;}else{while(n&&!check(n))n=n.parent;if(!n)return false;}n=n.parent;}return true;}
  function style(node,state){const result={};for(const rule of rules.map((r,i)=>({...r,i})).filter(r=>matches(node,r.selector,state)).sort((a,b)=>a.specificity-b.specificity||a.i-b.i))Object.assign(result,rule.decl);return result;}
  function animation(style,t,start,wind){if(!style.animation||style.animation==='none')return null;const tokens=style.animation.match(/cubic-bezier\([^)]*\)|[^\s]+/g),name=tokens[0],times=tokens.filter(v=>/^-?[\d.]+m?s$/.test(v)),seconds=v=>parseFloat(v)/(v.endsWith('ms')?1000:1);assert(keyframes.has(name),name);const duration=seconds(times[0]),delay=style['animation-delay']?seconds(style['animation-delay']):times[1]?seconds(times[1]):0;let elapsed=t-start-delay;const fill=tokens.includes('both')||tokens.includes('forwards');if(elapsed<0){if(!tokens.includes('both'))return null;elapsed=0;}if(!tokens.includes('infinite')&&elapsed>duration){if(!fill)return null;elapsed=duration;}const fraction=tokens.includes('infinite')?(elapsed%duration)/duration:Math.min(1,elapsed/duration),frames=keyframes.get(name);let lo=frames[0],hi=frames.at(-1);for(let i=1;i<frames.length;i++)if(fraction<=frames[i].at){lo=frames[i-1];hi=frames[i];break;}const ease=lo.ease||tokens.find(v=>/^(ease|linear|cubic-bezier)/.test(v))||'ease',u=easing(ease,Math.max(0,Math.min(1,(fraction-lo.at)/(hi.at-lo.at||1))));return interpolate(transforms(lo.transform,wind),transforms(hi.transform,wind),u);}
  let max=0,worst;const bySize={44:0,56:0};
  // Idle, hover, held press, release pop, mouseleave settle; negative animation delays run throughout.
  for(const idleOffset of [0,7.2])for(const wind of [[-6.5,-18],[-6.5,18],[6.5,-18],[6.5,18]])for(let frame=0;frame<=9*144;frame++){
   const t=frame/144,hover=t<2,active=t>=1&&t<1.2,popping=t>=1.2&&t<1.56,settling=t>=2&&t<2.55;
   const state={hover,active,'focus-visible':false,classes:[...(popping?['winter-brand-popping']:[]),...(settling?['winter-brand-settling']:[])]};
   const matrices=new Map();function world(node){if(!node||node===brand)return I;if(matrices.has(node))return matrices.get(node);const st=style(node,state);let own=matrix(transforms(st.transform||node.attrs.transform,wind));
    // CSS replaces presentation transform; keyframed transform replaces the underlying transform.
    const start=st.animation?.includes('settle')?2:st.animation?.includes('pop')?1.2:st.animation?.includes('breath')?-idleOffset:0;
    const animated=animation(st,t,start,wind);if(animated)own=animated;
    else if(active&&st.transform&&st.transition){const duration=parseFloat(st.transition.match(/[\d.]+ms/)?.[0]||'0')/1000;own=interpolate([],transforms(st.transform,wind),easing('ease-out',Math.min(1,(t-1)/(duration||1))));}
    if(st['transform-origin']){assert.equal(st['transform-origin'],'0 0');assert.equal(st['transform-box'],'view-box');}
    const result=mul(world(node.parent),own);matrices.set(node,result);return result;
   }
   const nm=world(neck),pm=world(pom),pg=silhouette.map(p=>pt(pm,p)),end=pt(nm,neckEnd);
   // Stroked round endpoint: use a conservative inscribed circle after anisotropic transforms.
   const a=nm[0]*nm[0]+nm[1]*nm[1],b=nm[2]*nm[2]+nm[3]*nm[3],c=nm[0]*nm[2]+nm[1]*nm[3];
   const minScale=Math.sqrt(Math.max(0,(a+b-Math.sqrt((a-b)**2+4*c*c))/2));
   for(const size of [44,56]){const gap=Math.max(0,distance(end,pg)-radius*minScale)*size/192;
    bySize[size]=Math.max(bySize[size],gap);if(gap>max){max=gap;worst={t,idleOffset,wind,size,gap};}}
  }return {max,bySize,worst};
 }
 assert(/clamp\(-6\.5deg/.test(css)&&/clamp\(-18deg/.test(css));
 const real=measure(css);assert(real.max<=.5,JSON.stringify(real));
 const bad=css.replace('transform:translateY(-5px) rotate(-14deg)','transform:translateY(-500px) rotate(-14deg)');assert.notEqual(bad,css);
 const negative=measure(bad);assert(negative.max>.5,'disconnected -500px mutation must fail real contact criterion');
 const movedHierarchy=html.replace('transform="translate(184 30)"','transform="translate(184 -470)"');assert.notEqual(movedHierarchy,html);
 const negativeHierarchy=measure(css,movedHierarchy);assert(negativeHierarchy.max>.5,'disconnected hierarchy mutation must fail real contact criterion');
 console.log(JSON.stringify({probe:'HAT-02-contact',real,negative,negativeHierarchy,hz:144,seconds:9,sizes:[44,56],windCloth:[-6.5,6.5],windPom:[-18,18]}));
});

test('latest owner SVG matches JSX paint, geometry, pivots and references after token resolution',()=>{
 const html=renderToStaticMarkup(React.createElement(Hat));
 const tokens=Object.fromEntries([...css.matchAll(/--(winter-[\w-]+):\s*(#[\da-f]+)/gi)].map(m=>[m[1],m[2]]));
 function normalize(markup){
  return [...markup.matchAll(/<(\w+)\b([^>]*?)(\/?)>/g)].map(([,tag,raw])=>{
   const attrs=Object.fromEntries([...raw.matchAll(/([\w:-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
   if(attrs.style){for(const pair of attrs.style.split(';').filter(Boolean)){const i=pair.indexOf(':');attrs[pair.slice(0,i)]=pair.slice(i+1).replace(/var\(--([\w-]+)\)/g,(_,name)=>tokens[name]);}delete attrs.style;}
   for(const key of Object.keys(attrs))attrs[key]=attrs[key].replace(/_R_[^_-]*_-|_R_[\w]+_-/g,'ID-');
   delete attrs.xmlns;delete attrs.focusable; // JSX adds keyboard safety; exported SVG is decorative artwork.
   return [tag,Object.fromEntries(Object.entries(attrs).sort())];
  }).filter(([tag])=>tag!=='span');
 }
 assert(html.includes('focusable="false"'));
 assert.deepEqual(normalize(html),normalize(artwork));
 assert.equal(tokens['winter-cap-lit'],'#ce121e');assert.equal(tokens['winter-cap-fold'],'#4d0409');assert.equal(tokens['winter-cap-stitch'],'#e03a40');
 assert(/var\(--winter-cap-fold\)[^\n]*strokeOpacity=".92"/.test(source));
});

test('brand release and exit phases preserve link semantics and clean pending timers on unmount',()=>{
 let state='idle',cleanup;const ref={current:null},timers=new Map();let seq=0;
 const fakeReact={...React,useState:()=>[state,v=>{state=v;}],useRef:()=>ref,useEffect:fn=>{cleanup=fn();}};
 const customRequire=id=>id==='react'?fakeReact:id==='next/link'?{default:'a',__esModule:true}:require(id);
 const brandSource=fs.readFileSync(path.join(root,'components/winter-brand.tsx'),'utf8');
 const brandCompiled=ts.transpileModule(brandSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
 const fixtureModule={exports:{}};new Function('require','module','exports',brandCompiled)(customRequire,fixtureModule,fixtureModule.exports);
 const oldWindow=global.window;
 global.window={setTimeout(fn,ms){timers.set(++seq,{fn,ms});return seq;},clearTimeout(id){timers.delete(id);}};
 try {
  const render=()=>fixtureModule.exports.WinterBrand({children:'brand'});
  let link=render();assert.equal(link.props.href,'/');assert.equal(link.props['aria-label'],'На главную');assert.equal(link.props.children,'brand');
  link.props.onPointerLeave();assert.equal(state,'settling');assert.equal([...timers.values()][0].ms,550);assert(render().props.className.includes('winter-brand-settling'));
  link.props.onPointerUp();assert.equal(state,'popping');assert.equal(timers.size,1);assert.equal([...timers.values()][0].ms,360);assert(render().props.className.includes('winter-brand-popping'));
  [...timers.values()][0].fn();assert.equal(state,'idle');assert.equal(ref.current,null);
  link=render();link.props.onPointerLeave();const pending=ref.current;cleanup();assert(!timers.has(pending));
 } finally {global.window=oldWindow;}
});
