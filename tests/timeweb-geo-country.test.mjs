import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";
import { loadTimewebGeo } from "../scripts/timeweb-geo.mjs";

const asset = new URL("../data/geo/user-country-20261201.mmdb.gz", import.meta.url);
const script = new URL("../scripts/timeweb-geo.mjs", import.meta.url);
const nodeModules = fileURLToPath(new URL("../node_modules", import.meta.url));
const compressedHash = "15cccadd1ff22c097810156bb44d8a4f83eacf48ba0052187786ad6b2c2c48e9";
const unpackedHash = "cf1fc7aeb0087b6453f830362107d9228d73a270c31918fa8b8535989fe9e376";
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
let previousPeers, previousFetch;
before(() => {
  previousPeers = process.env.SKM_TIMEWEB_PROXY_PEERS;
  previousFetch = globalThis.fetch;
  process.env.SKM_TIMEWEB_PROXY_PEERS = "127.0.0.1,::1";
  globalThis.fetch = () => { throw new Error("Geo lookup must not access the network"); };
});
after(() => {
  if (previousPeers === undefined) delete process.env.SKM_TIMEWEB_PROXY_PEERS;
  else process.env.SKM_TIMEWEB_PROXY_PEERS = previousPeers;
  globalThis.fetch = previousFetch;
});

async function fixture(t, data, replacements = []) {
  const root = await mkdtemp(path.join(tmpdir(), "skm-geo-country-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "scripts"));
  await mkdir(path.join(root, "data/geo"), { recursive: true });
  await symlink(nodeModules, path.join(root, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  let code = await readFile(script, "utf8");
  for (const [from, to] of replacements) {
    assert.ok(code.includes(from), "fixture metadata pin must exist in the actual loader");
    code = code.replace(from, to);
  }
  await writeFile(path.join(root, "scripts/timeweb-geo.mjs"), code);
  const file = path.join(root, "data/geo/user-country-20261201.mmdb.gz");
  if (data !== undefined) await writeFile(file, data);
  return { file, load: (await import(pathToFileURL(path.join(root, "scripts/timeweb-geo.mjs")).href)).loadTimewebGeo };
}

test("shipped gzip and actual MMDB match both fixed release pins", async () => {
  const compressed = await readFile(asset);
  assert.equal(compressed.length, 3967845);
  assert.equal(hash(compressed), compressedHash);
  const source = gunzipSync(compressed, { maxOutputLength: 16 * 1024 * 1024 });
  assert.equal(source.length, 7995854);
  assert.equal(hash(source), unpackedHash);
});

test("actual factory accepts only RU IPv4 and IPv6 records without network", async () => {
  const allow = await loadTimewebGeo();
  for (const ip of ["77.88.8.8", "5.255.255.5", "2a02:6b8::feed:0ff"]) {
    assert.equal(allow("127.0.0.1", ip), true, ip);
  }
  for (const ip of ["8.8.8.8", "1.1.1.1", "2001:4860:4860::8888", "2606:4700:4700::1111",
    "10.0.0.1", "127.0.0.1", "::1", "fc00::1", "192.0.2.1", "2001:db8::1"]) {
    assert.equal(allow("127.0.0.1", ip), false, ip);
  }
  assert.equal(allow("::1", "2a02:6b8::feed:0ff"), true);
  assert.equal(allow("::ffff:127.0.0.1", "::ffff:77.88.8.8"), true);
});

test("untrusted peers, spoofed multi-value XFF and malformed input cannot obtain RU", async () => {
  const allow = await loadTimewebGeo();
  assert.equal(allow("203.0.113.1", "77.88.8.8"), false);
  assert.equal(allow.trustedClientIp("203.0.113.1", "77.88.8.8"), null);
  assert.equal(allow.trustedClientIp("127.0.0.1", "77.88.8.8"), "77.88.8.8");
  for (const value of ["77.88.8.8, 8.8.8.8", ["77.88.8.8"], "77.88.8.8:443", "not-an-ip", "", undefined, null]) {
    assert.equal(allow("127.0.0.1", value), false);
    assert.equal(allow.trustedClientIp("127.0.0.1", value), null);
  }
});

test("missing, empty or malformed trusted-peer configuration fails closed", async () => {
  try {
    for (const value of [undefined, "", "bad-peer", "127.0.0.1,", "127.0.0.1,bad-peer"]) {
      if (value === undefined) delete process.env.SKM_TIMEWEB_PROXY_PEERS;
      else process.env.SKM_TIMEWEB_PROXY_PEERS = value;
      await assert.rejects(loadTimewebGeo(), /Configure verified Timeweb ingress peer/);
    }
  } finally { process.env.SKM_TIMEWEB_PROXY_PEERS = "127.0.0.1,::1"; }
});

test("missing local asset fails closed instead of downloading or falling back", async t => {
  const f = await fixture(t);
  await assert.rejects(f.load(), { code: "ENOENT" });
});

test("same-size corrupted gzip is rejected by the compressed hash before decoding", async t => {
  const bytes = await readFile(asset); bytes[100] ^= 1;
  const f = await fixture(t, bytes);
  await assert.rejects(f.load(), /compressed country database checksum/);
});

test("uncompressed hash pin is independently enforced after a valid gzip", async t => {
  const f = await fixture(t, await readFile(asset), [[unpackedHash, "0".repeat(64)]]);
  await assert.rejects(f.load(), /^Error: The country database checksum differs/);
});

test("files larger than 16 MiB fail before allocating/reading the file body", async t => {
  const f = await fixture(t, Buffer.alloc(0));
  await truncate(f.file, 16 * 1024 * 1024 + 1);
  await assert.rejects(f.load(), /country database size/);
});

test("the 16 MiB inflate cap also rejects a self-consistent oversized candidate release", async t => {
  const bomb = Buffer.alloc(16 * 1024 * 1024 + 1);
  const compressed = gzipSync(bomb);
  // Only test-local release metadata changes; actual decoder and its cap remain intact.
  const f = await fixture(t, compressed, [["const compressedBytes = 3967845;", `const compressedBytes = ${compressed.length};`],
    [compressedHash, hash(compressed)], [unpackedHash, hash(bomb)]]);
  await assert.rejects(f.load(), { code: "ERR_BUFFER_TOO_LARGE" });
});

test("a symlink cannot replace the pinned regular asset", { skip: process.platform === "win32" }, async t => {
  const f = await fixture(t);
  await symlink(fileURLToPath(asset), f.file);
  await assert.rejects(f.load(), { code: "ELOOP" });
});
