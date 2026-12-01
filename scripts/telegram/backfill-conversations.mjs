import { createTelegramStore } from '../../lib/telegram-core/store.mjs';
const store=createTelegramStore();
try{
 await store.ready();
 const result=await store.query('INSERT INTO contact_conversations(contact_id,last_activity_at) SELECT r.id,r.created_at FROM contact_requests r LEFT JOIN contact_conversations c ON c.contact_id=r.id WHERE c.contact_id IS NULL ORDER BY r.id LIMIT 200 ON CONFLICT DO NOTHING');
 console.log(JSON.stringify({inserted:result.rowCount,notifications:0}));
}finally{await store.close();}
