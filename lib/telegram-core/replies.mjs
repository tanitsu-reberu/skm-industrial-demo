import { randomUUID } from 'node:crypto';
import { requireTelegramAuthorization } from './auth.mjs';
import { rateLimit } from './capabilities.mjs';
import { requestRow,validRecipient } from './conversations.mjs';
import { hash } from './crypto.mjs';
import { requireValue,TelegramError,iso,MAILBOX } from './config.mjs';
export function normalizeReply(body) {
  requireValue(typeof body==='string');const normalized=body.replace(/\r\n?/g,'\n').trim();
  requireValue([...normalized].length>=1 && [...normalized].length<=12000 && Buffer.byteLength(normalized)<=49152 && !normalized.includes('\0'));
  return normalized;
}
const uuid=value=>typeof value==='string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
function version(value){requireValue(typeof value==='string'&&/^\d+$/.test(value));}
export function jobDto(row) {
  return {job_id:row.id,request_id:String(row.original_contact_id),state:row.state,created_at:iso(row.created_at),updated_at:iso(row.updated_at),next_attempt_at:iso(row.next_attempt_at),error_code:row.error_code,smtp_confirmed_at:iso(row.smtp_confirmed_at),cancellable:['draft','queued','retry_wait'].includes(row.state),duplicate_risk:row.duplicate_risk};
}
function previewDto(row) {
  return {draft_id:row.id,request_id:String(row.original_contact_id),from:MAILBOX,reply_to:MAILBOX,to:row.recipient,body:row.body,expected_version:String(row.expected_version),expires_at:iso(row.expires_at),duplicate_risk:row.duplicate_risk,retry_of_job_id:row.retry_of_job_id};
}
export async function previewReply(store,context,id,input) {
  const body=normalizeReply(input.body);version(input.expected_version);requireValue(uuid(input.idempotency_key));
  return store.transaction(async tx=>{
    const auth=await requireTelegramAuthorization(store,context,tx);await rateLimit(tx,context.owner_id,'reply_preview',20);
    const contact=await requestRow(tx,id,true);
    requireValue(String(contact.content_version)===input.expected_version,'VERSION_CONFLICT',409);requireValue(validRecipient(contact.email));
    const recipient=contact.email.trim(),payload=hash(JSON.stringify([id,body,recipient,input.expected_version]));
    const old=(await tx.query('SELECT * FROM contact_reply_jobs WHERE session_id=$1 AND preview_key=$2',[context.session_id,input.idempotency_key])).rows[0];
    if(old){requireValue(old.payload_hash===payload,'IDEMPOTENCY_CONFLICT',409);requireValue(new Date(old.expires_at)>auth.now,'CONFLICT',409);return previewDto(old);}
    const uncertain=(await tx.query("SELECT * FROM contact_reply_jobs WHERE contact_id=$1 AND state IN('uncertain','needs_review') AND recipient=$2 AND body=$3 ORDER BY created_at DESC LIMIT 1",[id,recipient,body])).rows[0];
    const draft=randomUUID(),expiry=new Date(Math.min(+auth.now+600000,+new Date(auth.auth_expires_at)));
    const parent=(await tx.query('SELECT message_id FROM contact_messages WHERE contact_id=$1 AND message_id IS NOT NULL ORDER BY created_at DESC LIMIT 1',[id])).rows[0]?.message_id??`<skm-contact-${id}@service-skm.ru>`;
    const references=(await tx.query('SELECT message_id FROM contact_messages WHERE contact_id=$1 AND message_id IS NOT NULL ORDER BY created_at DESC LIMIT 10',[id])).rows.map(row=>row.message_id).reverse();
    // Retry previews have a separate draft ID but confirm the original logical job/Message-ID.
    const messageId=uncertain?`<skm-retry-preview-${draft}@service-skm.ru>`:`<skm-reply-${draft}@service-skm.ru>`;
    const row=(await tx.query(`INSERT INTO contact_reply_jobs(id,contact_id,original_contact_id,preview_key,payload_hash,body,recipient,expected_version,activity_seq,session_id,auth_generation,state,message_id,parent_message_id,reference_ids,expires_at,duplicate_risk,retry_of_job_id)
      VALUES($1,$2,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11,$12,$13,$14,$15,$16) RETURNING *`,[draft,id,input.idempotency_key,payload,body,recipient,input.expected_version,contact.activity_seq,context.session_id,context.auth_generation,messageId,parent,references,expiry,!!uncertain,uncertain?.id??null])).rows[0];
    return previewDto(row);
  });
}
async function ownedJob(tx,context,id,resolveRetry=false) {
  requireValue(uuid(id));
  const reference=(await tx.query('SELECT contact_id FROM contact_reply_jobs WHERE id=$1',[id])).rows[0];
  if(reference?.contact_id)await tx.query('SELECT id FROM contact_requests WHERE id=$1 FOR UPDATE',[reference.contact_id]);
  const row=(await tx.query('SELECT * FROM contact_reply_jobs WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if (!row) throw new TelegramError('NOT_FOUND',404);
  // An owner may inspect prior jobs during a current authorization; drafts remain bound to their original session.
  if(row.state==='draft'&&row.session_id!==context.session_id) throw new TelegramError('CONFLICT',409);
  if(resolveRetry && row.error_code==='RETRY_PREVIEW_CONSUMED' && row.retry_of_job_id){
    requireValue(row.session_id===context.session_id && String(row.auth_generation)===String(context.auth_generation),'CONFLICT',409);
    const logical=(await tx.query('SELECT * FROM contact_reply_jobs WHERE id=$1 FOR UPDATE',[row.retry_of_job_id])).rows[0];
    requireValue(logical && logical.session_id===context.session_id && String(logical.auth_generation)===String(context.auth_generation),'CONFLICT',409);
    return logical;
  }
  return row;
}
export async function confirmReply(store,context,id,input) {
  version(input.expected_version);requireValue(uuid(input.idempotency_key));
  return store.transaction(async tx=>{
    const auth=await requireTelegramAuthorization(store,context,tx);await rateLimit(tx,context.owner_id,'reply_confirm',20);
    const row=await ownedJob(tx,context,id);
    const same=(await tx.query('SELECT * FROM contact_reply_jobs WHERE session_id=$1 AND confirm_key=$2',[context.session_id,input.idempotency_key])).rows[0];
    if(same){requireValue((same.id===id||same.id===row.retry_of_job_id)&&String(same.expected_version)===input.expected_version,'IDEMPOTENCY_CONFLICT',409);return jobDto(same);}
    requireValue(row.state==='draft' && new Date(row.expires_at)>auth.now && row.session_id===context.session_id,'CONFLICT',409);
    const contact=await requestRow(tx,String(row.contact_id),true);
    requireValue(String(contact.content_version)===input.expected_version && String(row.expected_version)===input.expected_version && row.recipient===contact.email,'VERSION_CONFLICT',409);
    let target=id;
    if(row.retry_of_job_id){
      const original=await ownedJob(tx,context,row.retry_of_job_id);requireValue(['uncertain','needs_review'].includes(original.state),'CONFLICT',409);
      requireValue(original.body===row.body && original.recipient===row.recipient,'CONFLICT',409);
      target=original.id;
      await tx.query("UPDATE contact_reply_jobs SET state='cancelled',error_code='RETRY_PREVIEW_CONSUMED' WHERE id=$1",[id]);
      await tx.query('UPDATE contact_reply_jobs SET session_id=$1,auth_generation=$2,expected_version=$3,activity_seq=$4,expires_at=$5,duplicate_risk=true WHERE id=$6',[context.session_id,context.auth_generation,contact.content_version,contact.activity_seq,row.expires_at,target]);
    }
    const updated=(await tx.query("UPDATE contact_reply_jobs SET state='queued',confirm_key=$1,attempts=0,retry_deadline=clock_timestamp()+interval '24 hours',next_attempt_at=clock_timestamp(),updated_at=clock_timestamp(),claim_id=NULL,lease_until=NULL,error_code=NULL WHERE id=$2 RETURNING *",[input.idempotency_key,target])).rows[0];return jobDto(updated);
  });
}
export async function cancelReply(store,context,id) {
  return store.transaction(async tx=>{
    await requireTelegramAuthorization(store,context,tx);const row=await ownedJob(tx,context,id,true);
    if(['draft','queued','retry_wait'].includes(row.state)){
      const result=(await tx.query("UPDATE contact_reply_jobs SET state='cancelled',updated_at=clock_timestamp() WHERE id=$1 RETURNING *",[row.id])).rows[0];return {result:'cancelled',job:jobDto(result)};
    }
    return {result:['claimed','dispatching','uncertain','needs_review'].includes(row.state)?'cannot_recall':'already_final',job:jobDto(row)};
  });
}
export async function getReplyJob(store,context,id) {
  return store.transaction(async tx=>{await requireTelegramAuthorization(store,context,tx);return jobDto(await ownedJob(tx,context,id,true));});
}
