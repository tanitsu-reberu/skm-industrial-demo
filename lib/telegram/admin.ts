import "server-only";
import { cookies } from "next/headers";
import { getCurrentUser,hasAdminPanelAccess,currentSessionHash,sessionTokenHash } from "@/lib/auth";
import { TelegramError,verifyAdminCsrfToken } from "@/lib/telegram-core/index.mjs";
import { getTelegramStore } from "./server";
import { requireMutationOrigin } from "./http";
export async function requireTelegramSetupAdmin() {
  const user=await getCurrentUser();
  if(!user || user.role!=="admin" || !await hasAdminPanelAccess(user.id))throw new TelegramError("FORBIDDEN",403);
  const primary=await currentSessionHash(),panel=(await cookies()).get("skm_admin_panel")?.value;
  if(!primary || !panel)throw new TelegramError("FORBIDDEN",403);
  return {admin_id:String(user.id),primary_hash:primary,panel_hash:sessionTokenHash(panel)};
}
export async function requireTelegramSetupMutation(request:Request) {
  requireMutationOrigin(request);
  const context=await requireTelegramSetupAdmin();
  await verifyAdminCsrfToken(getTelegramStore(),context,request.headers.get("X-SKM-CSRF")??"");return context;
}
