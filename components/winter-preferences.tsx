"use client";

import { useEffect, useState } from "react";
import { requestWinterSceneClear } from "@/lib/winter-config";
import {
  clearVisibleSnow,
  getLocalWinterPreference,
  setLocalWinterPreference,
  subscribeLocalWinterPreference,
} from "@/lib/winter-scene-bus";

type WinterPreferencesProps = {
  globalEnabled: boolean;
};

/**
 * INT-03 / CFG-02: Accessible footer controls for winter scene preferences.
 * Separate from cookie/analytics consent; touch targets >= 44x44 CSS px; preserves focus.
 */
export function WinterPreferences({ globalEnabled }: WinterPreferencesProps) {
  const [localEnabled, setLocalEnabled] = useState(true);
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => {
    setLocalEnabled(getLocalWinterPreference());
    return subscribeLocalWinterPreference(setLocalEnabled);
  }, []);

  if (!globalEnabled) return null;

  const handleClear = () => {
    const cleared = requestWinterSceneClear();
    if (cleared !== null) {
      setStatusMessage(cleared ? "Снег убран" : "Очистка сейчас недоступна");
    } else {
      setStatusMessage(clearVisibleSnow() ? "Видимый снег убран" : "Очистка сейчас недоступна");
    }
  };

  const handleToggle = () => {
    const next = !localEnabled;
    setLocalWinterPreference(next);
    setLocalEnabled(next);
    setStatusMessage(next ? "Зимнее оформление включено" : "Зимнее оформление выключено");
  };

  return (
    <div
      data-no-snow=""
      role="group"
      aria-label="Настройки зимнего оформления"
      className="flex flex-wrap items-center gap-2 pt-1 sm:justify-end"
    >
      <button
        type="button"
        onClick={handleClear}
        disabled={!localEnabled}
        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md border border-border/80 bg-card/70 px-3 text-xs text-muted transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:opacity-50"
      >
        Очистить снег
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={localEnabled}
        onClick={handleToggle}
        className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-md border border-border/80 bg-card/70 px-3 text-xs text-muted transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span>Новый год</span>
        <span
          aria-hidden="true"
          className={localEnabled ? "font-medium text-white" : "text-muted"}
        >
          {localEnabled ? "Вкл" : "Выкл"}
        </span>
      </button>
      <span role="status" aria-live="polite" className="sr-only">
        {statusMessage}
      </span>
    </div>
  );
}
