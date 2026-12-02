export const metrikaId = 114826890;
export const analyticsConsentKey = "skm-analytics-v1";

// An allowlist excludes login, administration, Mini App, and unknown routes.
export function analyticsPath(path: string) {
  return /^\/(?:services(?:\/[a-z0-9-]+)?|contacts|politika)?$/.test(path) ? path : null;
}
