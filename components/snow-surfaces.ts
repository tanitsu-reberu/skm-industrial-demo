import { advancePowder, depositSnow, makeGust, snowDelta, snowLanding, windAt, type Gust, type Powder, type SnowRoof } from "@/lib/snow-physics";

type Roof = SnowRoof & {
  element: HTMLElement; bins: number[]; maximum: number; measuredTop: number;
  measuredScroll: number; fixed: boolean; eligibleAt: number; seen: boolean; dustMass: number;
};
type Flurry = { x: number; y: number; speed: number; radius: number; life: number };
const SURFACES = '[data-snow-surface="card"], button, a.smooth-button, a.smooth-card, a.skm-nav-link, nav a, [role="tab"]';
const MAX_TRACKED = 192, MAX_VISIBLE = 64, MAX_POWDER = 64, MAX_GUSTS = 8;

/** A bounded scene on the existing canvas. It never mutates React's child DOM. */
export function createSnowSurfaces(enabled: boolean, reduced: boolean) {
  const root = document.documentElement;
  const previousDecor = root.dataset.snowDecor, previousPaused = root.dataset.snowPaused;
  root.dataset.snowDecor = enabled ? "on" : "off";
  const records = new Map<HTMLElement, Roof>();
  let roofs: Roof[] = [], landingRoofs: Roof[] = [], powder: Powder[] = [], gusts: Gust[] = [], flurries: Flurry[] = [];
  let dirty = true, rescan = true, measuredAt = -1000, scrolledAt = -1000, motionUntil = 0;
  let lastPointer: { x: number; y: number; at: number } | undefined;
  let nextGustAt = 0, nextFlurryAt = 0, flurryIndex = 0, hatAngle = 0;
  let brand: HTMLElement | null = null, brandBox: DOMRect | undefined;
  let topBoundary = 0, bottomBoundary = window.innerHeight;
  const isMobile = () => window.innerWidth < 768 || window.matchMedia?.("(pointer: coarse)")?.matches === true;
  let mobile = isMobile();
  const scrollY = () => window.scrollY || 0;
  const measure = (now: number) => {
    mobile = isMobile();
    if (rescan) {
      const current = new Set(Array.from(document.querySelectorAll<HTMLElement>(SURFACES))
        .filter(el => !el.closest('[role="dialog"], [data-no-snow], [inert]') && !el.matches(':disabled, [aria-disabled="true"], .cursor-default'))
        .slice(0, MAX_TRACKED));
      for (const [el] of records) if (!current.has(el)) records.delete(el);
      for (const element of current) if (!records.has(element)) records.set(element, {
        element, bins: [], maximum: element.dataset.snowSurface === "card" ? (mobile ? 2.5 : 5) : (mobile ? 1.5 : 2.5),
        left: 0, top: 0, width: 0, measuredTop: 0, measuredScroll: 0, fixed: !!element.closest('header, .fixed'), eligibleAt: now + 650, seen: false, dustMass: 0,
      });
      brand = document.querySelector<HTMLElement>('.winter-brand'); rescan = false;
    }
    const measured = [...records.values()].map(roof => ({ roof, box: roof.element.getBoundingClientRect() }));
    brandBox = brand?.getBoundingClientRect();
    topBoundary = document.querySelector('header')?.getBoundingClientRect().bottom ?? 0;
    bottomBoundary = window.innerHeight;
    for (const nav of document.querySelectorAll('nav.fixed')) {
      const box = nav.getBoundingClientRect();
      if (box.height > 0) bottomBoundary = Math.min(bottomBoundary, box.top);
    }
    roofs = [];
    const visibility = new Map<Element, boolean>();
    const visible = (el: Element | null): boolean => {
      if (!el || el === document.body) return true;
      if (visibility.has(el)) return visibility.get(el)!;
      const style = getComputedStyle(el);
      const result = style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) >= 0.95 && visible(el.parentElement);
      visibility.set(el, result); return result;
    };
    for (const { roof, box } of measured) {
      roof.maximum = roof.element.dataset.snowSurface === "card" ? (mobile ? 2.5 : 5) : (mobile ? 1.5 : 2.5);
      roof.bins = roof.bins.map(value => Math.min(value, roof.maximum));
      roof.left = box.left; roof.top = box.top + 1; roof.width = box.width;
      roof.measuredTop = roof.top; roof.measuredScroll = scrollY();
      const bins = Math.max(8, Math.min(64, Math.ceil(box.width / 8)));
      if (!roof.bins.length) roof.bins = Array(bins).fill(0);
      // A resize preserves the existing distribution, never seeds fresh snow.
      else if (roof.bins.length !== bins) {
        const old = roof.bins; roof.bins = Array.from({ length: bins }, (_, i) => old[Math.round(i * (old.length - 1) / (bins - 1))]);
      }
      if (visible(roof.element) && box.width > 24 && box.height > 20 && box.top >= 0 && box.top < window.innerHeight + 160 && box.right > 0 && box.left < window.innerWidth && roofs.length < MAX_VISIBLE) {
        if (!roof.seen) { roof.eligibleAt = now + 650; roof.seen = true; }
        roofs.push(roof);
      }
    }
    dirty = false; measuredAt = now;
  };
  const onScroll = () => { dirty = true; scrolledAt = performance.now(); lastPointer = undefined; gusts = []; flurries = []; };
  const onResize = () => { dirty = true; rescan = true; };
  const onMutation = () => { dirty = true; rescan = true; };
  const onMotion = (event: Event) => {
    // The hat and colour feedback do not move landing surfaces. Avoid layout
    // measurements on each wind-driven hat transition.
    if (typeof Element !== 'undefined' && event.target instanceof Element && event.target.closest('.winter-hat')) return;
    const property = (event as TransitionEvent).propertyName;
    if (property && !['transform', 'opacity', 'height', 'width'].includes(property)) return;
    dirty = true; measuredAt = -1000; motionUntil = performance.now() + 700;
  };
  const onVisibility = () => {
    root.dataset.snowPaused = String(document.hidden);
    lastPointer = undefined; gusts = []; flurries = []; powder = [];
    if (!document.hidden) { dirty = true; measuredAt = -1000; }
  };
  const emit = (x: number, y: number, mass: number, vx: number, vy: number) => {
    if (mass < 0.12 || powder.length >= (mobile ? 24 : MAX_POWDER)) return false;
    const duration = 0.65 + Math.random() * 0.4;
    powder.push({ x, y, vx: vx * 0.6 + (Math.random() - 0.5) * 12, vy: Math.min(5, vy * 0.25) - 12,
      life: duration, duration, radius: Math.min(mobile ? 1.1 : 2.1, 0.6 + mass * 0.5) });
    return true;
  };
  const shed = (roof: Roof, x: number, y: number, mass: number, vx: number, vy: number) => {
    if (mass <= 0) return;
    // Small deposits must turn into visible dust too; keep a bounded emission bucket.
    roof.dustMass = Math.min(2, roof.dustMass + mass);
    if (emit(x, y, roof.dustMass, vx, vy)) roof.dustMass = 0;
  };
  const onPointerMove = (event: PointerEvent) => {
    if (reduced || event.pointerType !== 'mouse' || event.buttons || document.hidden) return;
    const now = performance.now();
    if (now - scrolledAt < 180) { lastPointer = undefined; return; }
    const point = { x: event.clientX, y: event.clientY, at: now };
    if (lastPointer && now >= nextGustAt) {
      const gust = makeGust(lastPointer, point, now - lastPointer.at, now);
      if (gust) { gusts.push(gust); gusts = gusts.slice(-MAX_GUSTS); nextGustAt = now + 45; }
    }
    // Keep an 8ms sample so high-frequency mice do not produce zero-length impulses.
    if (!lastPointer || now - lastPointer.at >= 8) lastPointer = point;
  };
  const onPointerDown = (event: PointerEvent) => {
    if (reduced || event.button !== 0 || !event.isPrimary) return;
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(SURFACES) : null;
    const roof = el ? records.get(el) : undefined;
    if (!roof || !roofs.includes(roof)) return;
    for (let i = 0; i < roof.bins.length; i++) {
      const x = roof.left + i * roof.width / (roof.bins.length - 1);
      const weight = Math.max(0, 1 - Math.abs(x - event.clientX) / 55);
      const removed = roof.bins[i] * weight * 0.18;
      roof.bins[i] -= removed; shed(roof, x, roof.top, removed, (x - event.clientX) * 0.8, 0);
    }
  };
  const observer = enabled && !reduced ? new MutationObserver(onMutation) : undefined;
  if (enabled) {
    onVisibility(); measure(performance.now());
    observer?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "aria-disabled", "inert"] });
    window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('resize', onResize, { passive: true });
    document.addEventListener('pointermove', onPointerMove, { passive: true }); document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    for (const event of ['animationstart', 'animationend', 'transitionrun', 'transitionend']) document.addEventListener(event, onMotion, true);
  }
  const land = (x: number, previousY: number, y: number, radius: number, now: number) => {
    if (!enabled || reduced || now - scrolledAt < 140) return false;
    const roof = snowLanding(x, previousY, y, radius, landingRoofs);
    if (!roof || now < roof.eligibleAt) return false;
    depositSnow(roof.bins, (x - roof.left) / roof.width, Math.min(1.5, radius * 0.7), roof.maximum);
    return true;
  };
  return {
    refresh(now: number, seconds: number) {
      if (!enabled || reduced) return;
      const dt = snowDelta(seconds);
      if (now - measuredAt >= (now < motionUntil ? 80 : dirty ? 180 : 800)) measure(now);
      for (const roof of roofs) if (!roof.fixed) roof.top = roof.measuredTop - (scrollY() - roof.measuredScroll);
      landingRoofs = roofs.filter(roof => roof.top >= 0 && roof.top < window.innerHeight && (roof.fixed || (roof.top >= topBoundary && roof.top < bottomBoundary)));
      gusts = gusts.filter(g => now - g.born < g.duration);
      for (const roof of roofs) for (let i = 0; i < roof.bins.length; i++) {
        if (roof.bins[i] <= 0.01) continue;
        const x = roof.left + i * roof.width / (roof.bins.length - 1), wind = windAt(x, roof.top, gusts, now);
        const force = Math.hypot(wind.x, wind.y), removed = roof.bins[i] * Math.min(0.18, force * dt * 0.013);
        roof.bins[i] = Math.max(0, roof.bins[i] - removed); shed(roof, x, roof.top - roof.bins[i], removed, wind.x, wind.y);
      }
      // Light visible flurries reach lower controls too, instead of silently filling them on a timer.
      if (now >= nextFlurryAt && landingRoofs.length && flurries.length < (mobile ? 4 : 12) && now - scrolledAt > 180) {
        const roof = landingRoofs[flurryIndex++ % landingRoofs.length];
        if (roof.top > 8 && roof.top < window.innerHeight && now >= roof.eligibleAt) flurries.push({
          x: roof.left + roof.width * (0.08 + Math.random() * 0.84), y: Math.max(1, roof.top - (mobile ? 16 : 28)), speed: mobile ? 14 : 24 + Math.random() * 9, radius: mobile ? 0.65 : 0.9, life: 3,
        });
        nextFlurryAt = now + (mobile ? 900 : 450);
      }
      if (brand && brandBox) {
        const wind = windAt(brandBox.left + brandBox.width / 2, brandBox.top, gusts, now);
        const next = hatAngle + (wind.x / 34 - hatAngle) * (1 - Math.exp(-7 * dt));
        if (Math.abs(next - hatAngle) > 0.015) { hatAngle = next; brand.style.setProperty('--hat-wind', `${hatAngle.toFixed(2)}deg`); brand.style.setProperty('--hat-pom-wind', `${(-hatAngle * 1.1).toFixed(2)}deg`); }
      }
    },
    land,
    wind(x: number, y: number, now: number) { return windAt(x, y, gusts, now); },
    drawPowder(context: CanvasRenderingContext2D, seconds: number, now = 0) {
      const dt = snowDelta(seconds);
      for (const roof of landingRoofs) {
        const step = (roof.width - 4) / (roof.bins.length - 1);
        for (let start = 0; start < roof.bins.length; start++) {
          if (roof.bins[start] <= 0.06) continue;
          let end = start;
          while (end + 1 < roof.bins.length && roof.bins[end + 1] > 0.06) end++;
          const left = Math.max(0, start - 1), right = Math.min(roof.bins.length - 1, end + 1);
          context.beginPath(); context.moveTo(roof.left + 2 + left * step, roof.top);
          for (let i = left; i <= right; i++) {
            const x = roof.left + 2 + i * step, y = roof.top - roof.bins[i];
            const next = roof.bins[Math.min(i + 1, right)];
            context.quadraticCurveTo(x, y, Math.min(roof.left + roof.width - 2, x + step / 2), roof.top - (roof.bins[i] + next) / 2);
          }
          context.lineTo(roof.left + 2 + right * step, roof.top); context.closePath();
          context.fillStyle = '#e9eff3'; context.globalAlpha = 0.94; context.fill(); start = end;
        }
      }
      for (const flake of flurries) {
        const previous = flake.y, wind = windAt(flake.x, flake.y, gusts, now);
        flake.x += wind.x * dt * 0.55; flake.y += flake.speed * dt; flake.life -= dt;
        if (land(flake.x, previous, flake.y, flake.radius, now)) flake.life = 0;
        if (flake.life > 0) { context.globalAlpha = (mobile ? 0.24 : 0.45) * Math.min(1, (3 - flake.life) / 0.35, flake.life / 0.35); context.fillStyle = '#f2f6fa'; context.beginPath(); context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2); context.fill(); }
      }
      flurries = flurries.filter(f => f.life > 0);
      for (const particle of powder) {
        advancePowder(particle, dt, windAt(particle.x, particle.y, gusts, now));
        context.globalAlpha = Math.max(0, particle.life / particle.duration) * (mobile ? 0.35 : 0.75);
        context.fillStyle = '#edf3f8'; context.beginPath(); context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2); context.fill();
      }
      powder = powder.filter(p => p.life > 0); context.globalAlpha = 1;
    },
    destroy() {
      observer?.disconnect();
      window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onResize);
      document.removeEventListener('pointermove', onPointerMove); document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('visibilitychange', onVisibility);
      for (const event of ['animationstart', 'animationend', 'transitionrun', 'transitionend']) document.removeEventListener(event, onMotion, true);
      brand?.style.removeProperty('--hat-wind'); brand?.style.removeProperty('--hat-pom-wind');
      if (previousDecor === undefined) delete root.dataset.snowDecor; else root.dataset.snowDecor = previousDecor;
      if (previousPaused === undefined) delete root.dataset.snowPaused; else root.dataset.snowPaused = previousPaused;
      records.clear(); roofs = []; landingRoofs = []; powder = []; gusts = []; flurries = [];
    },
  };
}
