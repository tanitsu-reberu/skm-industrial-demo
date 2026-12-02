export async function queueSticker(tx,{kind,dedupe,ownerId,chatId,replyTo}) {
  return tx.query(`INSERT INTO telegram_sticker_deliveries(bot_id,chat_id,kind,dedupe_key,reply_to_message_id)
    SELECT c.bot_id,o.chat_id,$1,$2,$3 FROM telegram_config c CROSS JOIN telegram_owner o
    WHERE c.singleton AND o.singleton AND c.enabled AND c.bot_id IS NOT NULL
      AND ($4::bigint IS NULL OR o.user_id=$4) AND ($5::bigint IS NULL OR o.chat_id=$5)
    ON CONFLICT(dedupe_key) DO NOTHING`,[kind,dedupe,replyTo??null,ownerId??null,chatId??null]);
}

export async function deliverStickers(store,api,fence) {
  const jobs=await store.transaction(async tx=>{
    await tx.query(`UPDATE telegram_sticker_deliveries SET state='dead',lease_until=NULL
      WHERE id IN(SELECT id FROM telegram_sticker_deliveries WHERE state NOT IN('sent','dead')
      AND (expires_at<=clock_timestamp() OR attempts>=8) LIMIT 100)`);
    await tx.query(`DELETE FROM telegram_sticker_deliveries WHERE id IN(
      SELECT id FROM telegram_sticker_deliveries WHERE expires_at<clock_timestamp()-interval '7 days' LIMIT 100)`);
    return (await tx.query(`WITH ready AS (
      SELECT j.id FROM telegram_sticker_deliveries j
      JOIN telegram_config c ON c.singleton AND c.enabled AND c.bot_id=j.bot_id
      JOIN telegram_owner o ON o.singleton AND o.chat_id=j.chat_id
      JOIN telegram_sticker_sets s ON s.bot_id=j.bot_id AND s.assets ? j.kind
      WHERE j.expires_at>clock_timestamp() AND j.attempts<8 AND j.next_attempt_at<=clock_timestamp()
      AND (j.state IN('pending','retry_wait') OR (j.state='claimed' AND j.lease_until<=clock_timestamp()))
      ORDER BY j.created_at LIMIT 4 FOR UPDATE OF j SKIP LOCKED)
      UPDATE telegram_sticker_deliveries j SET state='claimed',claim_id=gen_random_uuid(),fence=$1,
      lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1
      FROM ready WHERE j.id=ready.id AND EXISTS(SELECT 1 FROM telegram_worker_state
      WHERE singleton AND fence=$1 AND lease_until>clock_timestamp()) RETURNING j.*`,[fence])).rows;
  });
  for(const job of jobs){
    const asset=(await store.query(`SELECT s.assets->>$1 AS file_id FROM telegram_sticker_sets s
      JOIN telegram_config c ON c.singleton AND c.enabled AND c.bot_id=s.bot_id
      JOIN telegram_owner o ON o.singleton AND o.chat_id=$2
      WHERE s.bot_id=$3 AND EXISTS(SELECT 1 FROM telegram_worker_state
      WHERE singleton AND fence=$4 AND lease_until>clock_timestamp())`,[job.kind,job.chat_id,job.bot_id,fence])).rows[0];
    if(!asset?.file_id)continue;
    try{
      const sent=await api.call('sendSticker',{chat_id:String(job.chat_id),sticker:asset.file_id,protect_content:true,
        ...(job.reply_to_message_id?{reply_parameters:{message_id:Number(job.reply_to_message_id),allow_sending_without_reply:true}}:{})});
      if(!Number.isSafeInteger(sent?.message_id)||sent.message_id<=0)throw new Error('STICKER_NOT_CONFIRMED');
      await store.query(`UPDATE telegram_sticker_deliveries SET state='sent',message_id=$1,lease_until=NULL
        WHERE id=$2 AND claim_id=$3 AND fence=$4 AND EXISTS(SELECT 1 FROM telegram_worker_state
        WHERE singleton AND fence=$4 AND lease_until>clock_timestamp())`,[sent.message_id,job.id,job.claim_id,fence]);
    }catch(error){
      const delay=error.retryAfter??Math.min(900,2**Math.min(job.attempts,8));
      await store.query(`UPDATE telegram_sticker_deliveries SET state=CASE WHEN attempts>=8 THEN 'dead' ELSE 'retry_wait' END,
        next_attempt_at=clock_timestamp()+$1*interval '1 second',lease_until=NULL
        WHERE id=$2 AND claim_id=$3 AND fence=$4`,[delay,job.id,job.claim_id,fence]);
    }
  }
  return jobs.length;
}
