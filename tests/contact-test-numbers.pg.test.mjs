import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture} from './telegram-fixture.mjs';
import {resolvePublicRequestId,getRequestDetail} from '../lib/telegram-core/conversations.mjs';
import {contactNumber} from '../lib/contact-number.mjs';
import {requestText} from '../lib/telegram-core/bot-views.mjs';

test('real PostgreSQL separates concurrent test/client numbers and keeps cleanup and bot targets safe',async t=>{
 const f=await fixture(t);if(!f)return;
 const client=await f.pool.connect();
 try{
  await client.query('BEGIN');
  for(const name of ['008-contact-public-number.sql','009-contact-test-registry.sql','010-contact-test-numbers.sql'])await client.query(await readFile(new URL('../migrations/'+name,import.meta.url),'utf8'));
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
 const marker='[SKM-TECH-CHECK:isolated-fixture]';
 const insert=async(isTest=false,comment='Fixture')=>(await f.pool.query('INSERT INTO contact_requests(phone,comment,is_test) VALUES($1,$2,$3) RETURNING id,public_number,is_test',['1234567',comment,isTest])).rows[0];
 const technical=await insert(true,marker),ordinary=await insert();
 assert.equal(technical.public_number,'1');assert.equal(ordinary.public_number,'1');
 await f.pool.query('INSERT INTO contact_request_tests(contact_id,marker) VALUES($1,$2)',[technical.id,marker]);
 await assert.rejects(f.pool.query('INSERT INTO contact_request_tests(contact_id,marker) VALUES($1,$2)',[ordinary.id,'[SKM-TECH-CHECK:forged]']),/Only server-created/);
 const concurrent=await Promise.all([insert(true),insert(),insert(true),insert(),insert(true),insert()]);
 for(const kind of [false,true])assert.deepEqual(concurrent.filter(x=>x.is_test===kind).map(x=>Number(x.public_number)).sort(),[2,3,4]);
 assert.equal(await resolvePublicRequestId(f.store,f.context,'1'),String(ordinary.id),'numeric bot command always targets the client, not TEST-1');
 const detail=await getRequestDetail(f.store,f.context,String(technical.id));
 assert.equal(detail.request.is_test,true);assert.match(requestText(detail),/ТЕСТ-1/);
 assert.equal(contactNumber(1,true),'ТЕСТ-1');assert.equal(contactNumber(1,false),'1');
 await assert.rejects(f.pool.query('UPDATE contact_requests SET is_test=false WHERE id=$1',[technical.id]),/immutable/);
 const rollback=await f.pool.connect();
 try{await rollback.query('BEGIN');await rollback.query("INSERT INTO contact_requests(phone,comment,is_test) VALUES('1234567','rollback',true)");await rollback.query('ROLLBACK');}finally{rollback.release();}
 const removed=await f.pool.query(`DELETE FROM contact_requests r WHERE r.is_test AND EXISTS(SELECT 1 FROM contact_request_tests t WHERE t.contact_id=r.id AND left(r.comment,length(t.marker))=t.marker) RETURNING id`);
 assert.deepEqual(removed.rows.map(x=>String(x.id)),[String(technical.id)]);
 assert.equal((await f.pool.query('SELECT count(*)::int n FROM contact_requests WHERE id=$1',[ordinary.id])).rows[0].n,1);
 const next=await insert();assert.equal(next.public_number,'5');
 assert.equal((await f.pool.query('SELECT last_value FROM contact_test_number_counter')).rows[0].last_value,'4');
 await assert.rejects(f.pool.query('UPDATE contact_public_number_counter SET last_value=0'),/backwards/);
});
