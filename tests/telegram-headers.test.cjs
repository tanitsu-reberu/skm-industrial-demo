/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test');const assert=require('node:assert/strict');const {load,state}=require('./module-loader.cjs');const {NextRequest}=require('next/server');

test('PS provision authority uses authenticated canonical ingress, never Next loopback URL or arbitrary forwarded headers',()=>{
 const previous=process.env.ADMIN_GEO_PROXY_TOKEN;process.env.ADMIN_GEO_PROXY_TOKEN='g'.repeat(43);
 try{
  const {requireProvisionOrigin}=load('lib/telegram/http.ts');
  const base={Host:'service-skm.ru','X-Forwarded-Host':'service-skm.ru','X-Forwarded-Proto':'https','x-skm-geo-token':'g'.repeat(43),Authorization:'Bearer '+'s'.repeat(43)};
  for(const [path,method] of [['provision','POST'],['provision/receipt?request_id=synthetic','GET']]){
   const request=(changes={},url='https://127.0.0.1:4271/api/admin/telegram/'+path)=>{
    const headers=new Headers(base);for(const [key,value]of Object.entries(changes))if(value===null)headers.delete(key);else headers.set(key,value);
    return new Request(url,{method,headers});
   };
   assert.doesNotThrow(()=>requireProvisionOrigin(request()));
   assert.doesNotThrow(()=>requireProvisionOrigin(request({Forwarded:'proto=http;host=ignored.invalid'})));
   assert.doesNotThrow(()=>requireProvisionOrigin(request({Host:'service-skm.ru:443','X-Forwarded-Host':'service-skm.ru:443'})));
   for(const changes of [
    {'x-skm-geo-token':null},{'x-skm-geo-token':'x'.repeat(43)},
    {Host:'127.0.0.1'},{Host:'service-skm.ru.evil.invalid'},{Host:'service-skm.ru:8443'},{Host:'service-skm.ru, evil.invalid'},
    {'X-Forwarded-Host':'evil.invalid'},{'X-Forwarded-Host':'service-skm.ru, evil.invalid'},
    {'X-Forwarded-Proto':'http'},{'X-Forwarded-Proto':'https, http'},{'X-Forwarded-Proto':null},
    {Origin:''},{Origin:'https://service-skm.ru'},{Cookie:''},{Cookie:'synthetic=1'},
    {Host:'evil.invalid',Forwarded:'proto=https;host=service-skm.ru'},
    {'X-Forwarded-Proto':'http',Forwarded:'proto=https;host=service-skm.ru'},{Authorization:null},{Authorization:'Bearer invalid'},
   ])assert.throws(()=>requireProvisionOrigin(request(changes)),{code:'FORBIDDEN'});
   assert.throws(()=>requireProvisionOrigin(request({'x-skm-geo-token':null},'https://service-skm.ru/api/admin/telegram/'+path)),{code:'FORBIDDEN'});
  }
 }finally{if(previous===undefined)delete process.env.ADMIN_GEO_PROXY_TOKEN;else process.env.ADMIN_GEO_PROXY_TOKEN=previous;}
});

