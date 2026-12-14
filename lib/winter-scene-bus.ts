import { readLocalWinterEnabled, writeLocalWinterEnabled } from "@/lib/winter-config";
import type { MassLedger } from "@/lib/snow-physics";

export type WinterDebugSnapshot = {
  seed: number;
  intensity: number;
  simClock: number;
  tSteady: number | null;
  profileTier: number;
  fps: number;
  rasterPixels: number;
  bgCount: number;
  ambientCount?: number;
  fgCount: number;
  dustCount: number;
  trackedSurfaces: number;
  eligibleSurfaces: number;
  frozenSurfaces: number;
  budgetExcludedSurfaces: number;
  evictions: number;
  geometryReads: number;
  cpuP95Ms: number;
  discardedTime: number;
  ledger: MassLedger;
  ledgerError: number;
};

export interface SceneCommands {
  clearVisible(): void;
  setLocalEnabled(value: boolean): void;
  invalidateGeometry(reason: "resize" | "scroll" | "reveal" | "filter"): void;
  getDebugSnapshot(): WinterDebugSnapshot | null;
}

let activeScene: SceneCommands | null = null;
const localListeners = new Set<(enabled: boolean) => void>();

export function registerSnowScene(commands: SceneCommands): void {
  activeScene = commands;
}

export function unregisterSnowScene(commands: SceneCommands): void {
  if (activeScene === commands) activeScene = null;
}

export function clearVisibleSnow(): boolean {
  if (!activeScene) return false;
  activeScene.clearVisible();
  return true;
}

export function invalidateSnowGeometry(reason: "resize" | "scroll" | "reveal" | "filter"): void {
  activeScene?.invalidateGeometry(reason);
}

export function getSnowDebugSnapshot(): WinterDebugSnapshot | null {
  return activeScene ? activeScene.getDebugSnapshot() : null;
}

export function getLocalWinterPreference(): boolean {
  return readLocalWinterEnabled();
}

export function setLocalWinterPreference(enabled: boolean): void {
  writeLocalWinterEnabled(enabled);
  activeScene?.setLocalEnabled(enabled);
  for (const listener of localListeners) listener(enabled);
}

export function subscribeLocalWinterPreference(listener: (enabled: boolean) => void): () => void {
  localListeners.add(listener);
  return () => {
    localListeners.delete(listener);
  };
}

// One bounded final summary survives teardown for regression/diagnostic inspection.
let lastClosedLedger: MassLedger | null = null;
export function recordClosedSnowLedger(ledger: MassLedger): void {
  lastClosedLedger = { ...ledger, clearedByReason: { ...ledger.clearedByReason } };
}
export function getLastClosedSnowLedger(): MassLedger | null {
  return lastClosedLedger ? { ...lastClosedLedger, clearedByReason: { ...lastClosedLedger.clearedByReason } } : null;
}
