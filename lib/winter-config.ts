/**
 * Local/staging feature flags and user preference storage for Winter v2 (REL-01, CFG-02).
 * Does not replace the server-side `snowEnabled` / `snowIntensity` settings and requires no DB changes.
 */
export const WINTER_LOCAL_STORAGE_KEY = "skm.winter.scene.v1";
export const WINTER_DEBUG_STORAGE_KEY = "skm.winter.debug";

const CLEAR_SCENE_EVENT = "skm:winter-clear-scene";
type SceneClearRequest = {handled: boolean; cleared: boolean};

/** Synchronous footer command, separate from the existing visible-only API. */
export function requestWinterSceneClear(): boolean | null {
  if (typeof window === "undefined") return null;
  const detail: SceneClearRequest = {handled: false, cleared: false};
  window.dispatchEvent(new CustomEvent(CLEAR_SCENE_EVENT, {detail}));
  return detail.handled ? detail.cleared : null;
}

export function registerWinterSceneClear(clear: () => boolean): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<SceneClearRequest>).detail;
    if (!detail || detail.handled) return;
    detail.handled = true;
    detail.cleared = clear();
  };
  window.addEventListener(CLEAR_SCENE_EVENT, listener);
  return () => window.removeEventListener(CLEAR_SCENE_EVENT, listener);
}

export type WinterFeatureFlags = {
  winterHatV2: boolean;
  winterPhysicsV2: boolean;
};

let memoryLocalEnabled: boolean | null = null;

function parseFlag(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw === "") return fallback;
  const normalized = raw.trim().toLowerCase();
  if (normalized === "0" || normalized === "false" || normalized === "off") return false;
  if (normalized === "1" || normalized === "true" || normalized === "on") return true;
  return fallback;
}

export function getWinterFeatureFlags(): WinterFeatureFlags {
  return {
    winterHatV2: parseFlag(process.env.NEXT_PUBLIC_WINTER_HAT_V2, false),
    winterPhysicsV2: parseFlag(process.env.NEXT_PUBLIC_WINTER_PHYSICS_V2, false),
  };
}

/** Reads local winter preference (`skm.winter.scene.v1`). Falls back to in-memory state if storage is unavailable. */
export function readLocalWinterEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(WINTER_LOCAL_STORAGE_KEY);
    if (raw === "false" || raw === "0") return false;
    if (raw === "true" || raw === "1") return true;
  } catch {
    // Storage unavailable (private mode / blocked storage); fall back to in-memory preference.
  }
  return memoryLocalEnabled ?? true;
}

/** Persists local winter preference as a single boolean without any user identifier or network call. */
export function writeLocalWinterEnabled(enabled: boolean): void {
  memoryLocalEnabled = enabled;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(WINTER_LOCAL_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // In-memory fallback already updated.
  }
}

export function isWinterDebugEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("snowDebug") === "1") return true;
    if (params.get("snowDebug") === "0") return false;
    return window.localStorage.getItem(WINTER_DEBUG_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Precedence per CFG-02:
 * excluded route / global admin off -> local off -> OS reduced motion -> normal scene.
 */
export type EffectiveWinterMode = "off" | "reduced" | "normal";

export function resolveWinterMode(params: {
  routeExcluded: boolean;
  globalEnabled: boolean;
  localEnabled: boolean;
  reducedMotion: boolean;
}): EffectiveWinterMode {
  if (params.routeExcluded || !params.globalEnabled || !params.localEnabled) return "off";
  if (params.reducedMotion) return "reduced";
  return "normal";
}
