import { requireTelegramAuthorization } from './auth.mjs';
import { issueCapability, readCapability } from './capabilities.mjs';
import { mac, same, hash } from './crypto.mjs';
import { requireValue, TelegramError, iso } from './config.mjs';
export const conversationView = row => BigInt(row.activity_seq)>BigInt(row.read_through_seq)?'new':BigInt(row.activity_seq)>BigInt(row.answered_through_seq)?'read':'answered';
export function summary(row) {
  return {id:String(row.contact_id),...(row.public_number!=null?{public_number:String(row.public_number),is_test:row.is_test===true}:{}),name:row.name??'',created_at:iso(row.created_at),last_activity_at:iso(row.last_activity_at),status:row.status,view:conversationView(row),
    activity_seq:String(row.activity_seq),read_through_seq:String(row.read_through_seq),answered_through_seq:String(row.answered_through_seq),content_version:String(row.content_version)};
}
function cursor(store,purpose,context,values) {
  const body=Buffer.from(JSON.stringify(values)).toString('base64url');
  return body+'.'+mac(store.env,'telegram-cursor',[purpose,context.installation_id,context.owner_id,body]);
}
function parseCursor(store,purpose,context,value) {
  if (!value) return null;
  requireValue(typeof value==='string' && value.length<=1024);
  const [body,signature,...extra]=value.split('.');
  requireValue(!extra.length && same(signature,mac(store.env,'telegram-cursor',[purpose,context.installation_id,context.owner_id,body])));
  try {return JSON.parse(Buffer.from(body,'base64url').toString('utf8'));} catch {throw new TelegramError('VALIDATION_ERROR',422);}
}
export async function requestRow(tx,id,lock=false) {
  requireValue(typeof id==='string' && /^[1-9]\d{0,18}$/.test(id));
  if(lock)await tx.query('SELECT id FROM contact_requests WHERE id=$1 FOR UPDATE',[id]);
  const row=(await tx.query(`SELECT c.*,to_jsonb(r)->>'public_number' AS public_number,coalesce((to_jsonb(r)->>'is_test')::boolean,false) AS is_test,r.name,r.phone,to_jsonb(r)->>'email' AS email,r.comment,r.status,r.created_at FROM contact_conversations c
    JOIN contact_requests r ON r.id=c.contact_id WHERE c.contact_id=$1 ${lock?'FOR UPDATE OF c':''}`,[id])).rows[0];
  if (!row) throw new TelegramError('NOT_FOUND',404);return row;
}
export async function listRequests(store,context,{view='new',limit=25,cursor:after}={}) {
  requireValue(['new','read','answered'].includes(view) && Number.isInteger(Number(limit)) && Number(limit)>=1 && Number(limit)<=25);
  limit=Number(limit);
  return store.transaction(async tx=>{
    await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ');
    const auth=await requireTelegramAuthorization(store,context,tx);
    const page=parseCursor(store,'requests:'+view,auth,after);
    const counts=(await tx.query(`SELECT count(*) FILTER(WHERE activity_seq>read_through_seq)::integer AS new,
      count(*) FILTER(WHERE activity_seq<=read_through_seq AND activity_seq>answered_through_seq)::integer AS read,
      count(*) FILTER(WHERE activity_seq<=read_through_seq AND activity_seq<=answered_through_seq)::integer AS answered FROM contact_conversations`)).rows[0];
    const predicate={new:'c.activity_seq>c.read_through_seq',read:'c.activity_seq<=c.read_through_seq AND c.activity_seq>c.answered_through_seq',answered:'c.activity_seq<=c.read_through_seq AND c.activity_seq<=c.answered_through_seq'}[view];
    const result=await tx.query(`SELECT c.*,to_jsonb(r)->>'public_number' AS public_number,coalesce((to_jsonb(r)->>'is_test')::boolean,false) AS is_test,r.name,r.status,r.created_at,to_char(c.last_activity_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM contact_conversations c JOIN contact_requests r ON r.id=c.contact_id
      WHERE ${predicate} AND ($1::timestamptz IS NULL OR (c.last_activity_at,c.contact_id)<($1::timestamptz,$2::bigint))
      ORDER BY c.last_activity_at DESC,c.contact_id DESC LIMIT $3`,[page?.[0]??null,page?.[1]??null,limit+1]);
    const rows=result.rows.slice(0,limit),last=rows.at(-1);
    return {items:rows.map(summary),counts,next_cursor:result.rows.length>limit?cursor(store,'requests:'+view,auth,[last.cursor_time,String(last.contact_id)]):null};
  });
}
function message(row) {
  return {id:row.id,direction:row.direction,source:row.source,body:row.body,created_at:iso(row.created_at),state:row.state,provenance:row.provenance};
}
async function history(tx,store,context,id,after,contact) {
  const page=parseCursor(store,'history:'+id,context,after);
  if (page?.[2] === 'original') return {items:[{id:'contact:'+id,direction:'inbound',source:'contact_form',body:contact.comment,created_at:iso(contact.created_at),state:'received',provenance:'contact_form'}],next_cursor:null};
  const result=await tx.query(`SELECT *,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_time FROM contact_messages WHERE contact_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2::timestamptz,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT 26`,[id,page?.[0]??null,page?.[1]??null]);
  const rows=result.rows.slice(0,25),last=rows.at(-1),more=result.rows.length>25;
  const items=rows.reverse().map(message);
  const originalDeferred=!more && items.length===25;
  if (!more && !originalDeferred) items.unshift({id:'contact:'+id,direction:'inbound',source:'contact_form',body:contact.comment,created_at:iso(contact.created_at),state:'received',provenance:'contact_form'});
  return {items,next_cursor:more?cursor(store,'history:'+id,context,[last.cursor_time,last.id,false]):originalDeferred?cursor(store,'history:'+id,context,[null,null,'original']):null};
}
export async function getRequestDetail(store,context,id) {
  return store.transaction(async tx=>{
    const auth=await requireTelegramAuthorization(store,context,tx),row=await requestRow(tx,id,true);
    const expiry=new Date(Math.min(+auth.now+120000,+new Date(auth.auth_expires_at)));
    const receipt=await issueCapability(tx,'view',{id,seq:String(row.activity_seq),session_id:context.session_id,auth_generation:context.auth_generation},expiry);
    return {request:{...summary(row),phone:row.phone,email:row.email,comment:row.comment,reply_available:validRecipient(row.email)},history:await history(tx,store,auth,id,null,row),view_receipt:receipt,view_receipt_expires_at:iso(expiry)};
  });
}
export function validRecipient(value) {
  if (typeof value!=='string' || value.length>254 || /[\r\n\0\s<>(),;:]/.test(value)) return false;
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,63}$/.test(value) && !value.includes('..');
}
export async function getRequestHistory(store,context,id,{cursor:after}={}) {
  return store.transaction(async tx=>{const auth=await requireTelegramAuthorization(store,context,tx);const row=await requestRow(tx,id);return history(tx,store,auth,id,after,row);});
}
export async function acknowledgeRequestView(store,context,id,{view_receipt}) {
  return store.transaction(async tx=>{
    await requireTelegramAuthorization(store,context,tx);
    const receipt=await readCapability(tx,view_receipt,'view',{id,session_id:context.session_id,auth_generation:context.auth_generation});
    await tx.query('UPDATE contact_conversations SET read_through_seq=greatest(read_through_seq,$1) WHERE contact_id=$2',[receipt.seq,id]);
    const row=await requestRow(tx,id);return {id,read_through_seq:String(row.read_through_seq),activity_seq:String(row.activity_seq),view:conversationView(row)};
  });
}
export async function seedConversation(tx,id) {
  await tx.query('INSERT INTO contact_conversations(contact_id) SELECT id FROM contact_requests WHERE id=$1 ON CONFLICT DO NOTHING',[id]);
}
export const bodyHash = body => hash(body);

/** Manual human commands use public numbers; signed capabilities and API ids do not. */
export async function resolvePublicRequestId(store,context,number) {
  requireValue(typeof number==='string' && /^[1-9]\d{0,18}$/.test(number));
  return store.transaction(async tx=>{
    await requireTelegramAuthorization(store,context,tx);
    const row=(await tx.query("SELECT id FROM contact_requests r WHERE public_number=$1 AND NOT coalesce((to_jsonb(r)->>'is_test')::boolean,false)",[number])).rows[0];
    if(!row)throw new TelegramError('NOT_FOUND',404);
    return String(row.id);
  });
}
