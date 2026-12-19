import https from 'node:https';
import http from 'node:http';
import { decryptToken } from './crypto.mjs';
import { TelegramError,requireValue } from './config.mjs';
import { botRequestBody } from './multipart.mjs';
export class BotApiError extends TelegramError {
  constructor(code,retryAfter=null,reason='TRANSPORT_UNAVAILABLE'){super(code,503);this.retryAfter=retryAfter;this.reason=reason;}
}
export function createBotApi(store,config,{transport,testBaseUrl,egressTransportFactory}={}) {
  if(egressTransportFactory)requireValue(store.env.NODE_ENV==='test'&&store.env.SKM_TELEGRAM_TEST_MODE==='true','FORBIDDEN',403);
  let base=new URL('https://api.telegram.org');
  if(testBaseUrl){
    const test=new URL(testBaseUrl);
    requireValue(store.env.NODE_ENV==='test'&&store.env.SKM_TELEGRAM_TEST_MODE==='true'&&['127.0.0.1','[::1]'].includes(test.hostname)&&test.protocol==='http:'&&!test.username&&!test.password,'FORBIDDEN',403);
    base=test;
  }
  const token=decryptToken(store.env,config);
  let pendingTransport,privateKey,closed=false;
  async function selectedTransport(){
    if(closed)throw new BotApiError('TELEGRAM_UNAVAILABLE');
    if(transport || config.egress_mode!=='ssh-nl')return transport;
    if(!pendingTransport)pendingTransport=(async()=>{
      const pending=config.egress_use_pending===true;
      if(!pending&&!config.egress_ready)throw new BotApiError('TELEGRAM_UNAVAILABLE');
      const generation=pending?config.egress_pending_generation:config.egress_generation;
      const identity=(await store.query('SELECT * FROM telegram_egress_identities WHERE installation_id=$1 AND generation=$2 AND state=$3',[config.installation_id,generation,pending?'pending':'active'])).rows[0];
      if(!identity)throw new BotApiError('TELEGRAM_UNAVAILABLE');
      const [{decryptEgressIdentity},{createSshEgressTransport}]=await Promise.all([import('./ssh-identity.mjs'),import('./ssh-transport.mjs')]);
      privateKey=decryptEgressIdentity(store.env,{installationId:config.installation_id,generation:String(generation),envelope:identity.envelope,public_key:identity.public_key});
      if(closed){privateKey.fill(0);throw new BotApiError('TELEGRAM_UNAVAILABLE');}
      transport=egressTransportFactory?await egressTransportFactory({privateKey}):createSshEgressTransport({privateKey});
      if(closed)throw new BotApiError('TELEGRAM_UNAVAILABLE');
      return transport;
    })().catch(error=>{pendingTransport=null;transport?.close?.();transport=null;privateKey?.fill(0);privateKey=null;throw error;});
    return pendingTransport;
  }
  return {
    close(){if(closed)return;closed=true;transport?.close?.();privateKey?.fill(0);},
    async probe(options){const chosen=await selectedTransport();if(!chosen?.probe)throw new BotApiError('TELEGRAM_UNAVAILABLE');return chosen.probe(options);},
    async call(method,payload,{signal,files}={}){
    requireValue(/^[A-Za-z][A-Za-z0-9]{1,60}$/.test(method));
    // Cold pinned SSH + TLS establishment may take up to20s. A10s outer
    // deadline could abort a valid connection before the transport deadline.
    // Keep an absolute bound and never retry an uncertain Telegram mutation.
    const timeout=method==='getUpdates'?35000:25000;
    const deadline=AbortSignal.timeout(timeout);
    signal=signal?AbortSignal.any([signal,deadline]):deadline;
    const {body,contentType}=botRequestBody(method,payload,files);
    const url=new URL(`/bot${token}/${method}`,base);
    let result;
    try {
      const chosen=await selectedTransport();
      result=chosen ? await chosen({url,body,contentType,signal,timeout}) : await new Promise((resolve,reject)=>{
        const client=url.protocol==='https:'?https:http;
        const request=client.request(url,{method:'POST',headers:{'Content-Type':contentType,'Content-Length':body.length},signal,timeout},response=>{
          let size=0;const chunks=[];
          response.on('data',chunk=>{size+=chunk.length;if(size>262144)request.destroy(new Error('bounded'));else chunks.push(chunk);});
          response.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(new BotApiError('TELEGRAM_UNAVAILABLE',null,'INVALID_RESPONSE'));}});
          response.on('error',()=>reject(new BotApiError('TELEGRAM_UNAVAILABLE')));
        });
        request.on('timeout',()=>request.destroy(new Error('deadline')));
        request.on('error',()=>reject(new BotApiError('TELEGRAM_UNAVAILABLE',null,deadline.aborted?'API_TIMEOUT':'TRANSPORT_UNAVAILABLE')));request.end(body);
      });
    } catch(error) {
      if(error instanceof BotApiError)throw error;
      throw new BotApiError('TELEGRAM_UNAVAILABLE',null,deadline.aborted?'API_TIMEOUT':'TRANSPORT_UNAVAILABLE');
    }
    if(!result?.ok){
      if(method==='getStickerSet'&&result?.error_code===400&&/STICKERSET_INVALID|stickerset not found/i.test(result?.description??''))throw new BotApiError('TELEGRAM_STICKER_SET_NOT_FOUND');
      if(method==='deleteMessage'&&[400,403].includes(result?.error_code))throw new BotApiError('TELEGRAM_DELETE_REJECTED');
      if(result?.error_code===401)throw new BotApiError('TELEGRAM_TOKEN_INVALID');
      if(result?.error_code===429)throw new BotApiError('TELEGRAM_RATE_LIMITED',Math.min(86400,Math.max(1,Number(result.parameters?.retry_after)||60)));
      if(result?.error_code===409)throw new BotApiError('TELEGRAM_UNAVAILABLE',null,'POLL_CONFLICT');
      if([400,403].includes(result?.error_code))throw new BotApiError('TELEGRAM_UNAVAILABLE',null,'API_REJECTED');
      throw new BotApiError('TELEGRAM_UNAVAILABLE');
    }
    return result.result;
  }};
}
