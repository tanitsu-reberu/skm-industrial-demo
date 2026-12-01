import { listRequests } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withMiniRoute } from "@/lib/telegram/mini";
import { rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function GET(request:Request) {
 return withMiniRoute(request,async(context)=>{
  
  const store=getTelegramStore();
  
  
  return listRequests(store,context,Object.fromEntries(new URL(request.url).searchParams));
 });
}
