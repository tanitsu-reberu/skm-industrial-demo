import "server-only";
import { createTelegramStore,getPublicBotIdentity } from "@/lib/telegram-core/index.mjs";
// Next can load the same server dependency in several route bundles. Share
// the database pool within this process just like the main catalogue pool.
const shared = globalThis as typeof globalThis & { skmTelegramStore?: ReturnType<typeof createTelegramStore> };
export function getTelegramStore() {return shared.skmTelegramStore ??= createTelegramStore();}
export async function getPublicTelegramBotIdentity() {
  try {return await getPublicBotIdentity(getTelegramStore());} catch {return null;}
}