test('actual ingress strips forged marker and stamps trusted non-RU capability traffic before the real guard',async()=>{
 const {createServer,request}=require('node:http');const {once}=require('node:events');
 const {timewebIngress}=await import('../scripts/timeweb-geo.mjs');
 const previous=process.env.ADMIN_GEO_PROXY_TOKEN;process.env.ADMIN_GEO_PROXY_TOKEN='g'.repeat(43);
 const {requireProvisionOrigin}=load('lib/telegram/http.ts');
 const next=createServer((incoming,outgoing)=>{
  try{requireProvisionOrigin(new Request('https://127.0.0.1'+incoming.url,{method:incoming.method,headers:incoming.headers}));outgoing.writeHead(200).end();}
  catch{outgoing.writeHead(403).end();}
 });
 let ingress;
 try{
  next.listen(0,'127.0.0.1');await once(next,'listening');
  ingress=timewebIngress({nextPort:next.address().port,token:process.env.ADMIN_GEO_PROXY_TOKEN,isRussianClient:()=>false,
   trustedClientIp:(_peer,forwarded)=>forwarded==='198.51.100.8'?'198.51.100.8':null});
  ingress.listen(0,'127.0.0.1');await once(ingress,'listening');
  const send=forwarded=>new Promise((resolve,reject)=>{
   const req=request({host:'127.0.0.1',port:ingress.address().port,path:'/api/admin/telegram/provision',method:'POST',agent:false,
    headers:{Host:'service-skm.ru','X-Forwarded-Host':'service-skm.ru','X-Forwarded-Proto':'https','X-Forwarded-For':forwarded,'x-skm-geo-token':'g'.repeat(43),Authorization:'Bearer '+'s'.repeat(43)}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);req.end();
  });
  assert.equal(await send('198.51.100.8'),200);
  assert.equal(await send('untrusted'),403);
 }finally{
  if(ingress)await new Promise(resolve=>ingress.close(resolve));await new Promise(resolve=>next.close(resolve));
  if(previous===undefined)delete process.env.ADMIN_GEO_PROXY_TOKEN;else process.env.ADMIN_GEO_PROXY_TOKEN=previous;
 }
});
test('proxy overwrites shell classification and only exact PS capability paths bypass browser geo',async()=>{
 const old={...process.env};process.env.NODE_ENV='production';process.env.AUTH_SECRET='synthetic-qualified-root-'.repeat(3);process.env.ADMIN_GEO_PROXY_TOKEN='g'.repeat(43);
 try{
  const {proxy}=load('proxy.ts');
  const mini=await proxy(new NextRequest('https://service-skm.ru/telegram',{headers:{'x-skm-shell':'website'}}));
  assert.match(mini.headers.get('Content-Security-Policy'),/frame-ancestors 'self' https:\/\/web.telegram.org/);
  assert.equal(mini.headers.get('x-middleware-request-x-skm-shell'),'telegram');
  const site=await proxy(new NextRequest('https://service-skm.ru/telegram-evil',{headers:{'x-skm-shell':'telegram'}}));
  assert.equal(site.headers.get('x-middleware-request-x-skm-shell'),'website');assert.match(site.headers.get('Content-Security-Policy'),/frame-ancestors 'none'/);
  for(const [path,method,allowed] of [['provision','POST',true],['provision/receipt','GET',true],['check','POST',false],['status','GET',false],['provision-evil','POST',false]]){
   const response=await proxy(new NextRequest('https://service-skm.ru/api/admin/telegram/'+path,{method,headers:{Authorization:'Bearer '+'s'.repeat(43)}}));assert.equal(response.status,allowed?200:403,path);
  }
  const withOrigin=await proxy(new NextRequest('https://service-skm.ru/api/admin/telegram/provision',{method:'POST',headers:{Origin:'https://other.invalid',Authorization:'Bearer '+'s'.repeat(43)}}));assert.equal(withOrigin.status,403);
 }finally{for(const key of Object.keys(process.env))if(!(key in old))delete process.env[key];Object.assign(process.env,old);state.headers=new Headers();}
});
test('Next output matcher denies ordinary/admin/API framing while Mini has no XFO',async()=>{
 const config=load('next.config.ts').default;const rules=await config.headers();
 const {pathToRegexp}=require('next/dist/compiled/path-to-regexp');
 for(const route of ['/','/admin','/api/telegram/session','/telegram-evil','/telegram','/telegram/']){
  const values={};for(const rule of rules){const match=pathToRegexp(rule.source).test(route);if(match)for(const {key,value}of rule.headers)values[key]=value;}
  assert.equal(values['X-Frame-Options'],/^\/telegram(?:\/|$)/.test(route)?undefined:'DENY',route);
 }
 for(const route of ['/','/services','/services/example','/contacts','/login']){
  const values={};for(const rule of rules){const match=pathToRegexp(rule.source).test(route);if(match)for(const {key,value}of rule.headers)values[key]=value;}
  assert.doesNotMatch(values['Cache-Control']??'',/^public\b/,route);
 }
 const robots={};for(const rule of rules){if(pathToRegexp(rule.source).test('/robots.txt'))for(const {key,value}of rule.headers)robots[key]=value;}
 assert.match(robots['Cache-Control']??'',/^public\b/);
});
