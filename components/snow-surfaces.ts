import { accumulateSnow, advancePowder, shedSnow, snowLanding, type Powder, type SnowRoof } from "@/lib/snow-physics";

type Roof = SnowRoof & { element: HTMLElement; fill: number; painted: number; lastTouch: number };
const MAX_ROOFS = 40;
const MAX_POWDER = 24;

/** One controller for the existing canvas, never one animation loop per card. */
export function createSnowSurfaces(enabled: boolean, reduced: boolean) {
  const root = document.documentElement;
  const previousDecor = root.dataset.snowDecor;
  const previousPaused = root.dataset.snowPaused;
  root.dataset.snowDecor = enabled ? "on" : "off";
  const records = new Map<HTMLElement, Roof>();
  let roofs: Roof[] = [], powder: Powder[] = [];
  let dirty = true, rescan = true, measuredAt = -1000, scrolledAt = -1000;

  const paint = (roof: Roof) => {
    if (Math.abs(roof.fill - roof.painted) < 0.012) return;
    roof.element.style.setProperty("--snow-fill", roof.fill.toFixed(3));
    roof.painted = roof.fill;
  };
  const measure = () => {
    if (rescan) {
      const current = new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-snow-surface]"))
        .filter(element => !element.closest('[role="dialog"], [data-no-snow]') && !element.matches(":disabled"))
        .slice(0, MAX_ROOFS));
      for (const [element] of records) if (!current.has(element)) {
        element.style.removeProperty("--snow-fill"); records.delete(element);
      }
      for (const element of current) if (!records.has(element)) records.set(element, {
        element, fill: 0.42, painted: -1, lastTouch: -1000, left: 0, top: 0, width: 0,
      });
      rescan = false;
    }
    // Read all geometry before writing styles; no per-flake layout reads.
    const measured = [...records.values()].map(roof => ({ roof, box: roof.element.getBoundingClientRect() }));
    roofs = [];
    for (const { roof, box } of measured) {
      roof.left = box.left; roof.top = box.top + 1; roof.width = box.width;
      if (box.width > 35 && box.height > 20 && box.top >= 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth) roofs.push(roof);
    }
    for (const { roof } of measured) paint(roof);
    dirty = false;
  };
  const onScroll = () => { dirty = true; scrolledAt = performance.now(); };
  const onResize = () => { dirty = true; };
  const onMutation = () => { dirty = true; rescan = true; };
  const onMotionEnd = () => { dirty = true; };
  const onVisibility = () => { root.dataset.snowPaused = String(document.hidden); };
  const interact = (event: PointerEvent) => {
    if (reduced || (!event.isPrimary && event.pointerType !== "mouse")) return;
    const element = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-snow-surface]") : null;
    const roof = element ? records.get(element) : undefined;
    if (!roof || (event.type === "pointerover" && (event.pointerType !== "mouse" || (event.relatedTarget instanceof Node && element?.contains(event.relatedTarget))))) return;
    const now = performance.now();
    if (now - roof.lastTouch < 180) return;
    roof.lastTouch = now;
    const box = roof.element.getBoundingClientRect();
    const pressed = event.type === "pointerdown";
    const count = pressed ? 7 : 4;
    const oldFill = roof.fill;
    roof.fill = shedSnow(oldFill, pressed); paint(roof);
    for (let index = 0; index < count && powder.length < MAX_POWDER; index++) {
      const duration = 0.45 + Math.random() * 0.3;
      powder.push({ x: box.left + box.width * (0.12 + Math.random() * 0.76), y: box.top + 2,
        vx: (Math.random() - 0.5) * 56, vy: -10 - Math.random() * 22,
        life: duration, duration, radius: 0.8 + oldFill * Math.random() * 1.8 });
    }
  };
  const observer = enabled && !reduced ? new MutationObserver(onMutation) : undefined;
  if (enabled) {
    onVisibility();
    measure();
    observer?.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("pointerover", interact, { passive: true });
    document.addEventListener("pointerdown", interact, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("animationend", onMotionEnd, true);
    document.addEventListener("transitionend", onMotionEnd, true);
  }
  return {
    refresh(now: number, delta: number) {
      if (!enabled || reduced) return;
      if (now - measuredAt >= (dirty ? 180 : 1000)) { measure(); measuredAt = now; }
      for (const roof of roofs) { roof.fill = accumulateSnow(roof.fill, delta); paint(roof); }
    },
    land(x: number, previousY: number, y: number, radius: number, now: number) {
      if (!enabled || reduced || now - scrolledAt < 140) return false;
      const roof = snowLanding(x, previousY, y, radius, roofs);
      if (!roof) return false;
      roof.fill = accumulateSnow(roof.fill, 0, true); paint(roof);
      return true;
    },
    drawPowder(context: CanvasRenderingContext2D, delta: number) {
      for (const particle of powder) {
        advancePowder(particle, delta);
        context.globalAlpha = Math.max(0, particle.life / particle.duration) * 0.8;
        context.fillStyle = "#edf5ff";
        context.beginPath(); context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2); context.fill();
      }
      powder = powder.filter(particle => particle.life > 0);
      context.globalAlpha = 1;
    },
    destroy() {
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onResize);
      document.removeEventListener("pointerover", interact); document.removeEventListener("pointerdown", interact);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("animationend", onMotionEnd, true);
      document.removeEventListener("transitionend", onMotionEnd, true);
      for (const element of records.keys()) element.style.removeProperty("--snow-fill");
      if (previousDecor === undefined) delete root.dataset.snowDecor;
      else root.dataset.snowDecor = previousDecor;
      if (previousPaused === undefined) delete root.dataset.snowPaused;
      else root.dataset.snowPaused = previousPaused;
      records.clear(); roofs = []; powder = [];
    },
  };
}
