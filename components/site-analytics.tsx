"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { analyticsConsentKey, analyticsPath, analyticsSettingsEvent, createAnalyticsConsent, readAnalyticsConsent } from "@/lib/analytics-policy";
import { startAnalytics } from "@/lib/analytics-traffic";

export function SiteAnalytics({ nonce }: { nonce: string }) {
  const pathname = usePathname();
  const publicPath = analyticsPath(pathname);
  const [choice, setChoice] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState(false);
  const bannerRef = useRef<HTMLElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const read = () => {
      try {
        const raw = localStorage.getItem(analyticsConsentKey);
        const consent = readAnalyticsConsent(raw);
        setChoice(consent?.choice ?? null);
        if (consent && raw === consent.choice) {
          try { localStorage.setItem(analyticsConsentKey, JSON.stringify(consent)); } catch { /* Honor the previous choice for this visit. */ }
        }
      } catch { setChoice(null); }
      setReady(true);
    };
    read();
    const openSettings = () => {
      returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setSettings(true);
    };
    window.addEventListener("storage", read);
    window.addEventListener(analyticsSettingsEvent, openSettings);
    return () => {
      window.removeEventListener("storage", read);
      window.removeEventListener(analyticsSettingsEvent, openSettings);
    };
  }, []);

  useEffect(() => {
    if (settings) bannerRef.current?.focus();
  }, [settings]);

  const enabled = choice === "allow" && publicPath !== null;
  const startedHere = useRef(false);
  const visit = useRef<ReturnType<typeof startAnalytics> | null>(null);

  useEffect(() => {
    if (!enabled) {
      // Unload the SDK on withdrawal (also from another tab) or a private route.
      if (startedHere.current) {
        startedHere.current = false;
        window.location.reload();
      }
      return;
    }
    const current = startAnalytics(nonce);
    startedHere.current = true;
    visit.current = current;
    return () => {
      current.stop();
      visit.current = null;
    };
  }, [enabled, nonce]);

  useEffect(() => {
    if (enabled && publicPath) visit.current?.view(publicPath);
  }, [enabled, nonce, publicPath]);

  function choose(value: "allow" | "deny") {
    try { localStorage.setItem(analyticsConsentKey, JSON.stringify(createAnalyticsConsent(value))); } catch { /* This visit only. */ }
    setChoice(value);
    setSettings(false);
    if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
  }

  if (!ready || !publicPath) return null;
  if (choice && !settings) return null;
  return <section ref={bannerRef} tabIndex={-1} aria-label="Настройки аналитики" className="fixed bottom-20 left-3 right-3 z-50 mx-auto max-w-xl rounded-2xl border border-border bg-surface p-5 shadow-xl outline-none md:bottom-4">
    <p className="font-semibold text-white">Статистика посещений</p>
    <p className="mt-2 text-sm text-muted">С вашего согласия Яндекс Метрика использует cookie и учитывает посещённые страницы, источники переходов, рекламные метки и отправку заявки. Без записи содержимого форм и сеансов. Можно отказаться — сайт продолжит работать. <a className="underline" href="/politika">Политика обработки данных</a></p>
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-medium text-white" onClick={() => choose("allow")}>Разрешить аналитику</button>
      <button type="button" className="min-h-11 rounded-lg border border-border px-4 text-white" onClick={() => choose("deny")}>Без аналитики</button>
    </div>
  </section>;
}
