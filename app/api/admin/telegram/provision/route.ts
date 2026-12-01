import { provisionBotToken } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withTelegramRoute,requireProvisionOrigin,readBoundedJson,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function POST(request:Request) {return withTelegramRoute(async()=>{
 requireProvisionOrigin(request);
 const grant=request.headers.get("Authorization")?.replace(/^Bearer /,"")??"";
 return provisionBotToken(getTelegramStore(),grant,await readBoundedJson(request,["token","request_id"],2048));
});}
