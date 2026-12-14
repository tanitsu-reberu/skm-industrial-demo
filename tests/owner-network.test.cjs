/* eslint-disable @typescript-eslint/no-require-imports */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const source=fs.readFileSync('lib/admin-network.ts','utf8');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const api={};
const token='a'.repeat(48);
new Function('exports','require','process',code)(api,n=>n==='server-only'?{}:require(n),{env:{NODE_ENV:'production',ADMIN_GEO_PROXY_TOKEN:token}});
const allowed=(ip,country,host='service-skm.ru',trusted=true)=>api.allowsAdminNetwork(new Headers({'x-skm-client-ip':ip,'x-skm-country':country,host,'x-skm-geo-token':trusted?token:''}));
test('trusted domestic route remains available',()=>assert(allowed('192.0.2.1','RU')));
test('other networks remain restricted',()=>assert(!allowed('192.0.2.1','NL')));
test('proxy verification remains required',()=>assert(!allowed('192.0.2.1','RU','service-skm.ru',false)));
test('footer has no winter settings',()=>assert.doesNotMatch(fs.readFileSync('components/site-footer.tsx','utf8'),/WinterPreferences|Очистить снег/));
if(process.env.SKM_OWNER_TEST_IP) test('dedicated exit is restricted to canonical host and trusted transport',()=>{
 const ip=process.env.SKM_OWNER_TEST_IP;
 assert(allowed(ip,'NL')); assert(!allowed(ip,'NL','staging.invalid')); assert(!allowed(ip,'NL','service-skm.ru',false));
});
