const icons=[['brand','⚙️'],['new','📩'],['read','👁'],['answered','✅'],['open','🔓'],['closed','🔒']];

export async function inlineEmojiText(store,text) {
  const icon=icons.find(([,emoji])=>text.startsWith(emoji));
  if(!icon)return {text};
  const row=(await store.query(`SELECT s.assets FROM telegram_sticker_sets s JOIN telegram_config c
    ON c.singleton AND c.enabled AND c.bot_id=s.bot_id WHERE s.name LIKE 'skmemoji%'`)).rows[0];
  const asset=row?.assets?.[icon[0]];
  if(!asset||!/^\d{1,32}$/.test(asset.custom_emoji_id??'')||typeof asset.emoji!=='string'||asset.emoji.length>16
    ||asset.emoji.replaceAll('\uFE0F','')!==icon[1].replaceAll('\uFE0F',''))return {text};
  return {text:asset.emoji+text.slice(icon[1].length),entities:[{
    type:'custom_emoji',offset:0,length:asset.emoji.length,custom_emoji_id:asset.custom_emoji_id,
  }]};
}

export async function recordInlineEmojiResult(store,payload,result) {
  const expected=payload.entities?.find(entity=>entity.type==='custom_emoji');
  if(!expected)return;
  const verified=!!result?.entities?.some(entity=>entity.type==='custom_emoji'&&entity.offset===0&&entity.length===expected.length&&entity.custom_emoji_id===expected.custom_emoji_id);
  await store.query(`UPDATE telegram_sticker_sets SET assets=jsonb_set(
    jsonb_set(assets,'{_inline_verified}',to_jsonb($1::boolean)),
    '{_inline_checked_at}',to_jsonb(clock_timestamp()))
    WHERE bot_id=(SELECT bot_id FROM telegram_config WHERE singleton) AND name LIKE 'skmemoji%'`,[verified]).catch(()=>{
      // Diagnostic failure must never replay an already accepted message.
    });
}
