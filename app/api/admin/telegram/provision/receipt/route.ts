import { readProvisionReceipt } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "@/lib/telegram/server";
import { withTelegramRoute,requireProvisionOrigin,rejectPreflight } from "@/lib/telegram/http";
export const dynamic="force-dynamic";
export const runtime="nodejs";
export const OPTIONS=rejectPreflight;
export async function GET(request:Request) {return withTelegramRoute(async()=>{
 requireProvisionOrigin(request);
 const grant=request.headers.get("Authorization")?.replace(/^Bearer /,"")??"";
 return readProvisionReceipt(getTelegramStore(),grant,new URL(request.url).searchParams.get("request_id")??"");
});}
