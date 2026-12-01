import { getRequestHistory } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withMiniRoute } from "@/lib/telegram/mini";
import { rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function GET(request:Request, route:{params:Promise<{id:string}>}) {
 return withMiniRoute(request,async(context)=>{
  
  const store=getTelegramStore();
  const {id}=await route.params;
  
  return getRequestHistory(store,context,id,Object.fromEntries(new URL(request.url).searchParams));
 });
}
