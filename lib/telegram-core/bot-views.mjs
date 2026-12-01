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
export function requestText(detail){const r=detail.request;return `Заявка #${r.id}\n${r.name}\n${r.phone}\n${r.email??'Email не указан'}\n\n${r.comment}`;}

export const acceptedStickers=[
 ['01-skm-brand.png','⚙️','8e88a36f4ac827c9726adcbe394ff3dbad4b6d0ec94f5f400c619bea12f9f90f'],
 ['02-message-new.png','📩','3c8d7e417432d02701afcd176b01652f5daf75b8681bafeee235a03e444671a6'],
 ['03-message-read.png','👁','b5c0ee3dfa0e6d3b3a34b5d68dd66453302a3014d492a93036a08037b9d05bee'],
 ['04-message-answered.png','✅','9165bc623c7cc091285c10e5384d0425f6323ecfa145b2ac5ed02d55fbcb2c93'],
 ['05-session-open.png','🔓','5090bf14b608c8ea2ac0b1b466126ee0a47669c40ab740ce486d04f6bbfb9121'],
 ['06-session-closed.png','🔒','855d7688dd7ecd09b1495e21f59186503ede5e57b4c5538a57192c76ad19aa6d']
];
export function stickerSetName(installation,username){
 requireValue(/^[A-Za-z0-9_]{5,32}$/.test(username));
 const suffix='_by_'+username;
 const name='skm'+installation.replaceAll('-','').slice(0,20)+suffix;
 requireValue(!name.includes('__')&&name.length<=64);return name;
}
export async function publishOwnerStickers(store,api,context,{readAsset=async name=>readFile(fileURLToPath(new URL('../../public/telegram/assets/png/'+name,import.meta.url)))}={}) {
 const config=(await store.query('SELECT installation_id,bot_username FROM telegram_config WHERE singleton AND verified')).rows[0];
 requireValue(config,'UNAVAILABLE',503);
 const name=stickerSetName(config.installation_id,config.bot_username);
 for(const [file,,expected] of acceptedStickers){const bytes=await readAsset(file);requireValue(createHash('sha256').update(bytes).digest('hex')===expected,'UNAVAILABLE',503);}
 await requireTelegramAuthorization(store,context);
 // Caller invokes only explicit /stickers under the current owner24h session.
 let existing=null;try{existing=await api.call('getStickerSet',{name});}catch{}
 if(!existing){
  await requireTelegramAuthorization(store,context);
  await api.call('createNewStickerSet',{user_id:context.owner_id,name,title:'СКМ — заявки и доступ',sticker_type:'regular',stickers:acceptedStickers.map(([file,emoji])=>({sticker:'https://service-skm.ru/telegram/assets/png/'+file,format:'static',emoji_list:[emoji]}))});
 }
 await requireTelegramAuthorization(store,context);
 return {name,url:'https://t.me/addstickers/'+name};
}
