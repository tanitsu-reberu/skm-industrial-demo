import { confirmEnrollment } from "@/lib/telegram-core/index.mjs";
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
  const input=await readBoundedJson(request,["expected_generation", "enrollment_id", "candidate_user_id", "candidate_chat_id"]);
  return confirmEnrollment(store,context,input);
 });
}
