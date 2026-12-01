import { createTelegramStore,runTelegramWorker } from '../../lib/telegram-core/index.mjs';
const controller=new AbortController();
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>controller.abort());
const store=createTelegramStore();
try{await runTelegramWorker(store,{signal:controller.signal});}
catch{console.error('Telegram worker unavailable.');process.exitCode=1;}
finally{await store.close();}
