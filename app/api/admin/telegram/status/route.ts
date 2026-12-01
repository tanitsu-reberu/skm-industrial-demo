import { getAdminTelegramStatus } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { requireTelegramSetupAdmin } from "@/lib/telegram/admin";
import { withTelegramRoute,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function GET() {
 return withTelegramRoute(async()=>{
  const context=await requireTelegramSetupAdmin();
  const store=getTelegramStore();
  
  return getAdminTelegramStatus(store,context);
 });
}
