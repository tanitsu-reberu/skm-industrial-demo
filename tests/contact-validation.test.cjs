/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),version='fixture-consent-v1';
function load(file,mocks={},cache=new Map()) {
 if(cache.has(file))return cache.get(file).exports;
 const fixture={exports:{}};cache.set(file,fixture);
 const code=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)(id=>Object.hasOwn(mocks,id)?mocks[id]:id==='@/lib/contact-validation'?load('lib/contact-validation.ts',mocks,cache):id.startsWith('@/')?assert.fail('Unmocked server import '+id):require(id),fixture,fixture.exports);
 return fixture.exports;
}
const {validateContactRequest:validate,contactFieldOrder}=load('lib/contact-validation.ts');
function form(values={}){const data=new FormData();for(const [k,v] of Object.entries({name:'',phone:'1234567',email:'',comment:'',privacyConsent:'on',consentVersion:version,...values}))if(v!==null)data.set(k,v);return data;}
const validEmail254='a'.repeat(64)+'@'+'b'.repeat(63)+'.'+'c'.repeat(63)+'.'+'d'.repeat(61);
const accepted=[
 ['optional blanks',{}],['whitespace optional',{name:'  ',email:'  ',comment:'  '}],
 ...['И','Ли','李','محمد','José','e\u0301','O’Neil','Анна-Мария','Тест 2026-12-10','Fixture 123'].map(name=>['Unicode/dated name '+name,{name}]),
 ['name120',{name:'И'.repeat(120)}],['local seven digits',{phone:'1234567'}],['formatted local',{phone:'(123) 45-67'}],
 ['international',{phone:'+44 (20) 1234-5678'}],['legacy32digits',{phone:'1'.repeat(32)}],['trimmed phone',{phone:'  +7 (999) 123-45-67  '}],
 ['email254',{email:validEmail254}],['comment1200',{comment:'x'.repeat(1200)}],
];
for(const [name,input] of accepted)test('shared policy accepts '+name,()=>assert.equal(validate(form(input),version).success,true));
const rejected=[
 ['numeric name',{name:'9741351'},'name','name'],['pure symbols',{name:'-- 😊'},'name','name'],['name121',{name:'И'.repeat(121)},'name','length'],
 ['empty phone',{phone:''},'phone','required'],['six digits',{phone:'12 (34) 56'},'phone','short'],['letters',{phone:'1234567abc'},'phone','letters'],
 ['misplaced plus',{phone:'123+4567'},'phone','syntax'],['extension',{phone:'1234567#12'},'phone','syntax'],['unicode digits',{phone:'١٢٣٤٥٦٧'},'phone','syntax'],
 ['33 chars',{phone:'1'.repeat(33)},'phone','length'],['formatting counts',{phone:' '.repeat(0)+'('+ '1'.repeat(30)+')-'},'phone','length'],
 ['bad email',{email:'not-an-email'},'email','email'],['email255',{email:validEmail254+'d'},'email','length'],['comment1201',{comment:'x'.repeat(1201)},'comment','length'],
 ['missing consent',{privacyConsent:null},'privacyConsent','required'],['admin consent alias rejected',{privacyConsent:'true'},'privacyConsent','required'],['stale consent',{consentVersion:'old'},'privacyConsent','consent_version'],
];
for(const [name,input,field,code] of rejected)test('shared policy explains '+name,()=>{const result=validate(form(input),version);assert.equal(result.success,false);assert(result.fieldErrors[field].some(i=>i.code===code&&i.message.length>8));});
test('all five invalid fields and multiple phone reasons aggregate, including stale consent',()=>{
 const result=validate(form({name:'9741351',phone:'ab',email:'invalid',comment:'x'.repeat(1201),privacyConsent:null,consentVersion:'old'}),version);
 assert.deepEqual(Object.keys(result.fieldErrors),[...contactFieldOrder]);assert.deepEqual(result.fieldErrors.phone.map(i=>i.code),['letters','short']);assert.equal(result.requiresConsentRefresh,true);
});
test('unknown boundary values are errors rather than File coercion; optional missing values stay optional',()=>{
 for(const field of ['name','phone','email','comment']){const result=validate(form({[field]:new Blob(['not text'])}),version);assert.equal(result.success,false);assert(result.fieldErrors[field].some(i=>i.code==='type'));}
 assert.equal(validate(form({name:null,email:null,comment:null}),version).success,true);
});
function server(options={}) {
 const calls=[],attempts=new Map();let diagnostic=0;
 const deny=()=>assert.fail('Auth/delivery must never execute');
 const mocks={
  'next/cache':{revalidatePath:deny},'next/headers':{headers:deny},
  '@/lib/privacy-policy':{contactConsentVersion:version,contactRequestsEnabled:options.enabled!==false},
  '@/lib/auth':new Proxy({},{get:()=>deny}),'@/lib/password':new Proxy({},{get:()=>deny}),
  '@/lib/contact-tests':{newContactTestMarker:deny,removeRegisteredContactTests:deny},
  '@/lib/totp':{verifyAdminAuthenticator:deny},'@/lib/site-config':{},'@/lib/admin-network':{allowsAdminNetwork:deny},
  '@/lib/site-settings':{getSiteSettings:async()=>({maintenanceEnabled:!!options.maintenance})},
  '@/lib/security-events':{recordSecurityEvent:deny,requestDiagnostics:async()=>{diagnostic++;return {ipHash:'fixture-hash',agent:'Fixture/Unit'};}},
  '@/lib/db':{
   dbGet:async(sql,args)=>{calls.push({kind:'reserve',sql,args});const count=attempts.get(args[0])||0;if(options.throttle||count>=args[2])return undefined;attempts.set(args[0],count+1);return {attempts:count+1};},
   dbRun:async(sql,args)=>{calls.push({kind:sql.startsWith('INSERT INTO contact_requests')?'insert':'cleanup',sql,args});if(options.failInsert&&sql.startsWith('INSERT INTO contact_requests'))throw Error('fixture storage unavailable');return {changes:1};},
  },
 };
 return {action:load('lib/actions.ts',mocks).createContactRequestAction,calls,get diagnostic(){return diagnostic;}};
}
test('server validation equals the common client validator on every rejected vector, before rate limits or writes',async()=>{
 const s=server();for(const [,input] of rejected){const data=form(input),client=validate(data,version),response=await s.action(data);assert.equal(response.ok,false);assert.equal(response.kind,'validation');assert.deepEqual(response.fieldErrors,client.fieldErrors);assert.equal(response.requiresConsentRefresh,client.requiresConsentRefresh);}
 assert.deepEqual(s.calls,[]);assert.equal(s.diagnostic,0);
});
test('valid server action preserves normalization, formatted phone, consent, SQL diagnostics and deduplication',async()=>{
 const s=server(),data=form({name:'  Fixture 123  ',phone:'  +44 (20) 1234-5678  ',email:'  fixture@example.test  ',comment:'  owner text  '});
 const response=await s.action(data);assert.equal(response.ok,true);assert.match(response.message,/принята/);
 const row=s.calls.find(c=>c.kind==='insert');assert.deepEqual(row.args,['Fixture 123','+44 (20) 1234-5678','fixture@example.test','owner text',version,'fixture-hash','Fixture/Unit']);
 const fingerprint=s.calls.filter(c=>c.kind==='reserve')[1].args[0];assert.match(fingerprint,/^contact:[a-f0-9]{64}$/);
 assert.equal((await s.action(data)).kind,'rate_limit');assert.equal(s.calls.filter(c=>c.kind==='insert').length,1);assert.equal(s.diagnostic,1);
});
test('blank optional values persist as existing null name/email and empty comment',async()=>{
 const s=server();assert.equal((await s.action(form())).ok,true);assert.deepEqual(s.calls.find(c=>c.kind==='insert').args.slice(0,4),[null,'1234567',null,'']);
});
test('availability and rate limit failures stay whole-form statuses with no contact write',async()=>{
 for(const options of [{maintenance:true},{enabled:false},{throttle:true}]){const s=server(options),response=await s.action(form());assert.equal(response.ok,false);assert.equal(response.kind,options.throttle?'rate_limit':'unavailable');assert.equal(response.fieldErrors,undefined);assert(!s.calls.some(c=>c.kind==='insert'));assert.equal(s.diagnostic,0);}
});
test('mocked insert failure is a submission failure, never a field error or false success',async()=>{
 const s=server({failInsert:true}),response=await s.action(form());assert.equal(response.ok,false);assert.equal(response.kind,'submission');assert.equal(response.fieldErrors,undefined);assert(!response.message.includes('fixture storage'));
});
