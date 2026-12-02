import { randomBytes } from 'node:crypto';
import { requireValue } from './config.mjs';

export function botRequestBody(method,payload,files) {
  if(!files){const body=Buffer.from(JSON.stringify(payload));requireValue(body.length<=65536);return {body,contentType:'application/json'};}
  requireValue(method==='createNewStickerSet'&&Array.isArray(files)&&files.length===6);
  const boundary='skm_'+randomBytes(16).toString('hex'),parts=[];
  const add=value=>parts.push(Buffer.isBuffer(value)?value:Buffer.from(value));
  for(const [name,value] of Object.entries(payload)){
    requireValue(/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(name));
    add(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n`);
    add(typeof value==='object'?JSON.stringify(value):String(value));add('\r\n');
  }
  const names=new Set();
  for(const file of files){
    requireValue(/^sticker[0-5]$/.test(file.name)&&!names.has(file.name)&&/^[0-9]{2}-[a-z-]+\.tgs$/.test(file.filename));
    names.add(file.name);
    requireValue(Buffer.isBuffer(file.bytes)&&file.bytes.length>2&&file.bytes.length<=65536&&file.bytes[0]===31&&file.bytes[1]===139);
    add(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="${file.filename}"\r\nContent-Type: application/x-tgsticker\r\n\r\n`);
    add(file.bytes);add('\r\n');
  }
  add(`--${boundary}--\r\n`);
  const body=Buffer.concat(parts);requireValue(body.length<=65536);
  return {body,contentType:`multipart/form-data; boundary=${boundary}`};
}
