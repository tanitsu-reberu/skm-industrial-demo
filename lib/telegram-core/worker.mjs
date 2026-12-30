import { setTimeout as delay } from 'node:timers/promises';
import { createBotApi,BotApiError } from './bot-api.mjs';
import { handleBotUpdate } from './bot-router.mjs';
import { claimNotifications,dispatchNotification,queueExpiredPersonalCleanup } from './notifications.mjs';
import { enabled,qualifiedRoot } from './config.mjs';
import { maybePublishOwnerStickers,ensureOwnerCommandMenu } from './bot-views.mjs';
import { validateAdminContext,verifyPendingEgress } from './setup.mjs';
import { workerFailure,workerRetryDelay } from './worker-failure.mjs';
export async function workerMode(store) {
  const config=(await store.query('SELECT *,clock_timestamp() AS db_now FROM telegram_config WHERE singleton')).rows[0];
  if(!config?.envelope||!config.verified||!qualifiedRoot(store.env))return {mode:'disabled',config};
  if(config.setup_until&&new Date(config.setup_until)>new Date(config.db_now)){
    const setup=(await store.query('SELECT * FROM telegram_bootstrap WHERE expires_at>clock_timestamp() AND used_at IS NULL AND revoked_at IS NULL LIMIT 1')).rows[0];
    if(setup){try{await store.transaction(tx=>validateAdminContext(tx,setup));return {mode:'enrollment_only',config};}catch{await store.query('UPDATE telegram_config SET setup_until=NULL WHERE singleton');}}
  }
  return {mode:config.enabled&&enabled(store.env)?'active':'disabled',config};
}
export function restartDelay(crashes,now=Date.now(),random=Math.random) {
  const recent=crashes.filter(at=>now-at<600000);
  return Math.min(60000,Math.min(60000,1000*2**Math.max(0,recent.length-1))*(0.8+random()*0.4));
}
export async function runTelegramWorker(store,{signal,apiFactory=config=>createBotApi(store,config),sleep=delay}={}) {
  await store.ready();
  const leader=await store.pool.connect(),controller=new AbortController();
  const leaderQuery=(text,values)=>leader.query({text,values,query_timeout:5000});
  const abort=()=>controller.abort();signal?.addEventListener('abort',abort,{once:true});
  leader.on('error',abort);let heartbeat,fence,api;
  try{
    // A broken SSH/database bridge must not retain this session's advisory
    // lock indefinitely. Healthy leaders renew every 10 seconds.
    await leaderQuery("SET idle_session_timeout='55s'; SET statement_timeout='5s'; SET lock_timeout='5s'");
    let locked=false;
    while(!signal?.aborted&&!controller.signal.aborted){
      locked=(await leaderQuery('SELECT pg_try_advisory_lock(57065081) AS acquired')).rows[0].acquired;
      if(locked)break;
      // Rolling deployments overlap briefly. Standby is not a crash: exiting
      // here repeatedly made the supervisor defer a healthy replacement 5 min.
      await sleep(1000,undefined,{signal:controller.signal}).catch(()=>{});
    }
    if(!locked)return;
    fence=(await leaderQuery("UPDATE telegram_worker_state SET fence=fence+1,lease_until=clock_timestamp()+interval '45 seconds',degraded_code=NULL WHERE singleton RETURNING fence")).rows[0].fence;
    heartbeat=setInterval(()=>leaderQuery("UPDATE telegram_worker_state SET lease_until=clock_timestamp()+interval '45 seconds' WHERE singleton AND fence=$1",[fence]).catch(abort),10000);
    let attempts=0,generation,apiGeneration,apiConfig;
    const fenceGuard=async tx=>{if(!(await tx.query('SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$1 AND lease_until>clock_timestamp() FOR SHARE',[fence])).rowCount)throw new Error('Leader lost');};
    const fencedStore={...store,query:(sql,args)=>store.transaction(async tx=>{await fenceGuard(tx);return tx.query(sql,args);}),transaction:fn=>store.transaction(async tx=>{await fenceGuard(tx);return fn(tx);})};
    let stage='configuration';
    // Only the server-side hold changes after a transport failure. Keep the
    // request deadline, backoff, cursor and update-before-delivery order.
    let pollSeconds=25;
    while(!signal?.aborted&&!controller.signal.aborted){
      try{
        stage='configuration';
        const pending=(await store.query('SELECT * FROM telegram_config WHERE singleton')).rows[0];
        if(pending?.egress_pending_generation){api?.close?.();api=null;await verifyPendingEgress(fencedStore,{signal:controller.signal});}
        const {mode,config}=await workerMode(store);
        if(mode==='disabled'){api?.close?.();api=null;await sleep(3000,undefined,{signal:controller.signal});continue;}
        const currentApiGeneration=[config.token_generation,config.egress_mode,config.egress_generation].join(':');
        if(apiGeneration!==currentApiGeneration||!api){
          api?.close?.();api=null;
          const raw=await apiFactory(config);
          if(controller.signal.aborted||signal?.aborted){raw.close?.();break;}
          const latest=await workerMode(store);
          if(latest.mode!==mode || [latest.config.token_generation,latest.config.egress_mode,latest.config.egress_generation].join(':')!==currentApiGeneration){raw.close?.();continue;}
          api={call:(method,payload,options)=>raw.call(method,payload,{...options,signal:controller.signal}),close:()=>raw.close?.()};generation=String(config.token_generation);apiGeneration=currentApiGeneration;apiConfig=config;
          pollSeconds=25;
        }
        const cursor=(await store.query('SELECT last_update_id FROM telegram_worker_state WHERE singleton')).rows[0].last_update_id;
        stage='poll';
        const updates=await api.call('getUpdates',{offset:cursor==null?undefined:Number(cursor)+1,timeout:pollSeconds,limit:25,allowed_updates:['message','callback_query']},{signal:controller.signal});
        if(!Array.isArray(updates))throw new Error('Invalid bounded update response');
        pollSeconds=pollSeconds===3?10:25;
        stage='updates';
        for(const update of updates.slice(0,25)){
          if(controller.signal.aborted)break;
          if(!Number.isSafeInteger(update.update_id))continue;
          // Persist dedupe/offset before handling. A crash loses this ephemeral message neutrally;
          // raw OTP is never retained or reassessed from an old claimed update.
          const claimed=await store.transaction(async tx=>{
            const fresh=(await tx.query('SELECT 1 FROM telegram_config WHERE singleton AND token_generation=$1',[generation])).rowCount;
            if(!fresh)return false;
            const result=await tx.query("INSERT INTO telegram_updates(token_generation,update_id) SELECT $1,$2 WHERE EXISTS(SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$3 AND lease_until>clock_timestamp()) ON CONFLICT DO NOTHING RETURNING update_id",[generation,update.update_id,fence]);
            await tx.query('UPDATE telegram_worker_state SET last_update_id=greatest(COALESCE(last_update_id,-1),$1) WHERE singleton AND fence=$2',[update.update_id,fence]);return !!result.rowCount;
          });
          if(!claimed)continue;
          let outcome='neutral_error';
          try{
            const current=await workerMode(store);
            if(current.mode===mode&&String(current.config.token_generation)===generation)outcome=await handleBotUpdate(fencedStore,api,update,{mode});
          }catch{}
          await store.query("UPDATE telegram_updates SET state='done',outcome=$1 WHERE token_generation=$2 AND update_id=$3",[outcome,generation,update.update_id]);
        }
        stage='owner_menu';
        if(mode==='active'&&!controller.signal.aborted){await ensureOwnerCommandMenu(fencedStore,api);await maybePublishOwnerStickers(fencedStore,api);}
        stage='notifications';
        if(mode==='active')for(const event of await claimNotifications(store,fence)){
          try{await dispatchNotification(store,api,event,fence);}catch(error){
            const seconds=error.retryAfter??Math.min(300,2**Math.min(event.attempts,8));
            await store.query("UPDATE telegram_outbox SET state=$1,next_attempt_at=clock_timestamp()+$2*interval '1 second' WHERE id=$3 AND claim_id=$4 AND fence=$5",[event.attempts>=10?'dead':'retry_wait',seconds,event.id,event.claim_id,fence]);
          }
        }
        stage='cleanup';
        await queueExpiredPersonalCleanup(fencedStore);
        const cleanup=(await fencedStore.query('SELECT chat_id,message_id FROM telegram_remote_messages WHERE cleanup_pending AND NOT cleanup_terminal AND (cleanup_next_at IS NULL OR cleanup_next_at<=clock_timestamp()) AND bot_id=$1 LIMIT 20',[config.bot_id])).rows;
        for(const row of cleanup){
          const args=[config.bot_id,row.chat_id,row.message_id];
          const attempt=(await fencedStore.query('UPDATE telegram_remote_messages SET cleanup_attempts=cleanup_attempts+1,cleanup_first_at=coalesce(cleanup_first_at,clock_timestamp()) WHERE bot_id=$1 AND chat_id=$2 AND message_id=$3 RETURNING cleanup_attempts,cleanup_first_at',args)).rows[0];
          if(!attempt)continue;
          try{
            if(await api.call('deleteMessage',row)!==true)throw new BotApiError('TELEGRAM_UNAVAILABLE');
            await fencedStore.query('DELETE FROM telegram_remote_messages WHERE bot_id=$1 AND chat_id=$2 AND message_id=$3',args);
          }catch(error){
            const terminal=error.code==='TELEGRAM_DELETE_REJECTED'||attempt.cleanup_attempts>=10||Date.now()-new Date(attempt.cleanup_first_at)>86400000;
            const seconds=error.retryAfter??Math.min(300,2**Math.min(attempt.cleanup_attempts,8));
            await fencedStore.query("UPDATE telegram_remote_messages SET cleanup_terminal=$4,cleanup_error=$5,cleanup_next_at=clock_timestamp()+$6*interval '1 second' WHERE bot_id=$1 AND chat_id=$2 AND message_id=$3",[...args,terminal,error.code==='TELEGRAM_DELETE_REJECTED'?'DELETE_REJECTED':terminal?'RETRIES_EXHAUSTED':'TRANSIENT_FAILURE',seconds]);
            if(['TELEGRAM_RATE_LIMITED','TELEGRAM_TOKEN_INVALID'].includes(error.code))throw error;
          }
        }
        attempts=0;await store.query('UPDATE telegram_worker_state SET degraded_code=NULL WHERE singleton AND fence=$1',[fence]);
      }catch(error){
        if(controller.signal.aborted)break;
        const invalid=error.code==='TELEGRAM_TOKEN_INVALID';
        const failure=workerFailure(error,stage);
        if(stage==='poll'&&(failure==='API_TIMEOUT'||failure==='TRANSPORT_UNAVAILABLE'))pollSeconds=3;
        console.warn('[telegram-worker]',JSON.stringify({stage,failure}));
        await store.query('UPDATE telegram_worker_state SET degraded_code=$1 WHERE singleton AND fence=$2',[failure,fence]);
        if(invalid){api?.close?.();api=null;await store.query('UPDATE telegram_config c SET enabled=false,verified=false WHERE singleton AND token_generation=$1 AND coalesce(to_jsonb(c)->>\'egress_generation\',\'0\')=$2 AND config_generation=$3 AND EXISTS(SELECT 1 FROM telegram_worker_state WHERE singleton AND fence=$4 AND lease_until>clock_timestamp())',[generation,String(apiConfig?.egress_generation??0),apiConfig?.config_generation??-1,fence]);}
        await sleep(workerRetryDelay(++attempts,error.retryAfter),undefined,{signal:controller.signal}).catch(()=>{});
      }
    }
  }finally{
    controller.abort();api?.close?.();api=null;
    clearInterval(heartbeat);signal?.removeEventListener('abort',abort);leader.removeListener('error',abort);
    if(fence){await leaderQuery('UPDATE telegram_worker_state SET lease_until=NULL WHERE singleton AND fence=$1',[fence]).catch(()=>{});await leaderQuery('SELECT pg_advisory_unlock(57065081)').catch(()=>{});}
    leader.release(true);
  }
}

export function stopOptionalWorker(child,{graceMs=20000,killWaitMs=2000}={}){
  if(!child?.pid||child.exitCode!==null||child.signalCode)return Promise.resolve({exited:true,forced:false});
  return new Promise(resolve=>{
    let graceTimer,killTimer,forced=false,done=false;
    const finish=exited=>{
      if(done)return;done=true;clearTimeout(graceTimer);clearTimeout(killTimer);
      child.removeListener('exit',onExit);child.removeListener('error',onError);resolve({exited,forced});
    };
    const onExit=()=>finish(true),onError=()=>finish(false);
    child.once('exit',onExit);child.once('error',onError);
    graceTimer=setTimeout(()=>{
      forced=true;try{child.kill('SIGKILL');}catch{}
      killTimer=setTimeout(()=>finish(child.exitCode!==null||!!child.signalCode),killWaitMs);
    },graceMs);
    try{child.kill('SIGTERM');}catch{finish(false);}
    if(child.exitCode!==null||child.signalCode)finish(true);
  });
}
