import { previewReply } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withMiniRoute } from "@/lib/telegram/mini";
import { readBoundedJson,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function POST(request:Request, route:{params:Promise<{id:string}>}) {
 return withMiniRoute(request,async(context)=>{
  
  const store=getTelegramStore();
  const {id}=await route.params;
  const input=await readBoundedJson(request,["body", "expected_version", "idempotency_key"]);
  return previewReply(store,context,id,input);
 });
}
