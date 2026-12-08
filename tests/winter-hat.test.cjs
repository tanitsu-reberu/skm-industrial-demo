/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'components/winter-details.tsx'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
const loaded={exports:{}};new Function('require','module','exports',compiled)(require,loaded,loaded.exports);const Hat=loaded.exports.WinterHat;
const artwork=fs.readFileSync(path.join(root,'assets/winter/owner-hat-animated.svg'),'utf8');
const paths=s=>[...s.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map(m=>m[1]);
test('owner artwork paths are preserved, without embedding a replacement logo or scripts',()=>{
 const html=renderToStaticMarkup(React.createElement(Hat));assert.deepEqual(paths(html),paths(artwork));
 assert(!/<(?:script|image|style|foreignObject)\b/i.test(html));assert(!/on\w+=/.test(html));assert(html.includes('aria-hidden="true"'));
 assert(html.includes('viewBox="-16 -64 224 136"'));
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
