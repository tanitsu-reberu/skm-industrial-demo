/* eslint-disable @typescript-eslint/no-require-imports -- Native .cjs tests load TypeScript without another runtime dependency. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
function load(name) {
  const filename = path.resolve(__dirname, "..", name + ".ts");
  const mod = new Module(filename, module); mod.filename = filename; mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(ts.transpileModule(fs.readFileSync(filename, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
  return mod.exports;
}
const { RequestEpoch, operationKey, validBody, canAcknowledge, safeBotUrl, mergeHistory } = load("ui-state");
const { clientNonce } = load("sdk");
test("Russian and astral reply limit counts Unicode code points, without trimming actual payload", () => {
  assert.equal(validBody(" "), false); assert.equal(validBody("\n\t"), false);
  assert.equal(validBody("а".repeat(12000)), true); assert.equal(validBody("а".repeat(12001)), false);
  assert.equal(validBody("😀".repeat(12000)), true); assert.equal(validBody("😀".repeat(12001)), false);
});
test("receipt requires visible rendered detail, active authorization and unexpired server receipt", () => {
  const expires = "2026-12-01T13:00:00Z"; const now = Date.parse(expires) - 1;
  assert.equal(canAcknowledge(true, true, expires, now), true);
  for (const [visible, active, deadline] of [[false, true, expires], [true, false, expires], [true, true, "invalid"]]) assert.equal(canAcknowledge(visible, active, deadline, now), false);
  assert.equal(canAcknowledge(true, true, expires, now + 1), false);
});
test("background/logout epoch invalidates all older responses", () => {
  const epoch = new RequestEpoch(); const active = epoch.capture(); assert.equal(epoch.current(active), true);
  epoch.advance(); assert.equal(epoch.current(active), false); assert.equal(epoch.current(epoch.capture()), true);
});
test("fallback cannot turn a stored or malicious URL into navigation", () => {
  assert.equal(safeBotUrl("SKM_fixture_bot"), "https://t.me/SKM_fixture_bot");
  for (const value of [null, "", "bad", "//evil.test", "good_bot?start=secret", "good_bot/evil", "javascript:alert(1)"]) assert.equal(safeBotUrl(value), null);
});
test("history prepend retains chronological order and deduplicates cursor overlap", () => {
  assert.deepEqual(mergeHistory([{id:"1"}, {id:"2"}], [{id:"2"}, {id:"3"}]).map(x => x.id), ["1", "2", "3"]);
});
test("launch context nonce is canonical 32-byte base64url and never a timestamp", () => {
  const a = clientNonce(); const b = clientNonce(); assert.match(a, /^[A-Za-z0-9_-]{43}$/); assert.equal(Buffer.from(a, "base64url").length, 32); assert.notEqual(a, b);
});
test("operation UUIDs retain cryptographic entropy on WebViews without randomUUID", () => {
  const original = crypto.randomUUID;
  try { crypto.randomUUID = undefined; const a=operationKey(), b=operationKey(); assert.match(a,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/); assert.notEqual(a,b); }
  finally { crypto.randomUUID = original; }
});
