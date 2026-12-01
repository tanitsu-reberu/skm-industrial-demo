import { logoutTelegram } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withMiniRoute } from "@/lib/telegram/mini";
import { readBoundedJson,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function POST(request:Request) {
 return withMiniRoute(request,async(context)=>{
  
  const store=getTelegramStore();
  
  await readBoundedJson(request,[]);
  return logoutTelegram(store,context);
 },true);
}
