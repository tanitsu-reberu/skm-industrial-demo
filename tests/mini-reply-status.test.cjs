/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
const source=ts.transpileModule(fs.readFileSync('components/telegram/reply-status.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
const mod={exports:{}};
function requireFixture(name){
 if(name==='./session-provider')return {useSession:()=>({api:{},fail:()=>{},pending:null,recordConfirmation:()=>{}})};
 if(name==='./types')return {moscowTime:()=> 'TEST-TIME'};
 if(name==='./api-client')return {ApiError:class extends Error{}};
 if(name.endsWith('.css'))return {};
 return require(name);
}
vm.runInThisContext('(function(require,module,exports){'+source+'\n})')(requireFixture,mod,mod.exports);
function render(state){return renderToStaticMarkup(React.createElement(mod.exports.ReplyStatus,{initial:{job_id:'fixture',state,next_attempt_at:'2026-12-03T03:00:00Z',cancellable:state==='queued'},onChanged:()=>{}}));}
test('terminal reply statuses hide stale next-attempt times',()=>{
 for(const state of ['cancelled','failed','smtp_confirmed','uncertain','needs_review'])assert(!render(state).includes('Следующая попытка обработчика'),state);
});
test('pending reply keeps next-attempt time and cancel control',()=>{
 const html=render('queued');assert(html.includes('Следующая попытка обработчика'));assert(html.includes('Отменить отправку'));
});

