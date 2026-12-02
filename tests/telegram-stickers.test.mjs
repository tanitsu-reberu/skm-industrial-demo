import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { gunzipSync } from 'node:zlib';
import { fixture } from './telegram-fixture.mjs';
import { acceptedStickers,maybePublishOwnerStickers,ensureOwnerCommandMenu,ownerCommands } from '../lib/telegram-core/bot-views.mjs';
import { botRequestBody } from '../lib/telegram-core/multipart.mjs';
import { createBotApi,BotApiError } from '../lib/telegram-core/bot-api.mjs';
import { claimNotifications,dispatchNotification } from '../lib/telegram-core/notifications.mjs';
import { inlineEmojiText,recordInlineEmojiResult } from '../lib/telegram-core/inline-emoji.mjs';
import { getRequestDetail,acknowledgeRequestView } from '../lib/telegram-core/conversations.mjs';

async function assets(){return Promise.all(acceptedStickers.map(async([filename],index)=>({name:'sticker'+index,filename,bytes:await readFile(new URL('../public/telegram/assets/tgs/'+filename,import.meta.url))})));}

test('six deterministic animated vectors fit Telegram TGS requirements and multipart limits',async()=>{
  const files=await assets();
  for(const file of files){
    const data=JSON.parse(gunzipSync(file.bytes));
    assert.deepEqual([data.w,data.h,data.fr],[512,512,60]);assert.ok(data.op/data.fr<=3);
    assert.deepEqual(data.assets,[]);assert.ok(data.layers.every(layer=>layer.ty===4));
    assert.ok(file.bytes.length<65536);
  }
  const encoded=botRequestBody('createNewStickerSet',{user_id:9,stickers:acceptedStickers.map(([,emoji],i)=>({sticker:'attach://sticker'+i,format:'animated',emoji_list:[emoji]}))},files);
  assert.match(encoded.contentType,/^multipart\/form-data; boundary=skm_[0-9a-f]{32}$/);
  assert.ok(encoded.body.length<65536);
  for(const file of files){assert.ok(encoded.body.includes(file.bytes));assert.ok(encoded.body.includes(Buffer.from('filename="'+file.filename+'"')));}
  assert.throws(()=>botRequestBody('sendMessage',{},files));
  assert.throws(()=>botRequestBody('createNewStickerSet',{},files.map((file,i)=>i?file:{...file,name:'evil\r\nX: y'})));
});

