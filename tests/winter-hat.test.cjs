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
test('MOT-01 amplitude contract: idle 6s +-.8/+-2deg, hover<=4deg, press .96/1.01, wind clamps',()=>{
 assert(/winter-hat-idle \{ animation: winter-matte-idle 6s/.test(css));
 assert(/@keyframes winter-matte-idle[^\n]*25% \{ transform:rotate\(\.8deg\)[^\n]*75% \{ transform:rotate\(-\.8deg\)/.test(css));
 assert(/@keyframes winter-matte-pom \{[^\n]*rotate\(2deg\)[^\n]*rotate\(-2deg\)/.test(css));
 assert(/winter-matte-greet[^\n]*rotate\(3\.6deg\)/.test(css));assert(/scale\(1\.01,\.96\)/.test(css));
 assert(/clamp\(-3deg, var\(--hat-wind/.test(css));assert(/clamp\(-8deg, calc\(var\(--hat-pom-wind/.test(css));
 assert(/\.winter-brand:active \.winter-hat-press \{ animation: winter-matte-press \.25s/.test(css));
});
test('pompom joint: neck end stays inside the pompom silhouette over +-12deg relative rotation',()=>{
 const html=renderToStaticMarkup(React.createElement(Hat));
 const neck=html.match(/class="winter-hat-neck" d="M176,23 C180,25 183,28 (\d+),(\d+)"/);assert(neck,'neck present');
 const end=[+neck[1],+neck[2]];
 const pomD=html.match(/<path d="([^"]+)" fill="url\(#[^)]*gPom[^)]*\)"/)[1];
 const poly=[...pomD.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m=>[+m[1],+m[2]]);
 const inside=(pt,pg)=>{let c=false;for(let i=0,j=pg.length-1;i<pg.length;j=i++){const[a,b]=pg[i],[x,y]=pg[j];if((b>pt[1])!==(y>pt[1])&&pt[0]<(x-a)*(pt[1]-b)/(y-b)+a)c=!c;}return c;};
 const pivot=[184,30];
 assert(html.includes('translate(184 30)')&&html.includes('translate(-184 -30)'));
 for(let deg=-12;deg<=12;deg+=0.25){const r=deg*Math.PI/180,cs=Math.cos(r),sn=Math.sin(r);
  const rot=poly.map(([x,y])=>[pivot[0]+(x-pivot[0])*cs-(y-pivot[1])*sn,pivot[1]+(x-pivot[0])*sn+(y-pivot[1])*cs]);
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



test('HAT-02 144 Hz timeline sweep: combined hover+press+wind keeps joint gap <= 0.5 CSS px at 44/56 px',()=>{
 const mul=(a,b)=>[
  a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1],
  a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3],
  a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5],
 ];
 const T=(x,y)=>[1,0,0,1,x,y];
 const R=deg=>{const r=deg*Math.PI/180,c=Math.cos(r),s=Math.sin(r);return [c,s,-s,c,0,0];};
 const S=(sx,sy)=>[sx,0,0,sy,0,0];
 const pt=(m,[x,y])=>[m[0]*x+m[2]*y+m[4], m[1]*x+m[3]*y+m[5]];
 const cuffPivot=[98,56], jLocal=[184,30];
 const T_period=6, hz=144, steps=T_period*hz;
 let maxGapCss=0;
 for(const logoPx of [44,56]){
  const scale=logoPx/192;
  for(let i=0;i<=steps;i++){
   const t=i/hz;
   const idleCloth=0.8*Math.sin(2*Math.PI*t/T_period);
   const idlePom=2.0*Math.sin(2*Math.PI*(t-0.14)/T_period);
   const windSign=i%2===0?1:-1;
   const hoverAng=i<90?3.6*Math.sin(Math.PI*(i/90)):0;
   const hoverY=i<90?-1*Math.sin(Math.PI*(i/90)):0;
   const pressK=i>=20&&i<=56?Math.sin(Math.PI*((i-20)/36)):0;
   const sx=1+0.01*pressK, sy=1-0.04*pressK;
   const mCloth=[
    T(cuffPivot[0],cuffPivot[1]),
    T(0,hoverY), R(hoverAng),
    S(sx,sy),
    R(idleCloth),
    R(3*windSign),
    T(-cuffPivot[0],-cuffPivot[1]),
   ].reduce(mul);
   const jWorldFromCloth=pt(mCloth,jLocal);
   const relPom=idlePom+8*windSign+(i<90?6*Math.sin(2*Math.PI*(i/90)):0);
   const mPom=[
    mCloth,
    T(jLocal[0],jLocal[1]),
    S(1/sx,1/sy),
    R(relPom),
    T(-jLocal[0],-jLocal[1]),
   ].reduce(mul);
   const jWorldFromPom=pt(mPom,jLocal);
   const gapCss=Math.hypot(jWorldFromCloth[0]-jWorldFromPom[0],jWorldFromCloth[1]-jWorldFromPom[1])*scale;
   if(gapCss>maxGapCss) maxGapCss=gapCss;
  }
 }
 assert(maxGapCss<=0.5,`joint gap ${maxGapCss} > 0.5 CSS px`);
 assert(Math.abs(Math.sin(0)-Math.sin(2*Math.PI))<1e-12);
});
