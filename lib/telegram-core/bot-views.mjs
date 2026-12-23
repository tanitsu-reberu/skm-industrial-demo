import { contactNumber } from '../contact-number.mjs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ORIGIN,requireValue } from './config.mjs';
import { issueCapability } from './capabilities.mjs';
import { authRows,assertAuthorization,requireTelegramAuthorization } from './auth.mjs';
import { inlineEmojiText,recordInlineEmojiResult } from './inline-emoji.mjs';
export function splitText(value,max=3500) {
  const chars=[...String(value)];const chunks=[];
  for(let i=0;i<chars.length;i+=max)chunks.push(chars.slice(i,i+max).join(''));
  return chunks.length?chunks:[''];
}
export async function botButton(store,context,text,action,args={}) {
  const token=await store.transaction(async tx=>{
    const auth=await requireTelegramAuthorization(store,context,tx);
    const expires=+new Date(auth.auth_expires_at);
    return issueCapability(tx,'bot_callback',{...context,action,args},new Date(action==='logout'?expires:Math.min(expires,+auth.now+600000)));
  });
  return {text,callback_data:'c_'+token};
}
export async function botSessionButtons(store,context) {
  return [{text:'Открыть заявки',web_app:{url:ORIGIN+'/telegram'}},await botButton(store,context,'Выйти','logout')];
}
export async function sendPersonal(store,api,context,text,extra={}) {
  let sent;
  for(const [index,chunk] of splitText(text).entries()){
    const auth=await requireTelegramAuthorization(store,context);
    const formatted=index===0?await inlineEmojiText(store,chunk):{text:chunk};
    sent=await api.call('sendMessage',{chat_id:context.chat_id,...formatted,protect_content:true,...extra});
    await recordInlineEmojiResult(store,formatted,sent);
    if(sent?.message_id)await store.query('INSERT INTO telegram_remote_messages(bot_id,chat_id,message_id,session_id,auth_generation,personal) VALUES($1,$2,$3,$4,$5,true) ON CONFLICT DO NOTHING',[auth.bot_id,context.chat_id,sent.message_id,context.session_id,context.auth_generation]);
  }
  return sent;
}
export function requestText(detail){const r=detail.request;return `📩 ЗАЯВКА${r.public_number?` №${contactNumber(r.public_number,r.is_test)}`:''}\n\nИмя: ${r.name||'Не указано'}\nТелефон: ${r.phone||'Не указан'}\nПочта: ${r.email||'Не указана'}\n\nСообщение:\n${r.comment||'Без комментария'}`;}

export const acceptedStickers=[
  [
    "01-skm-brand.tgs",
    "⚙️",
    "a47f42a00a5979a0ca44ca62000d8cdb8cd51ff0823c6e7396a3a9a8cdd8f8ba"
  ],
  [
    "02-message-new.tgs",
    "📩",
    "0a05c3b5d258a31c9bd0b926a3a02ce3f01b6d21a7ef315d72d679d043c7733e"
  ],
  [
    "03-message-read.tgs",
    "👁",
    "14b48ca4b10d2849af215cd4e8e1819508c41415e5c2b5ce545d086cccbcc28f"
  ],
  [
    "04-message-answered.tgs",
    "✅",
    "a55b7921dc23b53a06c6f61595e202bf829d15939199437b400885e9c7d3c5c5"
  ],
  [
    "05-session-open.tgs",
    "🔓",
    "e8a82391ca83e74a1329b3898532b1a1392fbe7d93d339fca54dab05ed038489"
  ],
  [
    "06-session-closed.tgs",
    "🔒",
    "d051895e77a836f1667734d4da4620b785e99e1b91d6345473e75a5011b33c53"
  ]
];
export function stickerSetName(installation,username){
 requireValue(/^[A-Za-z0-9_]{5,32}$/.test(username));
 const suffix='_by_'+username;
 const name='skmemoji'+installation.replaceAll('-','').slice(0,20)+suffix;
 requireValue(!name.includes('__')&&name.length<=64);return name;
}
export async function publishOwnerStickers(store,api,context,{readAsset=async name=>readFile(fileURLToPath(new URL('../../public/telegram/assets/tgs/'+name,import.meta.url)))}={}) {
 const config=(await store.query('SELECT installation_id,bot_username FROM telegram_config WHERE singleton AND verified')).rows[0];
 requireValue(config,'UNAVAILABLE',503);
 const name=stickerSetName(config.installation_id,config.bot_username);
 const files=[];
 for(const [index,[file,,expected]] of acceptedStickers.entries()){const bytes=await readAsset(file);requireValue(createHash('sha256').update(bytes).digest('hex')===expected,'UNAVAILABLE',503);files.push({name:'sticker'+index,filename:file,bytes});}
 await requireTelegramAuthorization(store,context);
 // Caller invokes only explicit /stickers under the current owner24h session.
 let existing=null;try{existing=await api.call('getStickerSet',{name});}catch(error){if(error.code!=='TELEGRAM_STICKER_SET_NOT_FOUND')throw error;}
 if(!existing){
  await requireTelegramAuthorization(store,context);
  await api.call('createNewStickerSet',{user_id:context.owner_id,name,title:'СКМ — анимированные эмодзи',sticker_type:'custom_emoji',stickers:acceptedStickers.map(([,emoji],index)=>({sticker:'attach://sticker'+index,format:'animated',emoji_list:[emoji]}))},{files});
 }
 const verified=await api.call('getStickerSet',{name});
 requireValue(verified?.name===name&&verified.sticker_type==='custom_emoji'&&verified.stickers?.length===acceptedStickers.length&&verified.stickers.every(item=>item.is_animated===true&&typeof item.file_id==='string'&&item.file_id.length<=512&&/^\d{1,32}$/.test(item.custom_emoji_id??'')&&typeof item.emoji==='string'&&item.emoji.length<=16),'UNAVAILABLE',503);
 await requireTelegramAuthorization(store,context);
 await store.query('INSERT INTO telegram_sticker_sets(bot_id,name,assets) VALUES($1,$2,$3) ON CONFLICT(bot_id) DO UPDATE SET name=excluded.name,assets=excluded.assets,verified_at=clock_timestamp()',[context.bot_id??(await requireTelegramAuthorization(store,context)).bot_id,name,Object.fromEntries(['brand','new','read','answered','open','closed'].map((kind,index)=>[kind,{file_id:verified.stickers[index].file_id,custom_emoji_id:verified.stickers[index].custom_emoji_id,emoji:verified.stickers[index].emoji}]))]);
 return {name,url:'https://t.me/addemoji/'+name};
}

