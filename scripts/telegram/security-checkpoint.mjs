import { createTelegramStore } from '../../lib/telegram-core/store.mjs';
import { exportSecurityCheckpoint,applyRestoreContainment } from '../../lib/telegram-core/maintenance.mjs';
const store=createTelegramStore();
try{
 await store.ready();
 if(process.argv[2]==='export')console.log(JSON.stringify(await exportSecurityCheckpoint(store)));
 else if(process.argv[2]==='contain-restore'){
  // No checkpoint path from untrusted archives. Default containment is conservative72h.
  console.log(JSON.stringify(await applyRestoreContainment(store)));
 }else throw new Error('Use export or contain-restore');
}catch{console.error('Telegram checkpoint operation unavailable.');process.exitCode=1;}
finally{await store.close();}
