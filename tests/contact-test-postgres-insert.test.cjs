/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test');
const assert=require('node:assert/strict');
const {load}=require('./module-loader.cjs');

test('test registry uses its actual PostgreSQL primary key through the real SQL adapter',async()=>{
  const calls=[];
  const tx={kind:'postgres',async query(sql,args){
    calls.push(sql);
    // PostgreSQL rejects the old generic INSERT ... RETURNING id, just as live did.
    if(/RETURNING id\b/i.test(sql))throw Object.assign(new Error('synthetic undefined column'),{code:'42703'});
    assert.match(sql,/VALUES \(\$1,\$2\) RETURNING contact_id$/);
    assert.deepEqual(args,[25,'[SKM-TECH-CHECK:fixture]']);
    return {rows:[{contact_id:'25'}],rowCount:1,fields:[{name:'contact_id',dataTypeID:20}]};
  }};
  const db=load('lib/db.ts');
  await assert.rejects(db.dbTxRun(tx,'INSERT INTO contact_request_tests (contact_id,marker) VALUES (?,?)',[25,'[SKM-TECH-CHECK:fixture]']),{code:'42703'});
  await load('lib/contact-tests.ts').registerContactTest(tx,25,'[SKM-TECH-CHECK:fixture]');
  assert.equal(calls.length,2);
});
