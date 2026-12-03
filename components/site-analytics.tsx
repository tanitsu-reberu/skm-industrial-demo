"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { analyticsConsentKey, analyticsPath, analyticsSettingsEvent, createAnalyticsConsent, readAnalyticsConsent, metrikaId } from "@/lib/analytics-policy";
import { analyticsGoalEvent, contactLinkGoal, isAnalyticsGoal } from "@/lib/analytics-events";

type Metrika = ((...args: unknown[]) => void) & { a?: unknown[][]; l?: number };
declare global { interface Window { ym?: Metrika } }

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

  useEffect(() => {
    // A client-side navigation must not retain a third-party library in admin.
    if (!publicPath && window.ym) {
      window.location.reload();
      return;
    }
    if (!publicPath || choice !== "allow") return;
    let active = true;
    let initialized = false;
    const pendingGoals: string[] = [];
    const trackGoal = (name: string) => {
      if (!active) return;
      if (initialized) window.ym?.(metrikaId, "reachGoal", name);
      else if (pendingGoals.length < 10) pendingGoals.push(name);
    };
    const ym: Metrika = window.ym ?? Object.assign((...args: unknown[]) => { ym.a?.push(args); }, { a: [] as unknown[][], l: Date.now() });
    window.ym = ym;
    const script = document.createElement("script");
    script.src = `https://mc.yandex.ru/metrika/tag.js?id=${metrikaId}`;
    script.async = true;
    script.nonce = nonce;
    script.referrerPolicy = "no-referrer";
    script.onload = () => {
      if (!active) return;
      window.ym?.(metrikaId, "init", { defer: true, url: `https://service-skm.ru${publicPath}`, referrer: "", webvisor: false, clickmap: false, trackLinks: false, trackHash: false, ecommerce: false, accurateTrackBounce: false, sendTitle: false, disableYtm: true });
      window.ym?.(metrikaId, "hit", `https://service-skm.ru${publicPath}`, { title: "", referer: "" });
      initialized = true;
      for (const name of pendingGoals.splice(0)) trackGoal(name);
    };
    const goal = (event: Event) => {
      if (active && event instanceof CustomEvent && isAnalyticsGoal(event.detail)) {
        trackGoal(event.detail);
      }
    };
    const click = (event: MouseEvent) => {
      if (!active || !(event.target instanceof Element)) return;
      const link = event.target.closest("a[href]");
      const name = contactLinkGoal(link?.getAttribute("href") ?? "");
      if (name) trackGoal(name);
    };
    window.addEventListener(analyticsGoalEvent, goal);
    document.addEventListener("click", click, true);
    document.head.appendChild(script);
    return () => {
      active = false;
      pendingGoals.length = 0;
      script.onload = null;
      script.remove();
      window.removeEventListener(analyticsGoalEvent, goal);
      document.removeEventListener("click", click, true);
      if (initialized) window.ym?.(metrikaId, "destruct");
    };
  }, [choice, nonce, publicPath]);

  function choose(value: "allow" | "deny") {
    try { localStorage.setItem(analyticsConsentKey, JSON.stringify(createAnalyticsConsent(value))); } catch { /* This visit only. */ }
    setChoice(value);
    setSettings(false);
    if (returnFocusRef.current?.isConnected) returnFocusRef.current.focus();
    // Reload on withdrawal to remove the third-party library from this document.
    if (value === "deny" && window.ym) window.location.reload();
  }

  if (!ready || !publicPath) return null;
  if (choice && !settings) return null;
  return <section ref={bannerRef} tabIndex={-1} aria-label="Настройки аналитики" className="fixed bottom-20 left-3 right-3 z-50 mx-auto max-w-xl rounded-2xl border border-border bg-surface p-5 shadow-xl outline-none md:bottom-4">
    <p className="font-semibold text-white">Статистика посещений</p>
    <p className="mt-2 text-sm text-muted">С вашего согласия Яндекс Метрика использует cookie и данные о посещении для статистики сайта. Без записи форм и сеансов. Можно отказаться — сайт продолжит работать. <a className="underline" href="/politika">Политика обработки данных</a></p>
    <div className="mt-4 flex flex-wrap gap-3">
      <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-medium text-white" onClick={() => choose("allow")}>Разрешить аналитику</button>
      <button type="button" className="min-h-11 rounded-lg border border-border px-4 text-white" onClick={() => choose("deny")}>Без аналитики</button>
    </div>
  </section>;
}
