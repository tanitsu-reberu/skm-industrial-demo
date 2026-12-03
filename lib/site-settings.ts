import "server-only";

import { dbGet, dbRun, ensureDb } from "@/lib/db";

export type SiteSettings = {
  snowEnabled: boolean;
  snowIntensity: number;
  maintenanceEnabled: boolean;
  maintenanceTitle: string;
  maintenanceMessage: string;
  maintenanceUntil: string;
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  snowEnabled: true,
  snowIntensity: 40,
  maintenanceEnabled: false,
  maintenanceTitle: "Сайт на техническом обслуживании",
  maintenanceMessage: "Мы обновляем сайт и скоро вернёмся. Если вопрос срочный — позвоните или напишите нам.",
  maintenanceUntil: "",
};

type SiteSettingsRow = {
  snow_enabled: number | boolean;
  snow_intensity: number;
  maintenance_enabled: number | boolean;
  maintenance_title: string;
  maintenance_message: string;
  maintenance_until: string;
};

const CACHE_MS = 3000;
let cache: { value: SiteSettings; expires: number } | undefined;

export function invalidateSiteSettingsCache() {
  cache = undefined;
}

function normalize(row: SiteSettingsRow): SiteSettings {
  const intensity = Number(row.snow_intensity);
  return {
    snowEnabled: Boolean(row.snow_enabled),
    snowIntensity: Number.isFinite(intensity) ? Math.max(0, Math.min(100, Math.round(intensity))) : DEFAULT_SITE_SETTINGS.snowIntensity,
    maintenanceEnabled: Boolean(row.maintenance_enabled),
    maintenanceTitle: row.maintenance_title?.trim() || DEFAULT_SITE_SETTINGS.maintenanceTitle,
    maintenanceMessage: row.maintenance_message?.trim() || DEFAULT_SITE_SETTINGS.maintenanceMessage,
    maintenanceUntil: row.maintenance_until?.trim() ?? "",
  };
}

export async function getSiteSettings(): Promise<SiteSettings> {
  if (cache && cache.expires > Date.now()) return cache.value;

  try {
    await ensureDb();
    const row = await dbGet<SiteSettingsRow>(
      "SELECT snow_enabled, snow_intensity, maintenance_enabled, maintenance_title, maintenance_message, maintenance_until FROM site_settings WHERE id = 1",
    );
    const value = row ? normalize(row) : DEFAULT_SITE_SETTINGS;
    cache = { value, expires: Date.now() + CACHE_MS };
    return value;
  } catch {
    return DEFAULT_SITE_SETTINGS;
  }
}

export async function updateSiteSettings(settings: SiteSettings): Promise<void> {
  await ensureDb();
  await dbRun(
    `UPDATE site_settings
     SET snow_enabled = ?, snow_intensity = ?, maintenance_enabled = ?,
         maintenance_title = ?, maintenance_message = ?, maintenance_until = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE id = 1`,
    [
      settings.snowEnabled ? 1 : 0,
      settings.snowIntensity,
      settings.maintenanceEnabled ? 1 : 0,
      settings.maintenanceTitle,
      settings.maintenanceMessage,
      settings.maintenanceUntil,
    ],
  );
  invalidateSiteSettingsCache();
}
