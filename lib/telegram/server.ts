import "server-only";
import { createTelegramStore,getPublicBotIdentity } from "@/lib/telegram-core/index.mjs";
let store: ReturnType<typeof createTelegramStore> | undefined;
export function getTelegramStore() {return store ??= createTelegramStore();}
export async function getPublicTelegramBotIdentity() {
  try {return await getPublicBotIdentity(getTelegramStore());} catch {return null;}
}
