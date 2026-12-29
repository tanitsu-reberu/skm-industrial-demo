import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import ts from 'typescript';

const src = await readFile(new URL('../next.config.ts',import.meta.url),'utf8');
const compiled = ts.transpileModule(src,{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText;

function inspect(parent,writable) {
  const seen = [];
  const out = {};
  new Function('require','exports',compiled)(id => {
    assert.equal(id,'node:fs');
    return {
      constants,
      existsSync:name => name === parent || !!parent?.startsWith(name+'/'),
      accessSync(name,mode) {
        seen.push([name,mode]);
        if (!writable) throw new Error('EACCES');
      },
    };
  },out);
  assert.deepEqual(seen,parent ? [[parent,constants.W_OK | constants.X_OK]] : []);
  assert.deepEqual(out.default.images.formats,['image/avif','image/webp']);
  assert.equal(out.default.images.minimumCacheTTL,31536000);
  return out.default.images.maximumDiskCacheSize;
}

test('read-only image cache disables disk writes but preserves optimization and browser TTL',()=>{
  assert.equal(inspect(null,true),undefined);
  for (const path of ['.next','.next/cache','.next/cache/images']) {
    assert.equal(inspect(path,true),undefined);
    assert.equal(inspect(path,false),0);
  }
});
