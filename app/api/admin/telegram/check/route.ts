import { checkBotIdentity,createBotApi } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { requireTelegramSetupMutation } from "@/lib/telegram/admin";
import { withTelegramRoute,readBoundedJson,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function POST(request:Request) {
 return withTelegramRoute(async()=>{
  const context=await requireTelegramSetupMutation(request);
  const store=getTelegramStore();
  const input=await readBoundedJson(request,["expected_generation"]);
  return checkBotIdentity(store,context,input, config=>createBotApi(store,config));
 });
}
