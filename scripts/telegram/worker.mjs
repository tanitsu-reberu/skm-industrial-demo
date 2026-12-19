import { createTelegramStore,runTelegramWorker } from '../../lib/telegram-core/index.mjs';
import { workerFailure } from '../../lib/telegram-core/worker-failure.mjs';
const controller=new AbortController();
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>controller.abort());
const store=createTelegramStore();
try{await runTelegramWorker(store,{signal:controller.signal});}
catch(error){console.error('[telegram-worker]',JSON.stringify({stage:'process',failure:workerFailure(error,'process')}));process.exitCode=1;}
finally{await store.close();}
