import { analyticsPath, metrikaId } from "@/lib/analytics-policy";
import { analyticsGoalEvent, contactLinkGoal, isAnalyticsGoal } from "@/lib/analytics-events";

const site = "https://service-skm.ru";
const referringHosts = new Set([
  "yandex.ru", "ya.ru", "yandex.com", "yandex.com.tr", "yandex.by", "yandex.kz",
  "google.com", "google.ru", "maps.google.com", "maps.google.ru", "maps.yandex.ru",
  "2gis.ru", "2gis.com", "avito.ru", "profi.ru", "vk.com", "vk.ru", "t.me", "dzen.ru",
  "bing.com", "go.mail.ru", "duckduckgo.com", "chatgpt.com", "perplexity.ai",
]);

// Publish campaign codes here before using them. Never forward a free-form
// search term, a form field, an unknown parameter or a full referring URL.
const labels = {
  utm_source: ["yandex", "yandex_maps", "yandex_business", "yandex_direct", "yandex_direct_search", "ya", "direct", "2gis", "google", "google_maps", "avito", "vk", "profi", "partner", "qr"],
  utm_medium: ["cpc", "cpm", "organic", "maps", "profile", "referral", "social", "directory", "offline", "qr", "business", "paid"],
  utm_campaign: ["skm_moscow", "skm_mo", "skm_maps", "skm_service", "skm_search", "skm_vent", "skm_chiller", "skm_fancoil", "skm_diagnostics", "skm_maintenance", "56531493", "56464702", "1930414179795131299"],
  utm_content: ["profile", "website", "company", "services", "card", "cta", "service", "moscow", "oblast", "ventilation", "chiller", "fancoil"],
};
export function landingUrl(path: string, search: string) {
  if (!analyticsPath(path)) return null;
  const url = new URL(path, site);
  if (search.length > 4096) return url.href;
  const inbound = new URLSearchParams(search);
  const once = (key: string) => {
    const values = inbound.getAll(key);
    return values.length === 1 ? values[0] : "";
  };
  if (labels.utm_source.includes(once("utm_source").toLowerCase())) {
    for (const [key, values] of Object.entries(labels)) {
      const value = once(key).toLowerCase();
      if (values.includes(value)) url.searchParams.set(key, value);
    }
  }
  const yclid = once("yclid");
  if (/^[0-9]{16,22}$/.test(yclid)) url.searchParams.set("yclid", yclid);
  return url.href;
}

export function referringPage(raw: string) {
  if (!raw) return "";
  try {
    const url = new URL(raw);
    if (url.username || url.password || url.port || !/^https?:$/.test(url.protocol)) return "";
    if (url.origin === site) return analyticsPath(url.pathname) ? site + url.pathname : "";
    if (referringHosts.has(url.hostname.replace(/^www\./, ""))) return url.origin + "/";
  } catch { /* No attribution is preferable to a malformed URL. */ }
  return "";
}

type Metrika = ((...args: unknown[]) => void) & { a?: unknown[][]; l?: number };
declare global { interface Window { ym?: Metrika } }
type Measurement = { kind: "hit"; url: string; referer: string } | { kind: "goal"; name: string };

// One instance per consenting public document. Route transitions neither
// reload tag.js nor discard goals recorded during its initial download.
export function startAnalytics(nonce: string) {
  let active = true;
  let loaded = false;
  let initialized = false;
  let previousPath = "";
  const pending: Measurement[] = [];
  const allowed = () => active && analyticsPath(window.location.pathname) !== null;
  const ym: Metrika = window.ym ?? Object.assign((...args: unknown[]) => { ym.a?.push(args); }, { a: [] as unknown[][], l: Date.now() });
  window.ym = ym;

  function send(item: Measurement) {
    if (!allowed()) return;
    if (!loaded) {
      if (pending.length < 40) pending.push(item);
      return;
    }
    try {
      if (item.kind === "hit") {
        if (!initialized) {
          window.ym?.(metrikaId, "init", { defer: true, url: item.url, referrer: item.referer,
            webvisor: false, clickmap: false, trackLinks: false, trackHash: false,
            ecommerce: false, accurateTrackBounce: false, sendTitle: false, disableYtm: true });
          initialized = true;
        }
        window.ym?.(metrikaId, "hit", item.url, { title: "", referer: item.referer });
      } else if (initialized) {
        window.ym?.(metrikaId, "reachGoal", item.name);
      }
    } catch { /* A third-party failure cannot affect the request form. */ }
  }

  const goal = (event: Event) => {
    if (event instanceof CustomEvent && isAnalyticsGoal(event.detail)) send({ kind: "goal", name: event.detail });
  };
  const click = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest("a[href]");
    const name = contactLinkGoal(link?.getAttribute("href") ?? "");
    if (name) send({ kind: "goal", name });
  };
  const script = document.createElement("script");
  script.src = "https://mc.yandex.ru/metrika/tag.js?id=" + metrikaId;
  script.async = true;
  script.nonce = nonce;
  script.referrerPolicy = "no-referrer";
  script.onload = () => {
    if (!allowed()) return;
    loaded = true;
    for (const item of pending.splice(0)) send(item);
  };
  script.onerror = () => { active = false; pending.length = 0; };
  window.addEventListener(analyticsGoalEvent, goal);
  document.addEventListener("click", click, true);
  try {
    document.head.appendChild(script);
  } catch {
    // Privacy extensions may block insertion rather than fire onerror.
    active = false;
  }

  return {
    view(path: string) {
      if (!allowed() || path !== window.location.pathname || previousPath === path) return;
      const url = landingUrl(path, previousPath ? "" : window.location.search);
      if (!url) return;
      const referer = previousPath ? site + previousPath : referringPage(document.referrer);
      previousPath = path;
      send({ kind: "hit", url, referer });
    },
    stop() {
      active = false;
      pending.length = 0;
      script.onload = script.onerror = null;
      script.remove();
      window.removeEventListener(analyticsGoalEvent, goal);
      document.removeEventListener("click", click, true);
      try { if (initialized) window.ym?.(metrikaId, "destruct"); } catch { /* Unload anyway. */ }
    },
  };
}
