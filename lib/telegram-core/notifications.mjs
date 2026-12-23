import { contactNumber } from '../contact-number.mjs';
import { authRows,assertAuthorization,requireTelegramAuthorization } from './auth.mjs';
import { sendPersonal,botButton } from './bot-views.mjs';
import { inlineEmojiText,recordInlineEmojiResult } from './inline-emoji.mjs';
export async function dispatchNotification(store,api,event,fence) {
  const payload=await store.transaction(async tx=>{
    const leader=(await tx.query('SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$1 AND lease_until>clock_timestamp()',[fence])).rowCount;
    if(!leader)return null;
    const rows=await authRows(tx);if(!rows.config.enabled||!rows.owner)return null;
    const current=(await tx.query('SELECT * FROM telegram_outbox WHERE id=$1 AND claim_id=$2 AND fence=$3 AND expires_at>clock_timestamp() FOR UPDATE',[event.id,event.claim_id,fence])).rows[0];
    if(!current)return null;
    const display=(await tx.query("SELECT to_jsonb(r)->>'public_number' AS public_number,coalesce((to_jsonb(r)->>'is_test')::boolean,false) AS is_test FROM contact_requests r WHERE id=$1",[current.contact_id])).rows[0];
    if(!display)return null;
    const number=display.public_number ? contactNumber(display.public_number,display.is_test) : null;
    const numberLabel=number?` №${number}`:'';
    const generic=`${current.event_type==='answered'?'✅ ОТВЕТ НА ЗАЯВКУ':'📩 НОВАЯ ЗАЯВКА'}${numberLabel}\n\nПодробности доступны после входа: /login`;
    let context=null;
    if(current.disclosure_session_id===rows.state.session_id && String(current.disclosure_generation)===String(rows.state.auth_generation)){
      try{context={...assertAuthorization(store,rows,{owner_id:String(rows.owner.user_id),session_id:rows.state.session_id,auth_generation:String(rows.state.auth_generation),token_generation:String(rows.config.token_generation),binding_generation:String(rows.owner.binding_generation)}),chat_id:String(rows.owner.chat_id)};}catch{}
    }
    let text=generic;
    if(context){
      const contact=(await tx.query('SELECT name,phone,email,comment FROM contact_requests WHERE id=$1',[current.contact_id])).rows[0];
      const reply=current.reply_job_id?(await tx.query('SELECT body FROM contact_reply_jobs WHERE id=$1',[current.reply_job_id])).rows[0]:current.observed_message_id?(await tx.query("SELECT body FROM contact_messages WHERE id=$1 AND contact_id=$2 AND direction='outbound'",[current.observed_message_id,current.contact_id])).rows[0]:null;
      if(!contact)return null;
      if(current.event_type==='answered'&&!reply){context=null;return {text:generic,generic,context,chat_id:String(rows.owner.chat_id)};}
      text=`${current.event_type==='answered'?'✅ ОТВЕТ НА ЗАЯВКУ':'📩 НОВАЯ ЗАЯВКА'}${numberLabel}\n\nИмя: ${contact.name||'Не указано'}\nТелефон: ${contact.phone||'Не указан'}\nПочта: ${contact.email||'Не указана'}\n\n${current.event_type==='answered'?'Ответ':'Сообщение'}:\n${current.event_type==='answered'?reply.body:(contact.comment||'Без комментария')}`;
    }
    return {text,generic,context,contact_id:String(current.contact_id),chat_id:String(rows.owner.chat_id)};
  });
  if(!payload)return;
  if(payload.context){
    try{await requireTelegramAuthorization(store,payload.context);}catch{payload.context=null;payload.text=payload.generic;}
  }
  if(payload.context)await sendPersonal(store,api,payload.context,payload.text,{reply_markup:{inline_keyboard:[[await botButton(store,payload.context,'Открыть заявку','open',{id:payload.contact_id})]]}});
  else{
    const formatted=await inlineEmojiText(store,payload.generic);
    const response=await api.call('sendMessage',{chat_id:payload.chat_id,...formatted});
    await recordInlineEmojiResult(store,formatted,response);
  }
  await store.query("UPDATE telegram_outbox SET state='done',lease_until=NULL WHERE id=$1 AND claim_id=$2 AND fence=$3 AND EXISTS(SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$3 AND lease_until>clock_timestamp())",[event.id,event.claim_id,fence]);
}
export async function claimNotifications(store,fence) {
  return store.transaction(async tx=>{
    await tx.query(`WITH stale AS(SELECT id FROM telegram_outbox WHERE state='claimed'
      AND (lease_until IS NULL OR lease_until<=clock_timestamp() OR fence IS DISTINCT FROM $1)
      ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED)
      UPDATE telegram_outbox o SET state=CASE WHEN attempts>=10 OR expires_at<=clock_timestamp() THEN 'dead' ELSE 'retry_wait' END,
      next_attempt_at=clock_timestamp(),lease_until=NULL,claim_id=NULL,fence=NULL FROM stale WHERE o.id=stale.id
      AND EXISTS(SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$1 AND lease_until>clock_timestamp())`,[fence]);
    return (await tx.query(`WITH ready AS (
    SELECT id FROM telegram_outbox WHERE state IN('pending','retry_wait') AND expires_at>clock_timestamp()
      AND (next_attempt_at IS NULL OR next_attempt_at<=clock_timestamp()) ORDER BY created_at LIMIT 8 FOR UPDATE SKIP LOCKED)
    UPDATE telegram_outbox o SET state='claimed',claim_id=gen_random_uuid(),fence=$1,lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1
    FROM ready WHERE o.id=ready.id AND EXISTS(SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$1 AND lease_until>clock_timestamp()) RETURNING o.*`,[fence])).rows;
  });
}

export async function queueExpiredPersonalCleanup(store){
 return store.query(`WITH expired AS(
   SELECT bot_id,chat_id,message_id FROM telegram_remote_messages r
   WHERE personal AND NOT cleanup_pending AND (session_id IS DISTINCT FROM(
     SELECT session_id FROM telegram_auth_state WHERE singleton AND expires_at>clock_timestamp() AND NOT time_frozen
       AND (locked_until IS NULL OR locked_until<=clock_timestamp()))
     OR auth_generation IS DISTINCT FROM(SELECT auth_generation FROM telegram_auth_state WHERE singleton))
   ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED)
   UPDATE telegram_remote_messages r SET cleanup_pending=true FROM expired e
   WHERE (r.bot_id,r.chat_id,r.message_id)=(e.bot_id,e.chat_id,e.message_id)`);
}
