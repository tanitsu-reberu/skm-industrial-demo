import "server-only";
import { contextFromBearer } from "@/lib/telegram-core/index.mjs";
import type { TelegramContext } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "./server";
import { requireMutationOrigin,withTelegramRoute } from "./http";
export async function requireMiniRequest(request:Request,allowExpired=false) {
  if(request.method!=="GET")requireMutationOrigin(request);
  return contextFromBearer(getTelegramStore(),request.headers.get("Authorization")?.replace(/^Bearer /,"")??"",allowExpired);
}
export async function withMiniRoute(request:Request,run:(context:TelegramContext)=>Promise<unknown>,allowExpired=false) {
  return withTelegramRoute(async()=>run(await requireMiniRequest(request,allowExpired)));
}
