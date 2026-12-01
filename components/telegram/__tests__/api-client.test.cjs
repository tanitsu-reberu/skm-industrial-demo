/* eslint-disable @typescript-eslint/no-require-imports -- Native .cjs tests load TypeScript without another runtime dependency. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const cache = new Map();
function load(name) {
  const filename = path.resolve(__dirname, "..", name + ".ts"); if (cache.has(filename)) return cache.get(filename).exports;
  const mod = new Module(filename, module); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename)); cache.set(filename, mod);
  const original = mod.require.bind(mod); mod.require = name => name.startsWith("./") ? load(name.slice(2)) : original(name);
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText, filename);
  return mod.exports;
}
const { MiniApi, ApiError, decodeResponse } = load("api-client");
const { sessionSchema, detailSchema, adminStatusSchema, publicEgressReceiptJson } = load("types");
const { AdminApi } = load("admin-api");
const requestId = "00000000-0000-4000-8000-000000000001";
const serverTime = "2026-12-01T12:00:00Z";
const session = { lifecycle: "active", auth_expires_at: "2026-12-02T11:00:00Z", server_time: serverTime };
const response = data => new Response(JSON.stringify({ok:true,request_id:requestId,server_time:serverTime,data}), { status:200, headers:{"Content-Type":"application/json"} });
test("bearer is only a header, Mini omits cookies and redirects, logout is explicit JSON", async () => {
  const calls = []; const api = new MiniApi(async (url, options) => { calls.push([url,options]); return response(url.endsWith("logout") ? {revoked:true} : session); });
  api.setBearer("a".repeat(43)); await api.session(); await api.logout();
  for (const [url, options] of calls) { assert.ok(!url.includes("aaaa")); assert.equal(options.credentials,"omit"); assert.equal(options.redirect,"error"); assert.equal(options.cache,"no-store"); assert.equal(options.headers.Authorization, "Bearer " + "a".repeat(43)); }
  assert.equal(calls[1][1].body,"{}"); assert.equal(calls[1][1].method,"POST"); api.invalidate();
  await assert.rejects(api.session(), error => error instanceof ApiError && error.code === "AUTH_REQUIRED");
});
test("late successful response cannot repopulate UI after revoke or hide", async () => {
  let release; const api = new MiniApi(() => new Promise(resolve => { release = resolve; })); api.setBearer("b".repeat(43));
  const pending = api.session(); api.invalidate(); release(response(session));
  await assert.rejects(pending, error => error.name === "AbortError");
});
test("background invalidation preserves only memory capability for explicit session recheck", async () => {
  const api = new MiniApi(async () => response(session)); api.setBearer("c".repeat(43)); api.invalidate(false);
  assert.equal((await api.session()).data.auth_expires_at, session.auth_expires_at); api.invalidate();
});
test("malformed or unexpected data fails closed and never renders raw upstream text", async () => {
  const malicious = new Response(JSON.stringify({ok:false,request_id:requestId,server_time:serverTime,error:{code:"UNKNOWN",message:"SECRET-UPSTREAM-TEXT"}}), {status:503});
  await assert.rejects(decodeResponse(malicious, sessionSchema), error => !error.message.includes("SECRET") && error.code === "UNKNOWN");
  await assert.rejects(decodeResponse(response({...session,auth_expires_at:"forever"}), sessionSchema), ApiError);
  await assert.rejects(decodeResponse(response({request:{id:123}}), detailSchema), ApiError);
});
test("confirmed lock retains only safe fixed message and explicit server lock expiry", async () => {
  const locked = new Response(JSON.stringify({ok:false,request_id:requestId,server_time:serverTime,error:{code:"LOCKED",message:"ignored",locked_until:"2026-12-04T12:00:00Z"}}),{status:403});
  await assert.rejects(decodeResponse(locked, sessionSchema), error => error.lockedUntil === "2026-12-04T12:00:00Z" && error.message !== "ignored");
});
test("identical preview and confirm retries carry unchanged idempotency key and payload", async () => {
  const calls = []; const api = new MiniApi(async (url, options) => { calls.push([url, options.body]); throw new TypeError("lost response"); }); api.setBearer("d".repeat(43));
  for (let i=0;i<2;i++) await assert.rejects(api.preview("9007199254740993", "Текст", "19", requestId), ApiError);
  assert.equal(calls[0][1],calls[1][1]); assert.match(calls[0][0],/9007199254740993/);
  for (let i=0;i<2;i++) await assert.rejects(api.confirm(requestId,"19",requestId),ApiError);
  assert.equal(calls[2][1],calls[3][1]); api.invalidate();
});
test("no path traversal or external targets can enter request endpoints", async () => {
  let calls = 0; const api = new MiniApi(async () => { calls++; return response(session); }); api.setBearer("e".repeat(43));
  assert.throws(() => api.detail("../logout"),ApiError); assert.equal(calls,0); api.invalidate();
});
test("admin write requires memory CSRF and never uses Mini bearer", async () => {
  let calls = 0; const api = new AdminApi(async () => { calls++; return response({}); });
  await assert.rejects(api.grant("1"), error => error.code === "AUTH_REQUIRED"); assert.equal(calls,0); api.clear();
});
const statusFixture = () => ({lifecycle:"disabled",config_generation:"2",configured:false,verified:false,enabled:false,bot:null,owner_bound:false,owner:null,enrollment:null,auth_expires_at:null,locked_until:null,readiness:{ready:false,root_key_qualified:true,environment_enabled:false,worker_available:false,mail_ready:false,blocking_codes:[]},csrf_token:"fixture-csrf",csrf_expires_at:"2026-12-01T13:00:00Z"});
test("default browser transport does not call native fetch with a class-instance receiver", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async function(url) { assert.ok(this === globalThis || this === undefined); return response(url.includes("/admin/") ? statusFixture() : session); };
  try { const mini = new MiniApi(); mini.setBearer("a".repeat(43)); await mini.session(); mini.invalidate(); const admin = new AdminApi(); await admin.status(); admin.clear(); }
  finally { globalThis.fetch = original; }
});
test("admin cookie writes carry exact CSRF and generation; late status cannot restore cleared CSRF", async () => {
  const calls = []; const api = new AdminApi(async (url,options) => { calls.push({url,options}); return response(url.endsWith("/status") ? statusFixture() : {grant:"synthetic-grant",expires_at:"2026-12-01T13:00:00Z",request_id:requestId}); });
  await api.status(); await api.grant("9007199254740993"); const write = calls[1];
  assert.equal(write.options.credentials,"same-origin"); assert.equal(write.options.headers["X-SKM-CSRF"],"fixture-csrf"); assert.equal(write.options.headers.Authorization,undefined); assert.equal(JSON.parse(write.options.body).expected_generation,"9007199254740993"); api.clear();
  let release; const late = new AdminApi(()=>new Promise(resolve=>{release=resolve;})); const pending = late.status(); late.clear(); release(response(statusFixture())); await assert.rejects(pending,error=>error.name==="AbortError");
  await assert.rejects(late.grant("2"),error=>error.code==="AUTH_REQUIRED");
});
const publicKeyFixture = "ssh-ed25519 " + Buffer.concat([Buffer.from([0,0,0,11]),Buffer.from("ssh-ed25519"),Buffer.from([0,0,0,32]),Buffer.alloc(32,7)]).toString("base64");
const egressFixture = () => ({mode:"ssh-nl",ready:false,generation:"1",pending_generation:"2",pending_public:{installation_id:requestId,generation:"2",public_key:publicKeyFixture,receipt_id:"00000000-0000-4000-8000-000000000002"}});
test("admin optional egress/cleanup is backward-compatible with legacy status", () => {
  const parsed=adminStatusSchema.parse(statusFixture()); assert.equal(parsed.egress,undefined); assert.equal(parsed.cleanup,undefined);
});
test("expired-grant public recovery keeps original receipt tuple and strips unrelated server fields", () => {
  const egress=egressFixture();egress.pending_public.private_key="DO_NOT_EXPOSE";egress.pending_public.token="DO_NOT_EXPOSE";
  const status=adminStatusSchema.parse({...statusFixture(),egress,cleanup:{pending:3,failed:1,chat_ids:["DO_NOT_EXPOSE"]},grant:"DO_NOT_EXPOSE"});
  const value=publicEgressReceiptJson(status.egress); const parsed=JSON.parse(value);
  assert.deepEqual(Object.keys(parsed),["installation_id","generation","public_key","receipt_id"]);assert.equal(parsed.receipt_id,"00000000-0000-4000-8000-000000000002");assert.equal(parsed.public_key,publicKeyFixture);assert.ok(!value.includes("DO_NOT_EXPOSE"));assert.ok(!value.includes(status.csrf_token));assert.deepEqual(status.cleanup,{pending:3,failed:1});
});
test("public recovery does not invent a receipt for direct, absent, ready or mismatched generation", () => {
  assert.equal(publicEgressReceiptJson(),null);assert.equal(publicEgressReceiptJson({...egressFixture(),mode:"direct"}),null);
  assert.equal(publicEgressReceiptJson({...egressFixture(),ready:true,pending_generation:null,pending_public:null}),null);
  assert.equal(publicEgressReceiptJson({...egressFixture(),pending_generation:"3"}),null);
});
test("public tuple validates UUID and actual Ed25519 SSH wire header, not just a public-key prefix", () => {
  for(const key of ["ssh-rsa AAAA","ssh-ed25519 "+Buffer.alloc(51).toString("base64"),"PRIVATE KEY",publicKeyFixture+"\n"]){const egress=egressFixture();egress.pending_public.public_key=key;assert.equal(adminStatusSchema.safeParse({...statusFixture(),egress}).success,false);}
  const egress=egressFixture();egress.pending_public.receipt_id="not-a-uuid";assert.equal(adminStatusSchema.safeParse({...statusFixture(),egress}).success,false);
});
test("public generation remains exact above JS safe integer range and bounds BIGINT", () => {
  const egress=egressFixture();egress.pending_generation=egress.pending_public.generation="9223372036854775807";
  assert.equal(JSON.parse(publicEgressReceiptJson(adminStatusSchema.parse({...statusFixture(),egress}).egress)).generation,"9223372036854775807");
  for(const value of ["0","-1","9223372036854775808","1e3"]){egress.pending_generation=egress.pending_public.generation=value;assert.equal(adminStatusSchema.safeParse({...statusFixture(),egress}).success,false);}
});
test("cleanup counters accept honest zero and reject fractional, negative or unsafe values", () => {
  assert.deepEqual(adminStatusSchema.parse({...statusFixture(),cleanup:{pending:0,failed:0}}).cleanup,{pending:0,failed:0});
  for(const pending of [-1,.5,Infinity,Number.MAX_SAFE_INTEGER+1])assert.equal(adminStatusSchema.safeParse({...statusFixture(),cleanup:{pending,failed:0}}).success,false);
});