test('actual BotApi preserves multipart bytes and Content-Type over an isolated HTTP fixture',async t=>{
  const f=await fixture(t);if(!f)return;
  let observed;
  const server=http.createServer((request,response)=>{
    const chunks=[];request.on('data',part=>chunks.push(part));
    request.on('end',()=>{observed={type:request.headers['content-type'],body:Buffer.concat(chunks)};response.setHeader('content-type','application/json');response.end(JSON.stringify({ok:true,result:true}));});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise(resolve=>server.close(resolve)));
  const config=(await f.pool.query('SELECT * FROM telegram_config')).rows[0];
  const api=createBotApi(f.store,config,{testBaseUrl:'http://127.0.0.1:'+server.address().port});t.after(()=>api.close());
  const files=await assets();assert.equal(await api.call('createNewStickerSet',{user_id:9,title:'Synthetic animated pack'},{files}),true);
  assert.match(observed.type,/^multipart\/form-data;/);for(const file of files)assert.ok(observed.body.includes(file.bytes));
});

test('notification contains one inline animated emoji, with no separate sticker message',async t=>{
  const f=await fixture(t);if(!f)return;
  await f.contact();await f.pool.query("UPDATE telegram_worker_state SET fence=7,lease_until=clock_timestamp()+interval '1 minute'");
  await f.pool.query("UPDATE telegram_sticker_sets SET name='skmemoji_fixture',assets=$1",[{new:{custom_emoji_id:'100001',emoji:'📩'}}]);
  const calls=[];const api={async call(method,payload){calls.push({method,payload});return {message_id:123,entities:payload.entities};}};
  const [event]=await claimNotifications(f.store,'7');await dispatchNotification(f.store,api,event,'7');
  assert.deepEqual(calls.map(call=>call.method),['sendMessage']);
  assert.deepEqual(calls[0].payload.entities,[{type:'custom_emoji',offset:0,length:2,custom_emoji_id:'100001'}]);
  assert.equal((await f.pool.query('SELECT state FROM telegram_outbox WHERE id=$1',[event.id])).rows[0].state,'done');
  assert.equal((await f.pool.query('SELECT count(*) AS n FROM telegram_sticker_deliveries')).rows[0].n,'0');
  assert.equal((await f.pool.query('SELECT assets FROM telegram_sticker_sets')).rows[0].assets._inline_verified,true);
});

test('explicit read records status without creating any separate sticker delivery',async t=>{
  const f=await fixture(t);if(!f)return;const id=await f.contact();
  const detail=await getRequestDetail(f.store,f.context,String(id));
  assert.equal((await f.pool.query('SELECT count(*) AS n FROM telegram_sticker_deliveries')).rows[0].n,'0');
  await acknowledgeRequestView(f.store,f.context,String(id),{view_receipt:detail.view_receipt});
  await acknowledgeRequestView(f.store,f.context,String(id),{view_receipt:detail.view_receipt});
  assert.deepEqual((await f.pool.query('SELECT kind FROM telegram_sticker_deliveries')).rows,[]);
});

test('worker prepares a missing animated set only during the genuine owner session',async t=>{
  const f=await fixture(t);if(!f)return;await f.pool.query('DELETE FROM telegram_sticker_sets');
  let created=false;const calls=[];
  const api={async call(method,payload,options){
    calls.push(method);
    if(method==='getStickerSet'){
      if(!created)throw new BotApiError('TELEGRAM_STICKER_SET_NOT_FOUND');
      return {name:payload.name,sticker_type:'custom_emoji',stickers:acceptedStickers.map(([,emoji],i)=>({file_id:'fixture_file_'+i,custom_emoji_id:String(100000+i),is_animated:true,emoji}))};
    }
    if(method==='createNewStickerSet'){assert.equal(options.files.length,6);created=true;return true;}
    return {message_id:123};
  }};
  await f.pool.query("UPDATE telegram_auth_state SET locked_until=clock_timestamp()+interval '72 hours'");
  assert.equal(await maybePublishOwnerStickers(f.store,api),false);assert.equal(calls.length,0);
  await f.pool.query('UPDATE telegram_auth_state SET locked_until=NULL');
  assert.equal(await maybePublishOwnerStickers(f.store,api),true);
  assert.equal((await f.pool.query('SELECT assets FROM telegram_sticker_sets')).rows[0].assets.new.custom_emoji_id,'100001');
  const count=calls.length;assert.equal(await maybePublishOwnerStickers(f.store,api),true);assert.equal(calls.length,count);
});

test('owner-only command menu is verified and cached; a locked session cannot configure it',async t=>{
  const f=await fixture(t);if(!f)return;const calls=[];
  const api={async call(method,payload){calls.push({method,payload});return method==='getMyCommands'?ownerCommands:true;}};
  await f.pool.query("UPDATE telegram_auth_state SET locked_until=clock_timestamp()+interval '72 hours'");
  assert.equal(await ensureOwnerCommandMenu(f.store,api),false);assert.equal(calls.length,0);
  await f.pool.query('UPDATE telegram_auth_state SET locked_until=NULL');
  assert.equal(await ensureOwnerCommandMenu(f.store,api),true);
  assert.deepEqual(calls[0].payload.scope,{type:'chat',chat_id:'9'});
  assert.equal(calls[0].payload.commands.length,13);
  assert.equal(await ensureOwnerCommandMenu(f.store,api),true);assert.equal(calls.length,3);
});

test('inline offsets use UTF16 and the actual emoji alt; malformed cache and diagnostic failure stay harmless',async t=>{
  const f=await fixture(t);if(!f)return;
  await f.pool.query("UPDATE telegram_sticker_sets SET name='skmemoji_fixture',assets=$1",[{read:{custom_emoji_id:'100002',emoji:'👁️'}}]);
  const decorated=await inlineEmojiText(f.store,'👁 Прочтение зафиксировано');
  assert.equal(decorated.text,'👁️ Прочтение зафиксировано');assert.equal(decorated.entities[0].length,3);
  await recordInlineEmojiResult({query:async()=>{throw new Error('Synthetic diagnostic failure');}},decorated,{entities:decorated.entities});
  await f.pool.query("UPDATE telegram_sticker_sets SET assets=$1",[{read:{custom_emoji_id:'invalid',emoji:'<script>'}}]);
  assert.deepEqual(await inlineEmojiText(f.store,'👁 Прочтение зафиксировано'),{text:'👁 Прочтение зафиксировано'});
});
