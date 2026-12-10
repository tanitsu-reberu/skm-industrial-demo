import test from 'node:test';import assert from 'node:assert/strict';import {randomUUID} from 'node:crypto';
import {fixture as baseFixture} from './telegram-fixture.mjs';
import {getRequestDetail,getRequestHistory,acknowledgeRequestView,listRequests} from '../lib/telegram-core/conversations.mjs';
import {previewReply,confirmReply,cancelReply,getReplyJob} from '../lib/telegram-core/replies.mjs';
import {readFile} from 'node:fs/promises';

test('restricted mail observations quarantine Message-ID collisions and reversed concurrent batches cannot overwrite evidence',async t=>{
 const f=await fixture(t);if(!f)return;
 const role='mail_collision_'+randomUUID().replaceAll('-','');
 const grants=await readFile(new URL('../deploy/skm-site-telegram-mail-grants.sql',import.meta.url),'utf8');
 const installedGrant=grants.match(/^GRANT EXECUTE ON FUNCTION skm_mail_observe.*$/m)[0];
 let a,b,pending;
 await f.pool.query('CREATE ROLE "'+role+'" NOLOGIN');
 try{
  await f.pool.query('GRANT USAGE ON SCHEMA public TO "'+role+'"');
  await f.pool.query(installedGrant.replace('TO skm_site_imap','TO "'+role+'"'));
  assert.equal((await f.pool.query("SELECT has_table_privilege($1,'telegram_config','SELECT') AS permitted",[role])).rows[0].permitted,false);
  const first=await f.contact(),second=await f.contact();
  const message='<collision-'+randomUUID()+'@fixture.invalid>';
  const observe=(client,folder,uid,id,contact,body,digest='digest-first',direction='sent_observed')=>client.query(
   "SELECT skm_mail_observe('i@ooo-skmoscow.ru',$1,1,$2,$3,$4,$5,$6,$7,$8,$9) AS changed",
   [folder,uid,id,digest,direction,contact,body,'<skm-contact-'+contact+'@service-skm.ru>',direction==='inbound'?'inbound':'outbound']);
  a=await f.pool.connect();b=await f.pool.connect();
  async function begin(client){await client.query('BEGIN');await client.query("SET LOCAL statement_timeout='5s'");await client.query('SET LOCAL ROLE "'+role+'"');}
  async function blocked(pid){
   for(let i=0;i<50;i++){
    if((await f.pool.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0]?.wait_event_type==='Lock')return;
    await new Promise(resolve=>setTimeout(resolve,10));
   }
   assert.fail('competing observation did not reach actual PG lock');
  }
  const pid=(await b.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
  await begin(a);await begin(b);
  assert.equal((await observe(a,'Sent-A',1,message,first,'First accepted')).rows[0].changed,true);
  pending=observe(b,'Sent-B',1,message,second,'Conflicting second','digest-second');
  await blocked(pid);await a.query('COMMIT');assert.equal((await pending).rows[0].changed,false);pending=null;await b.query('COMMIT');
  const evidence=(await f.pool.query('SELECT * FROM contact_messages WHERE message_id=$1',[message])).rows[0];
  assert.equal(evidence.contact_id,first);assert.equal(evidence.body,'First accepted');
  assert.deepEqual((await f.pool.query('SELECT classification FROM mailbox_observations WHERE message_id=$1 ORDER BY folder',[message])).rows.map(r=>r.classification),['sent_observed','ambiguous']);
  const untouched=(await f.pool.query('SELECT activity_seq,answered_through_seq,content_version FROM contact_conversations WHERE contact_id=$1',[second])).rows[0];
  assert.deepEqual(untouched,{activity_seq:'1',answered_through_seq:'0',content_version:'1'});
  await begin(a);
  assert.equal((await observe(a,'Sent-A',2,message,first,'First accepted')).rows[0].changed,false);
  assert.equal((await observe(a,'Sent-A',3,message,first,'Changed body','digest-third')).rows[0].changed,false);
  assert.equal((await observe(a,'Sent-A',4,message,first,'First accepted','digest-first','inbound')).rows[0].changed,false);
  await a.query('COMMIT');
  assert.deepEqual((await f.pool.query('SELECT * FROM contact_messages WHERE message_id=$1',[message])).rows[0],evidence);
  assert.deepEqual((await f.pool.query("SELECT classification FROM mailbox_observations WHERE folder='Sent-A' ORDER BY uid")).rows.map(r=>r.classification),['sent_observed','sent_observed','ambiguous','ambiguous']);
  assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM telegram_outbox WHERE observed_message_id=$1',[evidence.id])).rows[0].n,1);
  // Two folders see the same two IDs in reverse order in one transaction each.
  const x='<reverse-x-'+randomUUID()+'@fixture.invalid>',y='<reverse-y-'+randomUUID()+'@fixture.invalid>';
  await begin(a);await begin(b);
  await observe(a,'Reverse-A',1,x,first,'X','digest-x');
  pending=observe(b,'Reverse-B',1,y,second,'Y','digest-y');
  await blocked(pid);await observe(a,'Reverse-A',2,y,second,'Y','digest-y');await a.query('COMMIT');
  assert.equal((await pending).rows[0].changed,false);pending=null;
  assert.equal((await observe(b,'Reverse-B',2,x,first,'X','digest-x')).rows[0].changed,false);await b.query('COMMIT');
  assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM contact_messages WHERE message_id=ANY($1)',[[x,y]])).rows[0].n,2);
  assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM mailbox_observations WHERE folder LIKE 'Reverse-%' AND classification='sent_observed'")).rows[0].n,4);
 }finally{
  if(a){await a.query('ROLLBACK');a.release();}
  if(pending)await pending.catch(()=>{});
  if(b){await b.query('ROLLBACK');b.release();}
  await f.pool.query('DROP OWNED BY "'+role+'"');await f.pool.query('DROP ROLE "'+role+'"');
 }
});
test('25 stored messages plus original comment paginate25+1 and receipt cannot read later inbound',async t=>{
 const f=await fixture(t);if(!f)return;const id=await f.contact();
 for(let i=0;i<25;i++)await f.pool.query("INSERT INTO contact_messages(contact_id,direction,source,body,body_hash,state,provenance) VALUES($1,'inbound','imap_inbound',$2,'synthetic','received','mailbox_observation')",[id,'message'+i]);
 const detail=await getRequestDetail(f.store,f.context,id);assert.equal(detail.history.items.length,25);assert.ok(detail.history.next_cursor);
 const earlier=await getRequestHistory(f.store,f.context,id,{cursor:detail.history.next_cursor});assert.equal(earlier.items.length,1);assert.equal(earlier.items[0].source,'contact_form');assert.equal(earlier.next_cursor,null);
 await f.pool.query('UPDATE contact_conversations SET activity_seq=2,content_version=2 WHERE contact_id=$1',[id]);
 const read=await acknowledgeRequestView(f.store,f.context,id,{view_receipt:detail.view_receipt});assert.equal(read.read_through_seq,'1');assert.equal(read.view,'new');
 const list=await listRequests(f.store,f.context,{view:'new'});assert.equal(list.counts.new,1);assert.equal(list.items[0].content_version,'2');
});
test('reply queue records exact RFC/uncertainty once, never auto-reclaims and deletion redacts admitted evidence',async t=>{
 const f=await fixture(t);if(!f)return;const id=await f.contact();
 const preview=await previewReply(f.store,f.context,id,{body:'Synthetic answer',expected_version:'1',idempotency_key:randomUUID()});
 const key=randomUUID(),job=await confirmReply(f.store,f.context,preview.draft_id,{expected_version:'1',idempotency_key:key});
 assert.equal((await confirmReply(f.store,f.context,preview.draft_id,{expected_version:'1',idempotency_key:key})).job_id,job.job_id);
 const claimed=(await f.pool.query('SELECT * FROM skm_reply_claim()')).rows[0];assert.equal(claimed.id,job.job_id);
 const bytes=Buffer.from('Date: Tue, 1 Dec 2026 12:00:00 +0000\r\n\r\nSynthetic answer\r\n');
 assert.equal((await f.pool.query('SELECT * FROM skm_reply_dispatch($1,NULL,$2)',[claimed.id,bytes])).rowCount,0);
 const bigPayload=Buffer.alloc(66147,65);assert.ok(bigPayload.length>65536);
 const dispatched=(await f.pool.query('SELECT * FROM skm_reply_dispatch($1,$2,$3)',[claimed.id,claimed.claim_id,bytes])).rows[0];assert.deepEqual(dispatched.rfc_bytes,bytes);
 await f.pool.query("SELECT skm_reply_result($1,$2,'uncertain','DATA_UNCERTAIN')",[claimed.id,claimed.claim_id]);assert.equal((await f.pool.query('SELECT * FROM skm_reply_claim()')).rowCount,0);
 await f.pool.query("SELECT skm_reply_result($1,$2,'smtp_confirmed',NULL)",[claimed.id,claimed.claim_id]);
 const version=(await f.pool.query('SELECT content_version FROM contact_conversations WHERE contact_id=$1',[id])).rows[0].content_version;
 assert.equal((await f.pool.query("SELECT skm_reply_result($1,$2,'smtp_confirmed',NULL) AS changed",[claimed.id,claimed.claim_id])).rows[0].changed,false);
 assert.equal((await f.pool.query('SELECT content_version FROM contact_conversations WHERE contact_id=$1',[id])).rows[0].content_version,version);
 assert.equal((await f.pool.query("SELECT count(*)::int AS n FROM telegram_outbox WHERE event_type='answered'")).rows[0].n,1);
 await f.pool.query("UPDATE contact_reply_jobs SET parent_message_id='<client-sensitive@fixture.invalid>',reference_ids=ARRAY['<client-sensitive@fixture.invalid>'] WHERE id=$1",[job.job_id]);
 await f.pool.query("INSERT INTO mailbox_observations(mailbox,folder,uidvalidity,uid,message_id,classification,contact_id) VALUES('i@ooo-skmoscow.ru','INBOX',1,1,'<client-sensitive@fixture.invalid>','inbound',$1)",[id]);
 await f.pool.query('DELETE FROM contact_requests WHERE id=$1',[id]);
 const tombstone=(await f.pool.query('SELECT * FROM contact_reply_jobs WHERE id=$1',[job.job_id])).rows[0];assert.equal(tombstone.contact_id,null);assert.equal(tombstone.body,'');assert.equal(tombstone.recipient,'');assert.equal(tombstone.rfc_bytes,null);assert.equal(tombstone.parent_message_id,'');assert.deepEqual(tombstone.reference_ids,[]);
 assert.equal((await f.pool.query('SELECT message_id FROM mailbox_observations WHERE uid=1')).rows[0].message_id,null);
});
test('optional configuration permission error cannot abort original contact INSERT',async t=>{
 const f=await fixture(t);if(!f)return;const role='tg_insert_'+randomUUID().replaceAll('-','');
 await f.pool.query(`CREATE ROLE "${role}"`);t.after(()=>f.pool.query(`DROP OWNED BY "${role}"; DROP ROLE "${role}"`).catch(()=>{}));
 const client=await f.pool.connect();try{
  await client.query(`GRANT INSERT,SELECT ON contact_requests TO "${role}";GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO "${role}";GRANT SELECT,UPDATE ON contact_public_number_counter TO "${role}"`);
  await client.query(`SET ROLE "${role}"`);const row=(await client.query("INSERT INTO contact_requests(phone,comment) VALUES('+70000000000','synthetic failure injection') RETURNING id")).rows[0];assert.ok(row.id);
 }finally{await client.query('RESET ROLE');client.release();}
 assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM contact_requests')).rows[0].n,1);
});

test('lost retry-confirm reply: status/cancel follow logical send and stale alias cannot mutate newer session',async t=>{
 const f=await fixture(t);if(!f)return;const id=await f.contact();
 const first=await previewReply(f.store,f.context,id,{body:'Retry response',expected_version:'1',idempotency_key:randomUUID()});
 const original=await confirmReply(f.store,f.context,first.draft_id,{expected_version:'1',idempotency_key:randomUUID()});
 await f.pool.query("UPDATE contact_reply_jobs SET state='uncertain',error_code='DATA_UNCERTAIN' WHERE id=$1",[original.job_id]);
 const retry=await previewReply(f.store,f.context,id,{body:'Retry response',expected_version:'1',idempotency_key:randomUUID()});
 await confirmReply(f.store,f.context,retry.draft_id,{expected_version:'1',idempotency_key:randomUUID()});
 assert.equal((await getReplyJob(f.store,f.context,retry.draft_id)).job_id,original.job_id);
 const cancelled=await cancelReply(f.store,f.context,retry.draft_id);assert.equal(cancelled.result,'cancelled');assert.equal(cancelled.job.job_id,original.job_id);assert.equal(cancelled.job.state,'cancelled');
 await f.pool.query("UPDATE contact_reply_jobs SET state='dispatching' WHERE id=$1",[original.job_id]);
 const inflight=await cancelReply(f.store,f.context,retry.draft_id);assert.equal(inflight.result,'cannot_recall');assert.equal(inflight.job.job_id,original.job_id);
 const newer={...f.context,session_id:randomUUID(),auth_generation:'2'};
 await f.pool.query("UPDATE telegram_auth_state SET session_id=$1,auth_generation=2",[newer.session_id]);
 await f.pool.query("UPDATE contact_reply_jobs SET state='queued',session_id=$1,auth_generation=2 WHERE id=$2",[newer.session_id,original.job_id]);
 await assert.rejects(cancelReply(f.store,newer,retry.draft_id),{code:'CONFLICT'});
 assert.equal((await getReplyJob(f.store,newer,original.job_id)).state,'queued');
});

test('least-privilege maintenance executes bounded cleanup but cannot read encrypted credential/lock tables',async t=>{
 const f=await fixture(t);if(!f)return;
 const role='tg_maintenance_'+randomUUID().replaceAll('-','');await f.pool.query(`CREATE ROLE "${role}"`);
 const client=await f.pool.connect();try{
  await client.query(`GRANT EXECUTE ON FUNCTION skm_telegram_cleanup(BOOLEAN,INTEGER) TO "${role}"`);
  await client.query("INSERT INTO telegram_capabilities(token_hash,purpose,context,expires_at) VALUES('expired','synthetic','{}',clock_timestamp()-interval '2 days')");
  await client.query(`SET ROLE "${role}"`);
  await assert.rejects(client.query('SELECT skm_telegram_cleanup(false,NULL)'),{code:'P0001'});
  const result=(await client.query('SELECT skm_telegram_cleanup(true,1000) AS counts')).rows[0].counts;assert.equal(result.telegram_capabilities,1);
  await assert.rejects(client.query('SELECT envelope FROM telegram_config'),{code:'42501'});
  await assert.rejects(client.query('SELECT locked_until FROM telegram_auth_state'),{code:'42501'});
 }finally{await client.query('RESET ROLE');await client.query(`DROP OWNED BY "${role}";DROP ROLE "${role}"`);client.release();}
});

test('exhausted predispatch lease becomes terminal instead of permanent retry indicator',async t=>{
 const f=await fixture(t);if(!f)return;const id=await f.contact();
 const preview=await previewReply(f.store,f.context,id,{body:'Synthetic exhausted',expected_version:'1',idempotency_key:randomUUID()});
 const job=await confirmReply(f.store,f.context,preview.draft_id,{expected_version:'1',idempotency_key:randomUUID()});
 await f.pool.query("UPDATE contact_reply_jobs SET state='claimed',claim_id=gen_random_uuid(),attempts=8,lease_until=clock_timestamp()-interval '1 second' WHERE id=$1",[job.job_id]);
 await f.pool.query('SELECT * FROM skm_reply_claim()');assert.equal((await getReplyJob(f.store,f.context,job.job_id)).state,'failed');
});

test('microsecond list/history keysets preserve every row inside the same millisecond',async t=>{
 const f=await fixture(t);if(!f)return;const first=await f.contact(),second=await f.contact();
 await f.pool.query("UPDATE contact_conversations SET last_activity_at=CASE WHEN contact_id=$1 THEN '2026-12-01T12:00:00.123900Z'::timestamptz ELSE '2026-12-01T12:00:00.123800Z'::timestamptz END",[first]);
 const page1=await listRequests(f.store,f.context,{view:'new',limit:1});const page2=await listRequests(f.store,f.context,{view:'new',limit:1,cursor:page1.next_cursor});assert.deepEqual([page1.items[0].id,page2.items[0].id],[first,second]);
 for(let i=0;i<26;i++)await f.pool.query("INSERT INTO contact_messages(contact_id,direction,source,body,body_hash,state,provenance,created_at) VALUES($1,'inbound','imap_inbound',$2,'synthetic','received','mailbox_observation','2026-12-01T12:00:00.123000Z'::timestamptz+$3*interval '1 microsecond')",[first,'history'+i,i]);
 const detail=await getRequestDetail(f.store,f.context,first);const older=await getRequestHistory(f.store,f.context,first,{cursor:detail.history.next_cursor});
 const ids=[...detail.history.items,...older.items].filter(m=>m.source!=='contact_form').map(m=>m.id);assert.equal(ids.length,26);assert.equal(new Set(ids).size,26);
});

test('DELETE and actual SMTP dispatch/result functions share contact-first lock order',async t=>{
 for(const phase of ['dispatch','result']){
  const f=await fixture(t);if(!f)return;const id=await f.contact();
  const preview=await previewReply(f.store,f.context,id,{body:'Synthetic race',expected_version:'1',idempotency_key:randomUUID()});
  const job=await confirmReply(f.store,f.context,preview.draft_id,{expected_version:'1',idempotency_key:randomUUID()});const claimed=(await f.pool.query('SELECT * FROM skm_reply_claim()')).rows[0];
  if(phase==='result')await f.pool.query('SELECT * FROM skm_reply_dispatch($1,$2,$3)',[job.job_id,claimed.claim_id,Buffer.from('synthetic admitted bytes')]);
  const deleter=await f.pool.connect(),ack=await f.pool.connect();
  try{
   const pid=(await ack.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
   await deleter.query('BEGIN');await deleter.query("SET LOCAL deadlock_timeout='100ms';SET LOCAL statement_timeout='3s'");await deleter.query('SELECT id FROM contact_requests WHERE id=$1 FOR UPDATE',[id]);
   await ack.query('BEGIN');await ack.query("SET LOCAL deadlock_timeout='100ms';SET LOCAL statement_timeout='3s'");
   const running=phase==='dispatch'?ack.query('SELECT * FROM skm_reply_dispatch($1,$2,$3)',[job.job_id,claimed.claim_id,Buffer.from('synthetic bytes')]):ack.query("SELECT skm_reply_result($1,$2,'smtp_confirmed',NULL)",[job.job_id,claimed.claim_id]);
   // Observe the actual function waiting on the DELETE-held contact, without prelocking its old job order.
   let blocked=false;for(let n=0;n<40;n++){
    const status=(await f.pool.query('SELECT wait_event_type FROM pg_stat_activity WHERE pid=$1',[pid])).rows[0];if(status?.wait_event_type==='Lock'){blocked=true;break;}await new Promise(resolve=>setTimeout(resolve,5));
   }assert.equal(blocked,true);
   await deleter.query('DELETE FROM contact_requests WHERE id=$1',[id]);await deleter.query('COMMIT');await running;await ack.query('COMMIT');
   const after=(await f.pool.query('SELECT body,recipient,state,contact_id FROM contact_reply_jobs WHERE id=$1',[job.job_id])).rows[0];assert.equal(after.contact_id,null);assert.equal(after.body,'');assert.equal(after.recipient,'');assert.equal(after.state,phase==='result'?'smtp_confirmed':'cancelled');
  }finally{await deleter.query('ROLLBACK').catch(()=>{});await ack.query('ROLLBACK').catch(()=>{});deleter.release();ack.release();}
 }
});

test('explicit retry of old uncertain job uses its fresh deadline for transient results and preserves logical bytes',async t=>{
 const f=await fixture(t);if(!f)return;const id=await f.contact(),body='Synthetic old uncertainty retry';
 const first=await previewReply(f.store,f.context,id,{body,expected_version:'1',idempotency_key:randomUUID()});
 const original=await confirmReply(f.store,f.context,first.draft_id,{expected_version:'1',idempotency_key:randomUUID()});
 const initialClaim=(await f.pool.query('SELECT * FROM skm_reply_claim()')).rows[0];const raw=Buffer.from('Synthetic stable Date and RFC payload');
 await f.pool.query('SELECT * FROM skm_reply_dispatch($1,$2,$3)',[original.job_id,initialClaim.claim_id,raw]);
 await f.pool.query("SELECT skm_reply_result($1,$2,'uncertain','DATA_UNCERTAIN')",[original.job_id,initialClaim.claim_id]);
 await f.pool.query("UPDATE contact_reply_jobs SET created_at=clock_timestamp()-interval '2 days',attempts=8 WHERE id=$1",[original.job_id]);
 const old=(await f.pool.query('SELECT message_id,rfc_bytes FROM contact_reply_jobs WHERE id=$1',[original.job_id])).rows[0];
 const retry=await previewReply(f.store,f.context,id,{body,expected_version:'1',idempotency_key:randomUUID()});assert.equal(retry.duplicate_risk,true);
 const confirmed=await confirmReply(f.store,f.context,retry.draft_id,{expected_version:'1',idempotency_key:randomUUID()});assert.equal(confirmed.job_id,original.job_id);
 const claim=(await f.pool.query('SELECT * FROM skm_reply_claim()')).rows[0];assert.equal(claim.attempts,1);
 await f.pool.query('SELECT * FROM skm_reply_dispatch($1,$2,$3)',[claim.id,claim.claim_id,Buffer.from('Do not replace admitted RFC')]);
 await f.pool.query("SELECT skm_reply_result($1,$2,'retry_wait','CONNECT_FAILED')",[claim.id,claim.claim_id]);
 const fresh=(await f.pool.query('SELECT * FROM contact_reply_jobs WHERE id=$1',[claim.id])).rows[0];assert.equal(fresh.state,'retry_wait');assert.ok(new Date(fresh.retry_deadline)>new Date());assert.equal(fresh.message_id,old.message_id);assert.deepEqual(fresh.rfc_bytes,old.rfc_bytes);
 await f.pool.query('UPDATE contact_reply_jobs SET next_attempt_at=clock_timestamp() WHERE id=$1',[claim.id]);
 const second=(await f.pool.query('SELECT * FROM skm_reply_claim()')).rows[0];await f.pool.query('SELECT * FROM skm_reply_dispatch($1,$2,$3)',[second.id,second.claim_id,raw]);
 await f.pool.query("UPDATE contact_reply_jobs SET retry_deadline=clock_timestamp()-interval '1 second' WHERE id=$1",[second.id]);
 await f.pool.query("SELECT skm_reply_result($1,$2,'retry_wait','CONNECT_FAILED')",[second.id,second.claim_id]);assert.equal((await getReplyJob(f.store,f.context,second.id)).state,'failed');
});

async function fixture(t,options) {
 const f=await baseFixture(t,options);
 if(f)await f.pool.query(await readFile(new URL('../migrations/008-contact-public-number.sql',import.meta.url),'utf8'));
 return f;
}

test('public numbers are transactional, concurrent, immutable and do not reuse deleted or rolled-back identities',async t=>{
 const f=await fixture(t);if(!f)return;
 await f.pool.query("SELECT setval(pg_get_serial_sequence('contact_requests','id'),22,true)");
 const first=await f.contact();assert.equal(String(first),'23');
 assert.equal((await f.pool.query('SELECT public_number FROM contact_requests WHERE id=$1',[first])).rows[0].public_number,'1');
 const c=await f.pool.connect();try{await c.query('BEGIN');await c.query("INSERT INTO contact_requests(name,phone,comment) VALUES('rolled','1234567','fixture')");await c.query('ROLLBACK');}finally{c.release();}
 assert.equal((await f.pool.query('SELECT last_value FROM contact_public_number_counter')).rows[0].last_value,'1');
 const ids=await Promise.all(Array.from({length:20},()=>f.contact()));
 const numbers=(await f.pool.query('SELECT public_number FROM contact_requests ORDER BY public_number')).rows.map(r=>Number(r.public_number));assert.deepEqual(numbers,Array.from({length:21},(_,i)=>i+1));
 assert.equal(new Set(ids.map(String)).size,20);
 await assert.rejects(f.pool.query('UPDATE contact_requests SET public_number=99 WHERE id=$1',[first]),/immutable/);
 await assert.rejects(f.pool.query('INSERT INTO contact_requests(name,phone,comment,public_number) VALUES(\'forge\',\'1234567\',\'fixture\',1)'),/allocated/);
 await f.pool.query('DELETE FROM contact_requests WHERE public_number=21');
 const next=await f.contact();assert.equal((await f.pool.query('SELECT public_number FROM contact_requests WHERE id=$1',[next])).rows[0].public_number,'22');
 await assert.rejects(f.pool.query('UPDATE contact_public_number_counter SET last_value=0'),/backwards/);
 const summary=await listRequests(f.store,f.context);assert(summary.items.some(r=>r.id===String(first)&&r.public_number==='1'));
 // A historical signed/internal reference to a deleted row must not resolve to a new public-number match.
 await f.pool.query('DELETE FROM contact_requests WHERE id=$1',[first]);await assert.rejects(getRequestDetail(f.store,f.context,String(first)),{code:'NOT_FOUND'});
});

test('migration008 backfills by chronology under non-superuser owner; mail status role cannot touch counter',async t=>{
 const f=await baseFixture(t);if(!f)return;
 const owner='contact_owner_'+randomUUID().replaceAll('-',''),mail='contact_mail_'+randomUUID().replaceAll('-','');
 await f.pool.query('CREATE ROLE "'+owner+'" NOLOGIN NOSUPERUSER');await f.pool.query('CREATE ROLE "'+mail+'" NOLOGIN NOSUPERUSER');
 try{
  await f.pool.query("INSERT INTO contact_requests(id,name,phone,comment,created_at) VALUES(50,'Later','1234567','fixture','2026-12-12'),(23,'First','1234567','fixture','2026-12-10')");
  await f.pool.query('ALTER TABLE contact_requests ADD COLUMN mail_status TEXT');
  await f.pool.query('ALTER TABLE contact_requests OWNER TO "'+owner+'"');await f.pool.query('GRANT USAGE,CREATE ON SCHEMA public TO "'+owner+'"');
  const client=await f.pool.connect();try{
   await client.query('BEGIN');await client.query('SET LOCAL ROLE "'+owner+'"');await client.query(await readFile(new URL('../migrations/008-contact-public-number.sql',import.meta.url),'utf8'));await client.query('COMMIT');
   const mapping=(await client.query('SELECT id,public_number FROM contact_requests ORDER BY id')).rows;assert.deepEqual(mapping.map(r=>[r.id,r.public_number]),[['23','1'],['50','2']]);
   assert.equal((await client.query("SELECT pg_get_userbyid(relowner) AS owner FROM pg_class WHERE oid='contact_public_number_counter'::regclass")).rows[0].owner,owner);
   await client.query('BEGIN');await client.query('SET LOCAL ROLE "'+owner+'"');await client.query("INSERT INTO contact_requests(name,phone,comment) VALUES('Owner insert','1234567','fixture')");await client.query('COMMIT');
   await client.query('GRANT USAGE ON SCHEMA public TO "'+mail+'"');await client.query('GRANT SELECT(id,public_number),UPDATE(mail_status) ON contact_requests TO "'+mail+'"');
   await client.query('BEGIN');await client.query('SET LOCAL ROLE "'+mail+'"');await client.query("UPDATE contact_requests SET mail_status='sent' WHERE id=23");assert.equal((await client.query('SELECT public_number FROM contact_requests WHERE id=23')).rows[0].public_number,'1');await client.query('COMMIT');
   assert.equal((await client.query("SELECT has_table_privilege($1,'contact_public_number_counter','UPDATE') AS allowed",[mail])).rows[0].allowed,false);
  }finally{client.release();}
 }finally{
  // Reassign only objects created in this disposable fixture DB, then remove role grants.
  await f.pool.query('REASSIGN OWNED BY "'+owner+'" TO CURRENT_USER');await f.pool.query('DROP OWNED BY "'+owner+'"');await f.pool.query('DROP OWNED BY "'+mail+'"');await f.pool.query('DROP ROLE "'+owner+'"');await f.pool.query('DROP ROLE "'+mail+'"');
 }
});
