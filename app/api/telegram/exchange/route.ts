import { exchangeMiniLaunch } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withTelegramRoute,readBoundedJson,requireMutationOrigin,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function POST(request:Request) {
 return withTelegramRoute(async()=>{
  requireMutationOrigin(request);
  const store=getTelegramStore();
  
  const input=await readBoundedJson(request,["initData", "client_nonce", "launch_id", "launch_nonce"]);
  return exchangeMiniLaunch(store,input);
 });
}
