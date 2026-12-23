import { contactNumber } from '../contact-number.mjs';
import { randomUUID } from 'node:crypto';
import { authRows,assertAuthorization,createBotAuthChallenge,assessBotAuthChallenge,logoutTelegram } from './auth.mjs';
import { nominateEnrollment,confirmBotEnrollment } from './setup.mjs';
import { issueCapability,readCapability,rateLimit } from './capabilities.mjs';
import { listRequests,resolvePublicRequestId,getRequestDetail,getRequestHistory,acknowledgeRequestView } from './conversations.mjs';
import { previewReply,confirmReply,cancelReply,getReplyJob } from './replies.mjs';
import { botButton,botSessionButtons,sendPersonal,requestText,publishOwnerStickers } from './bot-views.mjs';
import { TelegramError,enabled } from './config.mjs';
async function contextFor(store,identity) {
  return store.transaction(async tx=>{
    const rows=await authRows(tx);
    if(!rows.owner||String(rows.owner.user_id)!==identity.user_id||String(rows.owner.chat_id)!==identity.chat_id)throw new TelegramError('FORBIDDEN',403);
    return {...assertAuthorization(store,rows,{owner_id:identity.user_id,session_id:rows.state.session_id,auth_generation:String(rows.state.auth_generation),token_generation:String(rows.config.token_generation),binding_generation:String(rows.owner.binding_generation)}),chat_id:identity.chat_id};
  });
}
const safeReply=(api,chat,text,extra={})=>api.call('sendMessage',{chat_id:chat,text,...extra});
export async function handleBotUpdate(store,api,update,{mode='active'}={}) {
  const callback=update.callback_query,message=update.message??callback?.message,from=callback?.from??message?.from;
  if(update.edited_message||update.channel_post||!message||!from||from.is_bot||message.chat?.type!=='private'||message.forward_origin||message.forward_from||message.forward_date||message.sender_chat||message.via_bot) return 'ignored';
  if(!Number.isSafeInteger(from.id)||!Number.isSafeInteger(message.chat.id))return 'ignored';
  const identity={user_id:String(from.id),chat_id:String(message.chat.id),name:[from.first_name,from.last_name].filter(Boolean).join(' '),username:from.username};
  const text=typeof message.text==='string'?message.text:'';
  if(mode==='enrollment_only'){
    if(callback?.data?.startsWith('e_')){await confirmBotEnrollment(store,identity,callback.data.slice(2));await api.call('answerCallbackQuery',{callback_query_id:callback.id,text:'Подтверждено. Завершите настройку на сайте.'});return 'enrolled_candidate';}
    if(text.startsWith('/start b_')){
      const id=await nominateEnrollment(store,identity,text.slice(7).trim());
      await safeReply(api,identity.chat_id,'Подтвердите привязку этого аккаунта, затем подтвердите его на сайте.',{reply_markup:{inline_keyboard:[[{text:'Подтвердить аккаунт',callback_data:'e_'+id}]]}});return 'candidate';
    }return 'ignored';
  }
  const owner=(await store.query('SELECT * FROM telegram_owner WHERE singleton')).rows[0];
  if(!owner||String(owner.user_id)!==identity.user_id||String(owner.chat_id)!==identity.chat_id)return 'ignored';
  await store.transaction(tx=>rateLimit(tx,identity.user_id,'bot_update',60));
  if(!callback&&text==='/logout'){await logoutTelegram(store,{owner_id:identity.user_id});await safeReply(api,identity.chat_id,'Сеанс Telegram завершён.');return 'logout';}
  if(!callback&&text==='/login'){
    const challenge=await createBotAuthChallenge(store,identity);
    if(challenge.kind==='challenge'){
      const sent=await safeReply(api,identity.chat_id,'Ответьте на это сообщение шестизначным кодом действующего аутентификатора в течение 90 секунд. Одна неверная попытка блокирует Telegram на 72 часа.',{reply_markup:{force_reply:true,selective:true}});
      await store.query('UPDATE telegram_auth_challenges SET prompt_id=$1 WHERE id=$2 AND consumed_at IS NULL',[sent.message_id,challenge.id]);
    }else await safeReply(api,identity.chat_id,challenge.kind==='locked'?`Telegram заблокирован до ${challenge.locked_until}`:'Вход временно недоступен.');return 'login';
  }
  if(!callback&&/^\d{6}$/.test(text.trim())){
    const promptId=message.reply_to_message?.message_id ?? (await store.query(
      'SELECT prompt_id FROM telegram_auth_challenges WHERE owner_id=$1 AND chat_id=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp() ORDER BY expires_at DESC LIMIT 1',
      [identity.user_id,identity.chat_id])).rows[0]?.prompt_id;
    if(!promptId){await safeReply(api,identity.chat_id,'Запрос входа истёк. Нажмите /login и введите новый код.');return 'expired_context';}
    const result=await assessBotAuthChallenge(store,{...identity,code:text.trim(),date:message.date,chat_type:'private',reply_to_message_id:promptId});
    for(const id of [message.message_id,promptId])await api.call('deleteMessage',{chat_id:identity.chat_id,message_id:id}).catch(()=>{});
    if(result.kind==='accepted'){
      const context=await contextFor(store,identity);
      await sendPersonal(store,api,context,`Вход подтверждён до ${result.auth_expires_at}`,{reply_markup:{inline_keyboard:[await botSessionButtons(store,context)]}});
    }else await safeReply(api,identity.chat_id,result.kind==='locked'?`Telegram заблокирован до ${result.locked_until}`:'Код не принят. Начните новый /login; это сообщение не подтверждает вход.');return result.kind;
  }
  if(!enabled(store.env))return 'disabled';
  let context;
  try{context=await contextFor(store,identity);}
  catch(error){
    if(!['AUTH_REQUIRED','AUTH_EXPIRED','LOCKED','DISABLED','UNAVAILABLE'].includes(error.code))throw error;
    if(callback)await api.call('answerCallbackQuery',{callback_query_id:callback.id,text:'Сеанс завершён. Откройте /login.'}).catch(()=>{});
    await safeReply(api,identity.chat_id,error.code==='LOCKED'?'Telegram временно заблокирован. /login покажет срок блокировки.':'Сеанс завершён. Нажмите /login и введите текущий код.');
    return 'login_required';
  }
  if(text==='/stickers'){try{const pack=await publishOwnerStickers(store,api,context);await sendPersonal(store,api,context,'Эмодзи СКМ: '+pack.url);}catch(error){if(!String(error.code??'').startsWith('TELEGRAM_')&&error.code!=='UNAVAILABLE')throw error;await sendPersonal(store,api,context,'Не удалось подготовить эмодзи. Повторите /stickers позже.');}return 'stickers';}
  let action,args={};
  if(callback?.data?.startsWith('c_')){
    let c;
    try{c=await store.transaction(tx=>readCapability(tx,callback.data.slice(2),'bot_callback',{session_id:context.session_id,auth_generation:context.auth_generation,owner_id:context.owner_id}));}
    catch(error){
      if(!['FORBIDDEN','EXPIRED','AUTH_REQUIRED','VALIDATION_ERROR'].includes(error.code))throw error;
      await api.call('answerCallbackQuery',{callback_query_id:callback.id,text:'Кнопка устарела. Откройте /requests.'});
      await safeReply(api,identity.chat_id,'Кнопка устарела. Откройте /requests для обновления списка.');
      return 'stale_button';
    }
    action=c.action;args=c.args;await api.call('answerCallbackQuery',{callback_query_id:callback.id});
  }else if(message.reply_to_message?.message_id){
    const compose=(await store.query("SELECT context FROM telegram_capabilities WHERE purpose='bot_compose' AND expires_at>clock_timestamp() AND used_at IS NULL AND context->>'session_id'=$1 AND context->>'prompt_id'=$2",[context.session_id,String(message.reply_to_message.message_id)])).rows[0]?.context;
    if(compose){action='preview';args={id:compose.id,version:compose.version,body:text,key:randomUUID()};}
  }
  if(!action&&!callback){
    const [command,id]=text.trim().split(/\s+/,2);
    const commands={'/requests':'list','/new':'list','/read':'list','/answered':'list','/open':'open','/history':'history','/reply':'compose','/cancel':'cancel','/status':'status'};
    action=commands[command];args={id,view:command==='/read'?'read':command==='/answered'?'answered':'new'};
    if(['/open','/history','/reply'].includes(command))args.id=await resolvePublicRequestId(store,context,id);
  }
  if(action==='logout'){
    await logoutTelegram(store,context);await safeReply(api,identity.chat_id,'Сеанс Telegram завершён.');return 'logout';
  }else if(action==='list'){
    const result=await listRequests(store,context,{view:args.view??'new',cursor:args.cursor});
    const buttons=await Promise.all(result.items.map(item=>botButton(store,context,`${item.public_number?'№'+contactNumber(item.public_number,item.is_test):'Заявка'} ${item.name}`,'open',{id:item.id})));
    if(result.next_cursor)buttons.push(await botButton(store,context,'Далее','list',{view:args.view,cursor:result.next_cursor}));
    await sendPersonal(store,api,context,`Заявки: новые ${result.counts.new}, прочитанные ${result.counts.read}, отвеченные ${result.counts.answered}`,{reply_markup:{inline_keyboard:[...buttons.map(b=>[b]),await botSessionButtons(store,context)]}});
  }else if(action==='open'){
    const detail=await getRequestDetail(store,context,args.id);
    await sendPersonal(store,api,context,requestText(detail),{reply_markup:{inline_keyboard:[[await botButton(store,context,'Ответить','compose',{id:args.id}),await botButton(store,context,'История','history',{id:args.id})],[await botButton(store,context,'Прочитано','read',{id:args.id,view_receipt:detail.view_receipt})]]}});
  }else if(action==='read'){
    try{
      const result=await acknowledgeRequestView(store,context,args.id,{view_receipt:args.view_receipt});
      await sendPersonal(store,api,context,result.view==='new'?'👁 Прочтение сохранено. Есть новые сообщения: откройте заявку ещё раз.':'👁 Прочтение заявки зафиксировано.');
    }catch(error){if(error.code!=='FORBIDDEN')throw error;await sendPersonal(store,api,context,'Кнопка устарела. Откройте /requests, выберите нужную заявку, откройте её и подтвердите прочтение снова.');}
  }else if(action==='history'){
    const result=await getRequestHistory(store,context,args.id,{cursor:args.cursor});
    const buttons=result.next_cursor?[[await botButton(store,context,'Ранее','history',{id:args.id,cursor:result.next_cursor})]]:[];
    await sendPersonal(store,api,context,result.items.map(m=>`${m.direction} · ${m.state}\n${m.body}`).join('\n\n'),{reply_markup:{inline_keyboard:buttons}});
  }else if(action==='compose'){
    const detail=await getRequestDetail(store,context,args.id);
    if(!detail.request.reply_available)throw new TelegramError('VALIDATION_ERROR',422);
    const sent=await sendPersonal(store,api,context,`Ответьте на это сообщение текстом ответа для заявки${detail.request.public_number?` №${contactNumber(detail.request.public_number,detail.request.is_test)}`:''}.`,{reply_markup:{force_reply:true,selective:true}});
    await store.transaction(tx=>issueCapability(tx,'bot_compose',{...context,prompt_id:String(sent.message_id),id:args.id,version:detail.request.content_version},new Date(Math.min(Date.now()+600000,+new Date(context.auth_expires_at)))));
  }else if(action==='preview'){
    const preview=await previewReply(store,context,args.id,{body:args.body,expected_version:args.version,idempotency_key:args.key});
    await sendPersonal(store,api,context,`${preview.duplicate_risk?'ВНИМАНИЕ: возможен повтор ранее принятого письма.\n':''}От: ${preview.from}\nКому: ${preview.to}\n\n${preview.body}`,{reply_markup:{inline_keyboard:[[await botButton(store,context,'Подтвердить отправку','confirm',{id:preview.draft_id,version:preview.expected_version,key:randomUUID()}),await botButton(store,context,'Отменить','cancel',{id:preview.draft_id})]]}});
  }else if(action==='confirm'){
    const job=await confirmReply(store,context,args.id,{expected_version:args.version,idempotency_key:args.key});await safeReply(api,identity.chat_id,`Ответ поставлен в очередь. /status ${job.job_id}`);
  }else if(action==='cancel'){
    const result=await cancelReply(store,context,args.id);await safeReply(api,identity.chat_id,result.result==='cannot_recall'?'Отправка уже допущена; отозвать её нельзя.':result.result);
  }else if(action==='status'){
    const job=await getReplyJob(store,context,args.id);await safeReply(api,identity.chat_id,`Ответ ${job.job_id}: ${job.state}. SMTP-подтверждение не означает доставку получателю.`);
  }else await sendPersonal(store,api,context,'Команды: /requests /new /read /answered /open НОМЕР /history НОМЕР /reply НОМЕР /cancel JOB_UUID /status JOB_UUID /logout',{reply_markup:{inline_keyboard:[await botSessionButtons(store,context)]}});
  return 'handled';
}
