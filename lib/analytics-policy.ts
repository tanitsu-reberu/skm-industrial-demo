export const metrikaId = 114826890;
export const analyticsConsentKey = "skm-analytics-v1";
export const analyticsSettingsEvent = "skm:analytics-settings";
export const analyticsConsentTtlMs = 30 * 24 * 60 * 60 * 1000;
export type AnalyticsChoice = "allow" | "deny";

export function createAnalyticsConsent(choice: AnalyticsChoice, now = Date.now()) {
  return { choice, expiresAt: now + analyticsConsentTtlMs };
}

export function readAnalyticsConsent(raw: string | null, now = Date.now()) {
  // Preserve existing choices while upgrading their indefinite storage format.
  if (raw === "allow" || raw === "deny") return createAnalyticsConsent(raw, now);
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (value && typeof value === "object" && "choice" in value && "expiresAt" in value
      && (value.choice === "allow" || value.choice === "deny")
      && typeof value.expiresAt === "number" && Number.isSafeInteger(value.expiresAt) && value.expiresAt > now
      && value.expiresAt <= now + analyticsConsentTtlMs) {
      return { choice: value.choice, expiresAt: value.expiresAt };
    }
  } catch { /* Invalid/expired consent means analytics stay disabled. */ }
  return null;
}

// An allowlist excludes login, administration, Mini App, and unknown routes.
export function analyticsPath(path: string) {
  // CMS service slugs can start with a digit. Article slugs are editorial.
  return /^\/(?:services(?:\/[a-z0-9-]{1,128})?|polezno(?:\/[a-z][a-z0-9-]{0,127})?|contacts|politika)?$/.test(path) ? path : null;
}
