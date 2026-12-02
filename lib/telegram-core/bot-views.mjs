import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { ORIGIN,requireValue } from './config.mjs';
import { issueCapability } from './capabilities.mjs';
import { requireTelegramAuthorization } from './auth.mjs';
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
  for(const chunk of splitText(text)){
    const auth=await requireTelegramAuthorization(store,context);
    sent=await api.call('sendMessage',{chat_id:context.chat_id,text:chunk,protect_content:true,...extra});
    if(sent?.message_id)await store.query('INSERT INTO telegram_remote_messages(bot_id,chat_id,message_id,session_id,auth_generation,personal) VALUES($1,$2,$3,$4,$5,true) ON CONFLICT DO NOTHING',[auth.bot_id,context.chat_id,sent.message_id,context.session_id,context.auth_generation]);
  }
  return sent;
}
export function requestText(detail){const r=detail.request;return `📩 ЗАЯВКА №${r.id}\n\nИмя: ${r.name||'Не указано'}\nТелефон: ${r.phone||'Не указан'}\nПочта: ${r.email||'Не указана'}\n\nСообщение:\n${r.comment||'Без комментария'}`;}

export const acceptedStickers=[
 ['01-skm-brand.webp','⚙️','2bb6135311b32fb94cf1a7e00c5481237a6e58d362d4fa5e0f46dbe3ab62981f'],
 ['02-message-new.webp','📩','38a3da0366cb9117d1cb4b59a42c4db738f7329a8b64d5dc49ffae1df1c09f2e'],
 ['03-message-read.webp','👁','ebc5d1ad4e7db970d9157dd373b7632ce2148236c417f5bdd0c25bad5c3eb1a5'],
 ['04-message-answered.webp','✅','f5fd084605ce8bff458162ae113c304993ccb2a57b67d9fd7b9d1906d3536019'],
 ['05-session-open.webp','🔓','d898ce009bc69b6d17838da254c7e5d6dc4fa9cca0f21e4f62089958d13e11ce'],
 ['06-session-closed.webp','🔒','cd3a6e5b2347f0c004279f7e80274196af4a4b84f896f84e4e5abab0eab7c2f3']
];
export function stickerSetName(installation,username){
 requireValue(/^[A-Za-z0-9_]{5,32}$/.test(username));
 const suffix='_by_'+username;
 const name='skm'+installation.replaceAll('-','').slice(0,20)+suffix;
 requireValue(!name.includes('__')&&name.length<=64);return name;
}
export async function publishOwnerStickers(store,api,context,{readAsset=async name=>readFile(fileURLToPath(new URL('../../public/telegram/assets/webp/'+name,import.meta.url)))}={}) {
 const config=(await store.query('SELECT installation_id,bot_username FROM telegram_config WHERE singleton AND verified')).rows[0];
 requireValue(config,'UNAVAILABLE',503);
 const name=stickerSetName(config.installation_id,config.bot_username);
 for(const [file,,expected] of acceptedStickers){const bytes=await readAsset(file);requireValue(createHash('sha256').update(bytes).digest('hex')===expected,'UNAVAILABLE',503);}
 await requireTelegramAuthorization(store,context);
 // Caller invokes only explicit /stickers under the current owner24h session.
 let existing=null;try{existing=await api.call('getStickerSet',{name});}catch(error){if(error.code!=='TELEGRAM_STICKER_SET_NOT_FOUND')throw error;}
 if(!existing){
  await requireTelegramAuthorization(store,context);
  await api.call('createNewStickerSet',{user_id:context.owner_id,name,title:'СКМ — заявки и доступ',sticker_type:'regular',stickers:acceptedStickers.map(([file,emoji])=>({sticker:'https://service-skm.ru/telegram/assets/webp/'+file,format:'static',emoji_list:[emoji]}))});
 }
 const verified=await api.call('getStickerSet',{name});
 requireValue(verified?.name===name&&verified.stickers?.length===acceptedStickers.length,'UNAVAILABLE',503);
 await requireTelegramAuthorization(store,context);
 return {name,url:'https://t.me/addstickers/'+name};
}
