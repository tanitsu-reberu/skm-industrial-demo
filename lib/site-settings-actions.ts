"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser, hasAdminPanelAccess } from "@/lib/auth";
import { recordSecurityEvent } from "@/lib/security-events";
import { updateSiteSettings } from "@/lib/site-settings";

export type SiteSettingsActionResult = { ok: boolean; message: string };

const settingsSchema = z.object({
  snowEnabled: z.boolean(),
  snowIntensity: z.coerce.number().int().min(5).max(100),
  maintenanceEnabled: z.boolean(),
  maintenanceTitle: z.string().trim().min(1, "Укажите заголовок").max(120),
  maintenanceMessage: z.string().trim().min(1, "Укажите текст для посетителей").max(1200),
  maintenanceUntil: z.string().trim().max(120),
});

export async function updateSiteSettingsAction(formData: FormData): Promise<SiteSettingsActionResult> {
  const admin = await getCurrentUser();
  if (admin?.role !== "admin" || !(await hasAdminPanelAccess(admin.id))) {
    return { ok: false, message: "Недостаточно прав" };
  }

  const parsed = settingsSchema.safeParse({
    snowEnabled: formData.get("snowEnabled") === "on",
    snowIntensity: formData.get("snowIntensity"),
    maintenanceEnabled: formData.get("maintenanceEnabled") === "on",
    maintenanceTitle: formData.get("maintenanceTitle"),
    maintenanceMessage: formData.get("maintenanceMessage"),
    maintenanceUntil: formData.get("maintenanceUntil") ?? "",
  });
  if (!parsed.success) {
    return { ok: false, message: "Проверьте настройки: интенсивность от 5 до 100, заголовок до 120 символов, текст до 1200 символов и срок до 120 символов. Заголовок и текст обязательны." };
  }

  try {
    await updateSiteSettings(parsed.data);
    try {
      await recordSecurityEvent("settings.update", "success", admin.id);
    } catch {
      console.error("[security-audit] settings update log unavailable");
    }
    revalidatePath("/");
    revalidatePath("/admin");
    return { ok: true, message: "Настройки сайта сохранены." };
  } catch {
    return { ok: false, message: "Не удалось сохранить настройки. Попробуйте ещё раз." };
  }
}