const stickerAttempts=new WeakMap();
const commandMenus=new WeakMap();
export const ownerCommands=[['login','Войти на 24 часа'],['help','Помощь'],['requests','Все заявки'],['new','Новые заявки'],
 ['read','Прочитанные'],['answered','Отвеченные'],['open','Открыть заявку: /open номер'],['history','Переписка: /history номер'],
 ['reply','Ответить: /reply номер'],['status','Статус ответа: /status JOB_ID'],['cancel','Отменить черновик: /cancel JOB_ID'],
 ['logout','Завершить сеанс'],['stickers','Анимированные эмодзи СКМ']].map(([command,description])=>({command,description}));
export async function ensureOwnerCommandMenu(store,api) {
 try{
  const context=await store.transaction(async tx=>{
   const rows=await authRows(tx);
   return {...assertAuthorization(store,rows,{owner_id:String(rows.owner?.user_id),session_id:rows.state.session_id,
    auth_generation:String(rows.state.auth_generation),token_generation:String(rows.config.token_generation),binding_generation:String(rows.owner?.binding_generation)}),chat_id:String(rows.owner.chat_id)};
  });
  const key=[context.bot_id,context.chat_id,context.token_generation].join(':'),prior=commandMenus.get(store);
  if(prior?.key===key&&(prior.ready||prior.retryAt>Date.now()))return !!prior.ready;
  commandMenus.set(store,{key,ready:false,retryAt:Date.now()+60000});
  const scope={type:'chat',chat_id:context.chat_id};
  requireValue(await api.call('setMyCommands',{scope,commands:ownerCommands})===true,'UNAVAILABLE',503);
  await requireTelegramAuthorization(store,context);
  requireValue(await api.call('setChatMenuButton',{chat_id:context.chat_id,menu_button:{type:'commands'}})===true,'UNAVAILABLE',503);
  const verified=await api.call('getMyCommands',{scope});
  requireValue(Array.isArray(verified)&&verified.length===ownerCommands.length&&verified.every((item,i)=>item.command===ownerCommands[i].command),'UNAVAILABLE',503);
  commandMenus.set(store,{key,ready:true,retryAt:0});return true;
 }catch(error){if(error.code==='TELEGRAM_TOKEN_INVALID')throw error;return false;}
}
export async function maybePublishOwnerStickers(store,api) {
 // Resolve the exact expected name in code; never infer readiness from any old set.
 const config=(await store.query('SELECT bot_id,installation_id,bot_username FROM telegram_config WHERE singleton')).rows[0];
 if(!config?.bot_id||!config.bot_username)return false;
 const name=stickerSetName(config.installation_id,config.bot_username);
 if((await store.query('SELECT 1 FROM telegram_sticker_sets WHERE bot_id=$1 AND name=$2',[config.bot_id,name])).rowCount)return true;
 if((stickerAttempts.get(store)??0)>Date.now()-60000)return false;
 try{
  const context=await store.transaction(async tx=>{
   const rows=await authRows(tx);
   return {...assertAuthorization(store,rows,{owner_id:String(rows.owner?.user_id),session_id:rows.state.session_id,
    auth_generation:String(rows.state.auth_generation),token_generation:String(rows.config.token_generation),binding_generation:String(rows.owner?.binding_generation)}),chat_id:String(rows.owner.chat_id)};
  });
  stickerAttempts.set(store,Date.now());
  await publishOwnerStickers(store,api,context);
  return true;
 }catch(error){if(error.code==='TELEGRAM_TOKEN_INVALID')throw error;return false;}
}
