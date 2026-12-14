import {
  advancePowder,
  binHeight,
  buildRoundedContour,
  isAxisAlignedSnowTransform,
  createMassLedger,
  createSurfaceState,
  ledgerDiscrepancy,
  ledgerRecordCleared,
  breezeAt,
  makeGust,
  arrivalScale,
  smoothPointerSpeed,
  planAndDeposit,
  rebinSurfaceConservative,
  releasePendingRoundRobin,
  snowDelta,
  springStep,
  surfaceContourOffsetAt,
  surfaceHeightAt,
  sweptLanding,
  totalSurfaceMass,
  windAt,
  type ClearReason,
  type Gust,
  type MassLedger,
  type MassU,
  type Powder,
  type SurfaceDepth,
  type SurfaceState,
} from "@/lib/snow-physics";

/** Shared bounded read batch for both selectable renderers. Plain document
 * rects follow document scroll; sticky/fixed/inner-scroll/motion use real rects.
 * Entries live only until the next full batch, not for removed generations. */
export function createWinterGeometryCache() {
  const rects = new Map<Element, { box: DOMRect; x: number; y: number; dynamic: boolean }>();
  const styles = new Map<Element, CSSStyleDeclaration>();
  const moving = new Map<Element, number>();
  const layoutMoving = new Map<Element, Map<string, number>>();
  let lastBatch = -Infinity, reads = 0;
  const style = (element: Element): CSSStyleDeclaration => {
    let value = styles.get(element);
    if (!value) {
      const current = getComputedStyle(element);
      // ComputedStyle is live in browsers: retain a snapshot, not its lazy reads.
      value = Object.fromEntries(["display", "visibility", "opacity", "transform", "transformOrigin", "position", "overflow", "overflowX", "overflowY", "borderTopLeftRadius"].map(key => [key, current[key as keyof CSSStyleDeclaration]])) as unknown as CSSStyleDeclaration;
      styles.set(element, value);
    }
    return value;
  };
  const dynamic = (element: Element) => {
    let node: Element | null = element;
    for (let depth = 0; node && depth < 32; depth++, node = node.parentElement) {
      if (node === document.body) break;
      const css = style(node);
      if (/^(fixed|sticky)$/.test(css.position)) return true;
    }
    return false;
  };
  const affected = (root: Element, element: Element) => root === element || root.contains(element);
  return {
    style,
    reads: () => reads,
    rect(element: Element): DOMRect {
      let cached = rects.get(element);
      if (!cached) {
        reads++;
        const box = element.getBoundingClientRect();
        cached = { box: { left: box.left, top: box.top, width: box.width, height: box.height,
          right: box.right ?? box.left + box.width, bottom: box.bottom ?? box.top + box.height,
          x: box.left, y: box.top } as DOMRect, x: window.scrollX || 0, y: window.scrollY || 0, dynamic: dynamic(element) };
        rects.set(element, cached);
      }
      if (cached.dynamic) return cached.box;
      const dx = (window.scrollX || 0) - cached.x, dy = (window.scrollY || 0) - cached.y;
      if (!dx && !dy) return cached.box;
      return { x: cached.box.left - dx, y: cached.box.top - dy, width: cached.box.width, height: cached.box.height, left: cached.box.left - dx, right: cached.box.right - dx, top: cached.box.top - dy, bottom: cached.box.bottom - dy } as DOMRect;
    },
    visibleRect(element: Element): { left: number; top: number; right: number; bottom: number; width: number; height: number } | null {
      const box = this.rect(element);
      const own = style(element);
      if (own.visibility === "hidden" || own.visibility === "collapse") return null;
      let left = Math.max(0, box.left), top = Math.max(0, box.top);
      let right = Math.min(window.innerWidth, box.right), bottom = Math.min(window.innerHeight, box.bottom);
      let node: Element | null = element;
      for (let depth = 0; node && node !== document.body && depth < 32; depth++, node = node.parentElement) {
        const css = style(node);
        if (css.display === "none" || Number(css.opacity) === 0) return null;
        if (node !== element) {
          const clipX = /(hidden|clip|auto|scroll)/.test(css.overflowX || css.overflow || "");
          const clipY = /(hidden|clip|auto|scroll)/.test(css.overflowY || css.overflow || "");
          if (clipX || clipY) {
            const clip = this.rect(node);
            if (clipX) { left = Math.max(left, clip.left); right = Math.min(right, clip.right); }
            if (clipY) { top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom); }
          }
        }
      }
      return right > left && bottom > top ? { left, top, right, bottom, width: right - left, height: bottom - top } : null;
    },
    begin(now: number, full: boolean) {
      if (full) { rects.clear(); styles.clear(); }
      if (now === lastBatch && !full) return;
      lastBatch = now;
      // Changing an answer's grid/height moves following siblings and whole
      // sections, not only descendants of the transitioning element. Refresh
      // their layout boxes for the duration of that transition, once per batch.
      if (layoutMoving.size) {
        rects.clear();
        for (const [element, properties] of layoutMoving) {
          for (const [property, until] of properties) if (now >= until) properties.delete(property);
          if (!properties.size || element.isConnected === false) layoutMoving.delete(element);
        }
      }
      for (const [root, until] of moving) {
        for (const element of rects.keys()) if (affected(root, element)) rects.delete(element);
        for (const element of styles.keys()) if (affected(root, element)) styles.delete(element);
        if (now >= until || root.isConnected === false) moving.delete(root);
      }
    },
    scroll(event?: Event) {
      const root = typeof Element !== "undefined" && event?.target instanceof Element ? event.target : null;
      for (const [element, cached] of rects) if (cached.dynamic || (root && affected(root, element))) rects.delete(element);
      lastBatch = -Infinity;
    },
    motion(event: Event, now: number) {
      if (typeof Element !== "undefined" && event.target instanceof Element) {
        if (moving.size >= 256 && !moving.has(event.target)) moving.delete(moving.keys().next().value!);
        moving.set(event.target, /end|cancel/.test(event.type) ? now : Infinity);
        const property = (event as TransitionEvent).propertyName;
        if (["height", "width", "grid-template-rows", "grid-template-columns"].includes(property)) {
          if (layoutMoving.size >= 256 && !layoutMoving.has(event.target)) layoutMoving.delete(layoutMoving.keys().next().value!);
          const properties = layoutMoving.get(event.target) ?? new Map<string, number>();
          properties.set(property, /end|cancel/.test(event.type) ? now : Infinity);
          layoutMoving.set(event.target, properties);
        }
      }
      lastBatch = -Infinity;
    },
    clear() { rects.clear(); styles.clear(); moving.clear(); layoutMoving.clear(); },
  };
}

/** Active timeline never catches up paused intervals or moves backwards. */
export function createWinterActiveClock() {
  let wall = performance.now(), active = wall, paused = false;
  return {
    pause(next: boolean, now: number) {
      if (next !== paused) { wall = Math.max(wall, now); paused = next; }
    },
    now(now: number) {
      const next = Math.max(wall, now);
      if (!paused) active += next - wall;
      wall = next;
      return active;
    },
    isPaused: () => paused,
  };
}

type RoofRecord = {
  element: HTMLElement;
  state: SurfaceState;
  fixed: boolean;
  eligibleAt: number;
  stablePaints: number;
  lastRectTop: number;
  lastRectLeft: number;
  lastSeenAt: number;
  visibleArea: number;
  distToCenter: number;
  dustMass: number;
  clip?: { left: number; top: number; right: number; bottom: number };
  landings: number;
  clearStartBins?: Float32Array;
  clearStartPending?: MassU;
  hoverInside?: boolean;
  hoverExitedAt?: number;
  hoverShedAt?: number;
  hoverPoint?: {x: number; y: number};
  sweepAt?: number;
  settleUntil?: number;
  lastInteraction?: {kind: "entry" | "sweep" | "press" | "tap" | "keyboard"; removedMass: number; remainingMass: number; particles: number; at: number};
};

const SURFACES = '[data-snow-surface], .smooth-card, button, a.smooth-button, a.skm-nav-link, nav a, [role="tab"]';
// A modal pauses the entire canvas consistently; ordinary form buttons remain eligible.
const EXCLUDED_ANCESTORS = '[data-no-snow], [inert], #mobile-navigation';
const EXCLUDED_SELF = ':disabled, [aria-disabled="true"], .cursor-default, input, textarea, select, [data-no-snow]';

export const MAX_TRACKED = 192;
export const MAX_VISIBLE = 64;
export const MAX_POWDER_DESKTOP = 64;
export const MAX_POWDER_MOBILE = 24;
export const MAX_GUSTS = 8;
const CLEAR_DURATION_MS = 450;

function inferDepth(el: HTMLElement): SurfaceDepth {
  const marker = el.dataset?.snowSurface;
  if (marker === "card" || marker === "block") return "blocks";
  if (marker === "control" || marker === "cta" || marker === "nav") return "controls";
  return el.tagName === "BUTTON" || el.tagName === "A" ? "controls" : "blocks";
}

function inferMaxHeight(el: HTMLElement, mobile: boolean, boxHeight: number): number {
  const marker = el.dataset?.snowSurface;
  const isCard = marker === "card" || marker === "block" || el.tagName === "DIV";
  const base = isCard ? (mobile ? 2.5 : 4) : (mobile ? 1.5 : 2.5);
  // Protect label area (MASS-01): require at least 2 px clearance above label/content
  const clearance = Math.max(0, boxHeight - 20);
  return Math.min(base, clearance);
}

/** A bounded scene on the existing canvas. It never mutates React's child DOM. */
export function createSnowSurfaces(enabled: boolean, reduced: boolean) {
  const geometry = createWinterGeometryCache();
  const clock = createWinterActiveClock();
  const root = document.documentElement;
  const previousDecor = root.dataset.snowDecor;
  const previousPaused = root.dataset.snowPaused;
  root.dataset.snowDecor = enabled ? "on" : "off";

  const records = new Map<HTMLElement, RoofRecord>();
  const positionHosts = new Map<HTMLElement, { value: string; priority: string; count: number }>();
  const guardPositionHost = (host: HTMLElement) => {
    if (positionHosts.has(host)) return true;
    // Relative positioning has no normal-flow displacement, but must not
    // reanchor an existing absolute descendant whose containing block is
    // outside this scroll root. Descendants with their own inner CB are safe.
    const descendants = host.querySelectorAll<HTMLElement>("*");
    if (descendants.length > 512) return false;
    for (const child of descendants) {
      if (child.hasAttribute("data-snow-cap") || geometry.style(child).position !== "absolute") continue;
      const parent = child.offsetParent;
      if (!parent || !host.contains(parent)) return false;
    }
    const saved = { value: host.style.getPropertyValue("position"), priority: host.style.getPropertyPriority("position"), count: 0 };
    host.style.setProperty("position", "relative", saved.priority);
    if (getComputedStyle(host).position !== "relative") {
      if (saved.value) host.style.setProperty("position", saved.value, saved.priority);
      else host.style.removeProperty("position");
      return false;
    }
    positionHosts.set(host, saved);
    return true;
  };
  const releasePositionHost = (host: HTMLElement) => {
    const saved = positionHosts.get(host);
    if (!saved || --saved.count > 0) return;
    // A caller may change its own style while snow is active. Never restore
    // over a value/priority that is no longer the one we installed.
    if (host.style.getPropertyValue("position") === "relative" && host.style.getPropertyPriority("position") === saved.priority) {
      if (saved.value) host.style.setProperty("position", saved.value, saved.priority);
      else host.style.removeProperty("position");
    }
    positionHosts.delete(host);
  };
  // Caps belong to the document's composited scroll tree, not the fixed
  // particle canvas. A compositor scroll may happen without another JS frame.
  const capLayers = new Map<RoofRecord, { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D; host: HTMLElement; mirrors: Map<Animation, Animation>; sig?: number; paintedAt?: number }>();
  const removeCapLayer = (rec: RoofRecord) => {
    const layer = capLayers.get(rec);
    if (layer) {
      for (const mirror of layer.mirrors.values()) mirror.cancel();
      layer.canvas.remove(); releasePositionHost(layer.host);
    }
    capLayers.delete(rec);
  };
  const clearCapLayers = () => { for (const rec of capLayers.keys()) removeCapLayer(rec); };
  const keyToRecord = new Map<string, RoofRecord>();
  let nextGeneration = 1;
  let activeRecords: RoofRecord[] = [];
  let activeStates: SurfaceState[] = [];
  let landingStates: SurfaceState[] = [];
  let powder: Powder[] = [];
  let gusts: Gust[] = [];
  let pendingCursor = 0;
  let boundaryCursor = 0;

  const ledger: MassLedger = createMassLedger(0);
  let totalPending: MassU = 0;
  let evictions = 0;
  let frozenCount = 0;
  let budgetExcludedCount = 0;

  let dirty = true;
  let rescan = true;
  let measuredAt = -1000;
  let scrolledAt = -1000;
  let motionUntil = 0;
  let modalOpen = false;
  let contactDialog: HTMLElement | null = null;
  let powderContext: HTMLElement | null = null;
  let lastPointer: { x: number; y: number; at: number } | undefined;
  let mousePosition: {x: number; y: number} | undefined;
  let tapCandidate: { id: number; x: number; y: number; target: EventTarget | null } | undefined;
  let lastTappedEl: HTMLElement | null = null;
  let nextGustAt = 0;
  let breezeTime = 0;
  let pointerSpeed = 0;
  let pointerSpeedAt = -Infinity;

  // Damped spring for hat wind (MOT-01: omega = 10, zeta = 0.8)
  let hatAngle = 0;
  let hatVel = 0;
  let pomAngle = 0;
  let pomVel = 0;
  let brand: HTMLElement | null = null;
  let brandBox: DOMRect | undefined;
  let headerElement: Element | null = null;
  let fixedNavElements: Element[] = [];
  let topBoundary = 0;
  let bottomBoundary = window.innerHeight;
  const MASK_LIMIT = 256;
  let protectedElements: Element[] = [];
  let contentElements: Element[] = [];

  // Clear-visible animation state (INT-03: 450 ms, merges concurrent calls)
  let clearingUntil = 0;
  let clearStartedAt = 0;
  let clearSteppedAt = 0;
  let clearingRecords: RoofRecord[] = [];
  let settleSteppedAt = performance.now();

  const isMobile = () => window.innerWidth < 768 || window.matchMedia?.("(pointer: coarse)")?.matches === true;
  let mobile = isMobile();
  const maxPowder = () => (mobile ? MAX_POWDER_MOBILE : MAX_POWDER_DESKTOP);

  const removeRecord = (rec: RoofRecord, reason: ClearReason) => {
    if (!records.has(rec.element)) return;
    removeCapLayer(rec);
    clearingRecords = clearingRecords.filter((r) => r !== rec);
    rec.clearStartBins = undefined;
    rec.clearStartPending = undefined;
    const binsMass = totalSurfaceMass(rec.state);
    const pendingMass = rec.state.pendingEjection;
    if (binsMass > 0) {
      ledger.stored = Math.max(0, ledger.stored - binsMass);
      ledgerRecordCleared(ledger, binsMass, reason);
    }
    if (pendingMass > 0) {
      ledger.pending = Math.max(0, ledger.pending - pendingMass);
      totalPending = Math.max(0, totalPending - pendingMass);
      ledgerRecordCleared(ledger, pendingMass, reason);
      rec.state.pendingEjection = 0;
    }
    rec.state.massBins.fill(0);
    activeRecords = activeRecords.filter((r) => r !== rec);
    activeStates = activeRecords.map((r) => r.state);
    landingStates = landingStates.filter((state) => state !== rec.state);
    records.delete(rec.element);
    keyToRecord.delete(rec.state.key);
  };

  const checkModalOpen = (): boolean => {
    if (typeof document.querySelector !== "function") return false;
    const anyModal = document.querySelector('[role="dialog"], #mobile-navigation');
    const contact = document.querySelector<HTMLElement>('[role="dialog"][data-winter-dialog="contact"]');
    const blockingModal = contact && document.querySelector('[role="dialog"]:not([data-winter-dialog="contact"]), #mobile-navigation');
    contactDialog = contact && !blockingModal ? contact : null;
    return Boolean(anyModal && !contactDialog);
  };
  const inContext = (element: Element) => !contactDialog || contactDialog.contains(element);
  const emissionBounds = () => {
    if (!contactDialog) return null;
    const box = geometry.rect(contactDialog);
    const left = Math.max(0, box.left), top = Math.max(0, box.top);
    return { left, top, width: Math.max(0, Math.min(window.innerWidth, box.right) - left),
      height: Math.max(0, Math.min(window.innerHeight, box.bottom) - top) };
  };

  const measure = (now: number) => {
    mobile = isMobile();
    modalOpen = checkModalOpen();

    if (rescan) {
      const candidates = Array.from(document.querySelectorAll<HTMLElement>(SURFACES)).filter(
        (el) => !el.closest(EXCLUDED_ANCESTORS) && !el.matches(EXCLUDED_SELF),
      );
      const currentSet = new Set(candidates);
      for (const [el, rec] of records) {
        if (!currentSet.has(el)) removeRecord(rec, "removal");
      }

      // Rank current DOM geometry before allocating records. Never retain a distant
      // newcomer at the expense of a visible/focused surface; no mass archive.
      const focus = document.activeElement;
      const ranked = candidates.map((element, index) => {
        const box = geometry.rect(element);
        const area = Math.max(0, Math.min(window.innerWidth, box.right) - Math.max(0, box.left)) *
          Math.max(0, Math.min(window.innerHeight, box.bottom) - Math.max(0, box.top));
        const focused = element === focus || element === lastTappedEl || Boolean(focus && element.contains?.(focus));
        return { element, index, area, focused, distance: Math.hypot(box.left + box.width / 2 - window.innerWidth / 2, box.top + box.height / 2 - window.innerHeight / 2) };
      });
      ranked.sort((a, b) => {
        if ((a.area > 0) !== (b.area > 0)) return a.area > 0 ? -1 : 1;
        if (a.area > 0) return Number(b.focused) - Number(a.focused) || b.area - a.area || a.distance - b.distance || a.index - b.index;
        return (records.get(b.element)?.lastSeenAt ?? -Infinity) - (records.get(a.element)?.lastSeenAt ?? -Infinity) || a.index - b.index;
      });
      const retained = ranked.slice(0, MAX_TRACKED);
      const retainedSet = new Set(retained.map((item) => item.element));
      for (const rec of [...records.values()]) {
        if (!retainedSet.has(rec.element)) { removeRecord(rec, "eviction"); evictions++; }
      }
      for (const {element, index: idx} of retained) {
        if (records.has(element)) continue;
        const gen = nextGeneration++;
        const key = `s-${gen}`;
        const state = createSurfaceState({
          key,
          generation: gen,
          depth: inferDepth(element),
          left: 0,
          top: 0,
          width: 0,
          height: 0,
          borderRadius: 0,
          maxHeight: 0,
          zOrder: idx,
          phase: "unseen",
        });
        const rec: RoofRecord = {
          element,
          state,
          fixed: Boolean(element.closest("header, .fixed")),
          eligibleAt: now + 650,
          stablePaints: 0,
          lastRectTop: Number.NaN,
          lastRectLeft: Number.NaN,
          lastSeenAt: now,
          visibleArea: 0,
          distToCenter: Infinity,
          dustMass: 0,
          landings: 0,
        };
        records.set(element, rec);
        keyToRecord.set(key, rec);
      }
      brand = document.querySelector<HTMLElement>(".winter-brand");
      headerElement = document.querySelector("header");
      fixedNavElements = Array.from(document.querySelectorAll("nav.fixed"));
      const protectedNodes = document.querySelectorAll('form, [role="dialog"], [data-no-snow], [inert], input, textarea, select, img, picture, video, iframe, h1, h2, h3, h4, p, label, button, a, header, nav.fixed, #mobile-navigation');
      // A long catalogue must never blank the entire scene on mask overflow.
      protectedElements = Array.from(protectedNodes).filter(element => {
        const box = geometry.rect(element);
        return inContext(element) && element !== contactDialog && element.tagName !== "FORM" && box.bottom > 0 && box.top < window.innerHeight && box.right > 0 && box.left < window.innerWidth;
      }).slice(0, MASK_LIMIT);
      contentElements = Array.from(document.querySelectorAll('input, textarea, select, img, picture, video, iframe, h1, h2, h3, h4, p, label, [data-no-snow]')).filter(inContext).slice(0, MASK_LIMIT);
      rescan = false;
    }

    // Single DOM read-batch (GEO-01)
    const measured: Array<{ rec: RoofRecord; box: DOMRect; borderRadius: number; hasUnsupportedTransform: boolean }> = [];
    for (const rec of records.values()) {
      const box = geometry.rect(rec.element);
      const style = geometry.style(rec.element);
      const borderRadius = Number.parseFloat((style as CSSStyleDeclaration).borderTopLeftRadius || "0") || 0;
      const hasUnsupportedTransform = !isAxisAlignedSnowTransform(style.transform);
      measured.push({ rec, box, borderRadius, hasUnsupportedTransform });
    }
    brandBox = brand ? geometry.rect(brand) : undefined;
    topBoundary = headerElement ? geometry.rect(headerElement).bottom : 0;
    bottomBoundary = window.innerHeight;
    for (const nav of fixedNavElements) {
      const box = geometry.rect(nav);
      if (box.height > 0) bottomBoundary = Math.min(bottomBoundary, box.top);
    }

    const visibility = new Map<Element, boolean>();
    const isElementVisible = (el: Element | null | undefined): boolean => {
      if (!el || el === document.body) return true;
      if (visibility.has(el)) return visibility.get(el)!;
      const style = geometry.style(el);
      const result =
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) >= 0.95 &&
        isElementVisible(el.parentElement);
      visibility.set(el, result);
      return result;
    };

    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const cx = viewportW / 2;
    const cy = viewportH / 2;
    const activeEl = typeof document.activeElement !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

    const visibleCandidates: RoofRecord[] = [];
    frozenCount = 0;

    for (const { rec, box, borderRadius, hasUnsupportedTransform } of measured) {
      const nextMaxHeight = inferMaxHeight(rec.element, mobile, box.height);
      const nextBins = Math.max(8, Math.min(64, Math.ceil(Math.max(1, box.width) / 8)));
      const widthChanged = Math.abs(rec.state.width - box.width) > 1 || rec.state.massBins.length !== nextBins || Math.abs(rec.state.maxHeight - nextMaxHeight) > 0.05;

      if (widthChanged && box.width > 0) {
        const res = rebinSurfaceConservative(
          rec.state,
          box.width,
          nextBins,
          borderRadius,
          nextMaxHeight,
          0,
          totalPending,
        );
        ledger.stored = Math.max(0, ledger.stored + res.deltaBins);
        ledger.pending += res.toPending;
        totalPending += res.toPending;
        ledger.budgetOut += res.budgetOut;
      } else {
        rec.state.width = box.width;
        rec.state.borderRadius = borderRadius;
        rec.state.maxHeight = nextMaxHeight;
      }

      rec.state.left = box.left;
      rec.state.top = box.top;
      rec.state.height = box.height;

      const visW = Math.max(0, Math.min(viewportW, box.right) - Math.max(0, box.left));
      const visH = Math.max(0, Math.min(viewportH, box.top + box.height) - Math.max(0, box.top));
      const inView =
        inContext(rec.element) &&
        !hasUnsupportedTransform &&
        isElementVisible(rec.element) &&
        box.width > 24 &&
        box.height > 20 &&
        box.top >= 0 &&
        box.top < viewportH + 160 &&
        box.right > 0 &&
        box.left < viewportW;

      if (inView) {
        rec.lastSeenAt = now;
        rec.visibleArea = visW * visH;
        rec.distToCenter = Math.hypot(box.left + box.width / 2 - cx, box.top + box.height / 2 - cy);

        const moved = Number.isNaN(rec.lastRectTop) || Math.abs(box.top - rec.lastRectTop) > 0.5 || Math.abs(box.left - rec.lastRectLeft) > 0.5;
        rec.lastRectTop = box.top;
        rec.lastRectLeft = box.left;

        if (rec.state.phase === "clearing") {
          // Stay in clearing until clear window finishes
        } else if (rec.state.phase === "unseen") {
          rec.state.phase = "revealing";
          rec.eligibleAt = now + 650;
          rec.stablePaints = 0;
        } else if (rec.state.phase === "revealing") {
          if (!moved && now >= motionUntil) rec.stablePaints += 1;
          else rec.stablePaints = 0;
          if (rec.stablePaints >= 2 || now >= rec.eligibleAt) {
            rec.state.phase = "eligible";
          }
        } else if (rec.state.phase === "frozen" || rec.state.phase === "budget-frozen") {
          rec.state.phase = "eligible";
        }
        visibleCandidates.push(rec);
      } else {
        if (rec.state.phase !== "unseen" && rec.state.phase !== "clearing") {
          rec.state.phase = "frozen";
          frozenCount += 1;
        }
      }
    }

    // Priority selection for <= 64 active surfaces (LIFE-02)
    visibleCandidates.sort((a, b) => {
      const aFocus = a.element === activeEl || a.element === lastTappedEl || (activeEl ? a.element.contains?.(activeEl) : false);
      const bFocus = b.element === activeEl || b.element === lastTappedEl || (activeEl ? b.element.contains?.(activeEl) : false);
      if (aFocus !== bFocus) return aFocus ? -1 : 1;
      if (Math.abs(a.visibleArea - b.visibleArea) > 1) return b.visibleArea - a.visibleArea;
      if (Math.abs(a.distToCenter - b.distToCenter) > 1) return a.distToCenter - b.distToCenter;
      return a.state.key < b.state.key ? -1 : 1;
    });

    activeRecords = visibleCandidates.slice(0, MAX_VISIBLE);
    budgetExcludedCount = Math.max(0, visibleCandidates.length - MAX_VISIBLE);
    for (let i = MAX_VISIBLE; i < visibleCandidates.length; i++) {
      const rec = visibleCandidates[i];
      if (rec.state.phase !== "clearing") rec.state.phase = "budget-frozen";
    }
    activeStates = activeRecords.map((r) => r.state);

    dirty = false;
    measuredAt = now;
  };

  const onScroll = (event?: Event) => {
    geometry.scroll(event);
    dirty = true;
    rescan = true;
    scrolledAt = performance.now();
    lastPointer = undefined;
    pointerSpeed = 0; pointerSpeedAt = -Infinity;
    tapCandidate = undefined;
    gusts = [];
  };
  const onResize = () => {
    geometry.begin(performance.now(), true);
    measuredAt = -1000;
    dirty = true;
    rescan = true;
  };
  const onMutation = () => {
    geometry.begin(performance.now(), true);
    modalOpen = checkModalOpen();
    clock.pause(document.hidden || modalOpen, performance.now());
    dirty = true;
    rescan = true;
    measuredAt = -1000;
  };
  const onMotion = (event: Event) => {
    if (typeof Element !== "undefined" && event.target instanceof Element && event.target.closest(".winter-hat")) return;
    const property = (event as TransitionEvent).propertyName;
    if (property && !["transform", "translate", "scale", "opacity", "height", "width", "grid-template-rows", "grid-template-columns"].includes(property)) return;
    dirty = true;
    measuredAt = -1000;
    motionUntil = performance.now() + 700;
    geometry.motion(event, performance.now());
  };
  const onVisibility = () => {
    clock.pause(document.hidden || checkModalOpen(), performance.now());
    if (document.hidden || modalOpen) clearCapLayers();
    root.dataset.snowPaused = String(document.hidden);
    lastPointer = undefined;
    pointerSpeed = 0; pointerSpeedAt = -Infinity;
    gusts = [];
    if (!document.hidden) {
      dirty = true;
      measuredAt = -1000;
    }
  };

  const emitPowder = (x: number, y: number, mass: number, vx: number, vy: number, trackedMass = false): boolean => {
    if (mass < 0.05 || powder.length >= maxPowder()) return false;
    const duration = 0.65 + Math.random() * 0.4;
    powder.push({
      x,
      y,
      vx: vx * 0.6 + (Math.random() - 0.5) * 12,
      vy: Math.min(5, vy * 0.25) - 12,
      life: duration,
      duration,
      radius: Math.min(mobile ? 1.1 : 2.1, 0.6 + Math.min(2, mass) * 0.5),
      mass: trackedMass ? mass : 0,
    });
    return true;
  };

  const canInteract = (rec: RoofRecord) => enabled && !reduced && !document.hidden && !checkModalOpen() &&
    inContext(rec.element) && activeRecords.includes(rec) && rec.visibleArea > 0 &&
    rec.state.phase === "eligible" && landingStates.includes(rec.state) &&
    !rec.element.closest(EXCLUDED_ANCESTORS) && !rec.element.matches(EXCLUDED_SELF);

  /** One chunk per occupied roof section, carrying every unit removed there.
   * Pool saturation leaves the snow on its roof. A slot is not a 12-U mass cap. */
  const shedImpulse = (rec: RoofRecord, centerX: number, radius: number, fraction: number,
    kind: NonNullable<RoofRecord["lastInteraction"]>["kind"], tangent = 0) => {
    if (!canInteract(rec)) return;
    // Reserve room for one future fragment per chunk. Never collapse a broad
    // roof release into the last available dot.
    const sections = mobile ? 5 : 8;
    const slots = Math.min(sections, Math.floor((maxPowder() - powder.length) / 2));
    if (slots <= 0) return;
    const s = rec.state;
    const before = new Float32Array(s.massBins);
    const groups = Array.from({length: sections}, (_, section) => ({mass: 0, x: 0, y: 0,
      center: s.left + (section + 0.5) * s.width / sections, bins: [] as Array<{index: number; mass: number}>}));
    for (let i = 0; i < before.length; i++) {
      const u = (i + 0.5) / before.length;
      const weight = Math.max(0, 1 - Math.abs(s.left + u * s.width - centerX) / radius);
      const mass = before[i] * Math.min(fraction, weight * fraction / s.adhesionFactor);
      if (mass <= 0) continue;
      const group = groups[Math.min(sections - 1, Math.floor(u * sections))];
      group.mass += mass;
      group.bins.push({index: i, mass});
    }
    // Fixed sections survive saturation: each slot represents only one local
    // section and bounded mass. Every unrepresented bin remains on the roof.
    const release = groups.filter(group => group.mass > 0).sort((a, b) => Math.abs(a.center - centerX) - Math.abs(b.center - centerX)).slice(0, slots);
    let removed = 0;
    for (const group of release) {
      const scale = Math.min(1, (mobile ? 64 : 128) / group.mass);
      group.mass = 0;
      for (const bin of group.bins) {
        const i = bin.index, u = (i + 0.5) / before.length;
        s.massBins[i] = Math.max(0, before[i] - bin.mass * scale);
        const mass = before[i] - s.massBins[i];
        group.mass += mass;
        group.x += mass * (s.left + u * s.width);
        group.y += mass * (s.top + surfaceContourOffsetAt(s, u) - before[i] / (s.densityFactor * s.width / before.length) - 2);
      }
      if (group.mass <= 0) continue;
      removed += group.mass;
      const x = group.x / group.mass;
      powder.push({x, y: group.y / group.mass,
        vx: Math.max(-100, Math.min(100, (x - centerX) * 0.7 + tangent * 0.18)),
        vy: -42 - Math.random() * 18, radius: Math.min(mobile ? 2.8 : 4.2, 1.6 + Math.sqrt(group.mass) * 0.16),
        mass: group.mass, sourceKey: s.key, life: 1.25, duration: 1.25, fragmentAfter: 0.18 + Math.random() * 0.12});
    }
    ledger.stored = Math.max(0, ledger.stored - removed);
    ledger.airborne += removed;
    if (removed > 0) rec.lastInteraction = {kind, removedMass: removed, remainingMass: totalSurfaceMass(s),
      particles: release.filter(group => group.mass > 0).length, at: performance.now()};
  };

  const triggerLocalTapShed = (el: HTMLElement, clientX: number, kind: "press" | "tap" | "keyboard" = "press") => {
    const rec = records.get(el);
    if (!rec) return;
    lastTappedEl = el;
    const control = rec.state.depth === "controls";
    shedImpulse(rec, control ? rec.state.left + rec.state.width / 2 : clientX,
      control ? rec.state.width * 4 : Math.max(110, rec.state.width * 0.6), 0.82 * (0.92 + Math.random() * 0.16), kind);
  };

  // Native entry is independent of pointermove/roof proximity and of CSS
  // transition events. Geometry changes alone can never rearm an avalanche.
  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType !== "mouse" || event.buttons || reduced || document.hidden) return;
    if (typeof Element === "undefined" || !(event.target instanceof Element)) return;
    const now = performance.now();
    mousePosition ??= {x: event.clientX, y: event.clientY};
    for (const rec of activeRecords) {
      if (!rec.element.contains(event.target) || (typeof Element !== "undefined" && event.relatedTarget instanceof Element && rec.element.contains(event.relatedTarget))) continue;
      if (rec.hoverInside) continue;
      rec.hoverInside = true;
      rec.hoverPoint = {x: event.clientX, y: event.clientY};
      if (now - scrolledAt < 180 || now - (rec.hoverExitedAt ?? -Infinity) < 160 || now - (rec.hoverShedAt ?? -Infinity) < 650 || !canInteract(rec)) continue;
      rec.hoverShedAt = now;
      // Reaction scales with how the pointer arrived (calm 0.88x .. quick 1.15x) plus a little natural spread.
      const arrival = arrivalScale(pointerSpeed, pointerSpeedAt, now) * (0.94 + Math.random() * 0.12);
      shedImpulse(rec, rec.state.left + rec.state.width / 2, rec.state.width * 4,
        (rec.state.depth === "controls" ? 0.68 : 0.52) * arrival, "entry");
    }
  };

  const leaveHover = (event: PointerEvent) => {
    // Only actual pointermove coordinates can prove a mouse exit. Layout and
    // transform boundary events must never rearm an avalanche.
    const displacement = mousePosition ? Math.hypot(event.clientX - mousePosition.x, event.clientY - mousePosition.y) : 0;
    mousePosition = {x: event.clientX, y: event.clientY};
    if (displacement < 0.5) return;
    for (const rec of activeRecords) {
      if (!rec.hoverInside || !rec.hoverPoint || Math.hypot(event.clientX - rec.hoverPoint.x, event.clientY - rec.hoverPoint.y) < 10) continue;
      const s = rec.state;
      if (event.clientX >= s.left - 10 && event.clientX <= s.left + s.width + 10 && event.clientY >= s.top - 10 && event.clientY <= s.top + s.height + 10) continue;
      rec.hoverInside = false;
      rec.hoverExitedAt = performance.now();
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (tapCandidate && event.pointerId === tapCandidate.id && Math.hypot(event.clientX - tapCandidate.x, event.clientY - tapCandidate.y) > 10) tapCandidate = undefined;
    if (reduced || event.pointerType !== "mouse" || event.buttons || document.hidden || modalOpen) return;
    const now = performance.now();
    if (now - scrolledAt < 180) {
      lastPointer = undefined;
      return;
    }
    const point = { x: event.clientX, y: event.clientY, at: now };
    if (lastPointer && now > lastPointer.at) {
      pointerSpeed = smoothPointerSpeed(pointerSpeed, pointerSpeedAt, Math.hypot(point.x - lastPointer.x, point.y - lastPointer.y) * 1000 / Math.max(8, now - lastPointer.at), now);
      pointerSpeedAt = now;
    } else { pointerSpeed = 0; pointerSpeedAt = -Infinity; }
    leaveHover(event);
    if (lastPointer && Math.hypot(point.x - lastPointer.x, point.y - lastPointer.y) >= 3 && now - lastPointer.at <= 120) {
      const dx = point.x - lastPointer.x, dy = point.y - lastPointer.y;
      const speed = Math.hypot(dx, dy) * 1000 / Math.max(8, now - lastPointer.at);
      for (const rec of activeRecords) {
        if (now - (rec.sweepAt ?? -Infinity) < 65 || now - (rec.hoverShedAt ?? -Infinity) < 100) continue;
        const s = rec.state;
        const body = typeof Element !== "undefined" && event.target instanceof Element && rec.element.contains(event.target);
        // Project the pointer segment onto the roof, so a fast sweep cannot
        // skip a roof between the browser's coalesced move events.
        const t = Math.abs(dy) > 0.001 ? Math.max(0, Math.min(1, (s.top - lastPointer.y) / dy)) :
          Math.abs(dx) > 0.001 ? Math.max(0, Math.min(1, (s.left + s.width / 2 - lastPointer.x) / dx)) : 1;
        const x = lastPointer.x + dx * t, y = lastPointer.y + dy * t;
        if (!body && (Math.abs(y - s.top) > 60 || x < s.left - 45 || x > s.left + s.width + 45)) continue;
        rec.sweepAt = now;
        const control = s.depth === "controls" && body;
        shedImpulse(rec, control ? s.left + s.width / 2 : Math.max(s.left, Math.min(s.left + s.width, x)),
          control ? s.width * 4 : 95, speed > 260 ? 0.6 : 0.28, "sweep", dx * 1000 / Math.max(8, now - lastPointer.at));
      }
    }
    if (lastPointer && now >= nextGustAt) {
      const gust = makeGust(lastPointer, point, now - lastPointer.at, now);
      if (gust) {
        gusts.push(gust);
        gusts = gusts.slice(-MAX_GUSTS);
        nextGustAt = now + 45;
      } else if (Math.hypot(point.x - lastPointer.x, point.y - lastPointer.y) > 0.5) {
        // Slow hover lifts only the nearest powder; rapid arcs retain their
        // successive tangent gusts and form a small, local swirl.
        gusts.push({ x: point.x, y: point.y, vx: (point.x - lastPointer.x) * 5,
          vy: -22, radius: 48, born: now, duration: 380 });
        gusts = gusts.slice(-MAX_GUSTS);
        nextGustAt = now + 80;
      }
    }
    if (!lastPointer || now - lastPointer.at >= 8) lastPointer = point;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (reduced || document.hidden || !event.isPrimary || checkModalOpen()) return;
    if (event.pointerType === "touch") {
      // INT-02: defer touch shedding until confirmed tap on pointerup (no scroll interference)
      tapCandidate = { id: event.pointerId, x: event.clientX, y: event.clientY, target: event.target };
      return;
    }
    if (event.button !== 0) return;
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(SURFACES) : null;
    if (el) triggerLocalTapShed(el, event.clientX);
  };

  const onPointerCancel = () => { tapCandidate = undefined; };

  const onPointerUp = (event: PointerEvent) => {
    if (!tapCandidate || event.pointerId !== tapCandidate.id) return;
    const cand = tapCandidate;
    tapCandidate = undefined;
    if (reduced || document.hidden || modalOpen) return;
    if (Math.hypot(event.clientX - cand.x, event.clientY - cand.y) > 10) return;
    const el = cand.target instanceof Element ? cand.target.closest<HTMLElement>(SURFACES) : null;
    if (el) triggerLocalTapShed(el, event.clientX, "tap");
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (reduced || document.hidden || modalOpen) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(SURFACES) : null;
    if (!el) return;
    const rec = records.get(el);
    if (!rec) return;
    triggerLocalTapShed(el, rec.state.left + rec.state.width / 2, "keyboard");
  };

  const observer = enabled && !reduced ? new MutationObserver(mutations => {
    // Our decorative children do not change owner layout or scene membership.
    if (mutations.length && mutations.every(mutation => mutation.type === "childList" &&
      [...Array.from(mutation.addedNodes), ...Array.from(mutation.removedNodes)].every(node =>
        node instanceof Element && node.hasAttribute("data-snow-cap")))) return;
    if (mutations.length && mutations.every(mutation => mutation.target instanceof Element && mutation.target.closest("[data-snow-debug]"))) return;
    onMutation();
  }) : undefined;
  if (enabled) {
    onVisibility();
    measure(performance.now());
    observer?.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["disabled", "aria-disabled", "inert", "role", "id"],
    });
    // Capture nested scrolls too; layout rects stay in layout-viewport CSS px.
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.visualViewport?.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });
    document.addEventListener("pointermove", onPointerMove, { passive: true });
    document.addEventListener("pointerover", onPointerOver, { passive: true });
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointerup", onPointerUp, { passive: true });
    document.addEventListener("pointercancel", onPointerCancel, { passive: true });
    document.addEventListener("keydown", onKeyDown, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    for (const event of ["animationstart", "animationend", "animationcancel", "transitionrun", "transitionend", "transitioncancel"]) {
      document.addEventListener(event, onMotion, true);
    }
  }

  /** Backward-compatible landing API (used by existing tests & v1 fallback). */
  const land = (x: number, previousY: number, y: number, radius: number, now: number) => {
    if (!enabled || reduced || document.hidden || modalOpen || now - scrolledAt < 140) return false;
    const hit =
      sweptLanding(x, previousY, x, y, radius, "blocks", landingStates) ??
      sweptLanding(x, previousY, x, y, radius, "controls", landingStates);
    if (!hit) return false;
    const rec = keyToRecord.get(hit.surfaceKey);
    if (!rec || now < rec.eligibleAt || rec.state.phase !== "eligible" || clock.now(now) < (rec.settleUntil ?? 0)) return false;
    const mass = Math.max(4, Math.min(12, radius * 5));
    const res = planAndDeposit(rec.state, hit.localU, mass, 1, totalPending);
    if (!res.accepted) return false;
    rec.landings++;
    ledger.in += mass;
    ledger.stored += res.toBins;
    ledger.pending += res.toPending;
    totalPending += res.toPending;
    if (res.toAirborne > 0) ledger.physicalOut += res.toAirborne;
    return true;
  };

  /** Full v2 swept landing with depth plane, mass accounting and overflow aggregate output. */
  const landV2 = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
    depth: SurfaceDepth,
    mass: MassU,
    freeAirborneSlots: number,
    now: number,
    excludeKey?: string,
  ): {
    landed: boolean;
    surfaceKey?: string;
    overflowMass: MassU;
    edgeX: number;
    edgeY: number;
    edgeDir: -1 | 1;
  } => {
    const miss = { landed: false, overflowMass: 0, edgeX: x1, edgeY: y1, edgeDir: 1 as const };
    if (!enabled || reduced || document.hidden || modalOpen || now - scrolledAt < 180) return miss;
    const hit = sweptLanding(x0, y0, x1, y1, radius, depth, landingStates, excludeKey);
    if (!hit) return miss;
    const rec = keyToRecord.get(hit.surfaceKey);
    if (!rec || rec.state.phase !== "eligible" || clock.now(now) < (rec.settleUntil ?? 0)) return miss;
    const res = planAndDeposit(rec.state, hit.localU, mass, freeAirborneSlots, totalPending);
    if (!res.accepted) return miss;
    rec.landings++;
    ledger.airborne = Math.max(0, ledger.airborne - mass);
    ledger.stored += res.toBins;
    ledger.pending += res.toPending;
    totalPending += res.toPending;
    ledger.airborne += res.toAirborne;
    return {
      landed: true,
      surfaceKey: hit.surfaceKey,
      overflowMass: res.toAirborne,
      edgeX: res.edgeX,
      edgeY: res.edgeY,
      edgeDir: res.edgeDir,
    };
  };

  /** INT-03: clears only visible piles over 450 ms (or instantly if reduced/instant). */
  const clearVisible = (now = performance.now(), instant = false) => {
    clock.pause(document.hidden || checkModalOpen(), now);
    now = clock.now(now);
    if (clock.isPaused()) return;
    const targets = activeRecords.filter((r) => inContext(r.element) && (r.state.phase === "eligible" || r.state.phase === "clearing"));
    // Keep an emptied edge readable briefly, then accept only natural contacts.
    // This active-clock hold neither injects nor stores missed arrivals.
    for (const rec of targets) rec.settleUntil = now + (instant || reduced ? 0 : CLEAR_DURATION_MS) + 700;
    if (instant || reduced) {
      for (const rec of targets) {
        const bMass = totalSurfaceMass(rec.state);
        const pMass = rec.state.pendingEjection;
        rec.state.massBins.fill(0);
        rec.state.pendingEjection = 0;
        ledger.stored = Math.max(0, ledger.stored - bMass);
        ledger.pending = Math.max(0, ledger.pending - pMass);
        totalPending = Math.max(0, totalPending - pMass);
        ledgerRecordCleared(ledger, bMass + pMass, "clear");
        rec.state.phase = "eligible";
        rec.clearStartBins = undefined;
        rec.clearStartPending = undefined;
      }
      clearingRecords = [];
      clearingUntil = 0;
      return;
    }

    // Merge concurrent clear requests into the active window
    if (clearingUntil > now) {
      for (const rec of targets) {
        if (!clearingRecords.includes(rec)) {
          rec.clearStartBins = new Float32Array(rec.state.massBins);
          rec.clearStartPending = rec.state.pendingEjection;
          rec.state.phase = "clearing";
          clearingRecords.push(rec);
        }
      }
      return;
    }

    clearStartedAt = now;
    clearSteppedAt = now;
    clearingUntil = now + CLEAR_DURATION_MS;
    clearingRecords = [];
    for (const rec of targets) {
      rec.clearStartBins = new Float32Array(rec.state.massBins);
      rec.clearStartPending = rec.state.pendingEjection;
      rec.state.phase = "clearing";
      clearingRecords.push(rec);
    }
  };

  /** Footer action clears the retained scene, not just currently paintable roofs.
   * Visible roofs retain their existing animation; frozen records clear once. */
  const clearScene = (wallNow = performance.now(), instant = false) => {
    clock.pause(document.hidden || checkModalOpen(), wallNow);
    const now = clock.now(wallNow);
    if (!enabled || clock.isPaused()) return false;
    // A suspended background animation owns its timeline. Clearing the public
    // dialog must not merge into or cancel it; clear that context atomically.
    const foreignClear = clearingRecords.some(rec => !inContext(rec.element));
    const visible = new Set(foreignClear ? [] : activeRecords.filter(rec => rec.state.phase === "eligible" || rec.state.phase === "clearing"));
    if (!foreignClear) clearVisible(wallNow, instant);
    for (const rec of records.values()) {
      if (!inContext(rec.element) || visible.has(rec)) continue;
      const bins = totalSurfaceMass(rec.state), pending = rec.state.pendingEjection;
      rec.state.massBins.fill(0); rec.state.pendingEjection = 0;
      ledger.stored = Math.max(0, ledger.stored - bins);
      ledger.pending = Math.max(0, ledger.pending - pending); totalPending = Math.max(0, totalPending - pending);
      ledgerRecordCleared(ledger, bins + pending, "clear");
      rec.dustMass = 0; rec.clearStartBins = undefined; rec.clearStartPending = undefined;
      rec.settleUntil = now + 700;
      if (rec.state.phase === "clearing") rec.state.phase = "frozen";
      clearingRecords = clearingRecords.filter(item => item !== rec);
    }
    if (powderContext === contactDialog) {
      for (const particle of powder) {
        const mass = particle.mass ?? 0;
        ledger.airborne = Math.max(0, ledger.airborne - mass); ledgerRecordCleared(ledger, mass, "clear");
      }
      powder = [];
    }
    gusts = []; lastPointer = undefined;
    return true;
  };

  const stepClearing = (now: number) => {
    if (clearingRecords.length === 0 || now <= clearSteppedAt) return;
    // A public contact context must not advance a background clear animation.
    if (contactDialog && clearingRecords.some(rec => !inContext(rec.element))) {
      const elapsed = now - clearSteppedAt;
      clearStartedAt += elapsed; clearingUntil += elapsed; clearSteppedAt = now;
      return;
    }
    const progress = Math.min(1, Math.max(0, (now - clearStartedAt) / CLEAR_DURATION_MS));
    const remainingBefore = Math.max(0, clearingUntil - clearSteppedAt);
    const keep = remainingBefore > 0 ? Math.min(1, Math.max(0, clearingUntil - now) / remainingBefore) : 0;
    for (const rec of clearingRecords) {
      if (!rec.clearStartBins) continue;
      let removedBins = 0;
      for (let i = 0; i < rec.state.massBins.length; i++) {
        const target = progress >= 1 ? 0 : rec.state.massBins[i] * keep;
        const delta = Math.max(0, rec.state.massBins[i] - target);
        rec.state.massBins[i] = target;
        removedBins += delta;
        if (delta > 0.03 && powder.length < maxPowder()) {
          const x = rec.state.left + i * rec.state.width / Math.max(1, rec.state.massBins.length - 1);
          emitPowder(x, rec.state.top + rec.state.contour[i] - binHeight(rec.state, i), delta,
            (i / Math.max(1, rec.state.massBins.length - 1) - 0.5) * 55, -28);
        }
      }
      const startPending = rec.state.pendingEjection;
      const targetPending = progress >= 1 ? 0 : startPending * keep;
      const removedPending = Math.max(0, rec.state.pendingEjection - targetPending);
      rec.state.pendingEjection = targetPending;

      ledger.stored = Math.max(0, ledger.stored - removedBins);
      ledger.pending = Math.max(0, ledger.pending - removedPending);
      totalPending = Math.max(0, totalPending - removedPending);
      ledgerRecordCleared(ledger, removedBins + removedPending, "clear");

      if (progress >= 1) {
        rec.state.phase = "eligible";
        rec.settleUntil = now + 700;
        rec.clearStartBins = undefined;
        rec.clearStartPending = undefined;
      }
    }
    clearSteppedAt = now;
    if (progress >= 1) {
      clearingRecords = [];
      clearingUntil = 0;
    }
  };

  // Trace the true CSS ellipse between two roof positions, never bin chords.
  const traceRoof = (context: CanvasRenderingContext2D, state: SurfaceState, from: number, to: number) => {
    const rx = state.borderRadius, ry = state.borderRadiusY ?? rx;
    const reverse = from > to;
    const points = [from, ...[rx, state.width - rx].filter(x => x > Math.min(from, to) && x < Math.max(from, to)), to];
    points.sort((a, b) => reverse ? b - a : a - b);
    context.lineTo(state.left + from, state.top + surfaceContourOffsetAt(state, from / state.width));
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], middle = (a + b) / 2;
      if (rx > 0 && ry > 0 && (middle < rx || middle > state.width - rx)) {
        const center = middle < rx ? rx : state.width - rx;
        const angle = (x: number) => -Math.acos(Math.max(-1, Math.min(1, (x - center) / rx)));
        context.ellipse(state.left + center, state.top + ry, rx, ry, 0, angle(a), angle(b), reverse);
      } else context.lineTo(state.left + b, state.top);
    }
  };

  return {
    refresh(now: number, seconds: number) {
      if (!enabled || reduced) return;
      modalOpen = checkModalOpen();
      if (contactDialog !== powderContext) {
        // Loose powder belongs to the old scene, just like foreground flakes.
        // Export each tracked particle once before the new context can paint.
        for (const particle of powder) {
          const mass = particle.mass ?? 0;
          ledger.airborne = Math.max(0, ledger.airborne - mass);
          ledger.budgetOut += mass;
        }
        powder = [];
        powderContext = contactDialog;
      }
      clock.pause(document.hidden || modalOpen, now);
      const activeNow = clock.now(now);
      breezeTime = activeNow / 1000;
      if (clock.isPaused()) { clearCapLayers(); return; }
      const holdElapsed = Math.max(0, activeNow - settleSteppedAt);
      for (const rec of records.values()) {
        if (!inContext(rec.element) && (rec.settleUntil ?? 0) > settleSteppedAt) rec.settleUntil! += holdElapsed;
      }
      settleSteppedAt = activeNow;
      const dt = snowDelta(seconds);
      // GEO-01: quiet <= 10 Hz / 800 ms fallback; active motion <= paint rate
      const fullBatch = now - measuredAt >= (dirty ? 100 : 800);
      geometry.begin(now, fullBatch);
      if (fullBatch) measure(now);
      // Occlusion boundaries move with their sticky/animated bars too.
      topBoundary = headerElement ? geometry.rect(headerElement).bottom : 0;
      bottomBoundary = window.innerHeight;
      for (const nav of fixedNavElements) {
        const box = geometry.rect(nav);
        if (box.height > 0) bottomBoundary = Math.min(bottomBoundary, box.top);
      }
      // Shared cached batch: ordinary document rects follow scroll deltas;
      // sticky/fixed, inner-scroll and motion targets refresh their actual rects.
      const activeGeometry = activeRecords.map((rec) => ({rec, box: geometry.rect(rec.element), style: geometry.style(rec.element)}));
      for (const {rec, box, style} of activeGeometry) {
        rec.state.left = box.left;
        rec.state.top = box.top;
        const transform = style.transform || "none";
        let unsupported = !isAxisAlignedSnowTransform(transform);
        let hidden = style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.95;
        let ancestor = rec.element.parentElement;
        const clip = {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight};
        let ancestorCount = 0;
        while (ancestor && ancestor !== document.body && ancestorCount++ < 32) {
          const parentStyle = geometry.style(ancestor);
          const parentTransform = parentStyle.transform || "none";
          unsupported ||= !isAxisAlignedSnowTransform(parentTransform);
          hidden ||= parentStyle.display === "none" || parentStyle.visibility === "hidden" || Number(parentStyle.opacity) < 0.95;
          if (/(auto|scroll|hidden|clip)/.test(`${parentStyle.overflowX} ${parentStyle.overflowY} ${parentStyle.overflow}`)) {
            const parentBox = geometry.rect(ancestor);
            clip.left = Math.max(clip.left, parentBox.left); clip.right = Math.min(clip.right, parentBox.right);
            clip.top = Math.max(clip.top, parentBox.top); clip.bottom = Math.min(clip.bottom, parentBox.bottom);
          }
          ancestor = ancestor.parentElement;
        }
        if (ancestorCount >= 32) unsupported = true;
        rec.clip = clip;
        // A hover/press scale changes the roof width every paint. Rebin
        // conservatively in that same coordinate frame instead of hiding it.
        const localWidth = rec.element.offsetWidth || box.width;
        const localHeight = rec.element.offsetHeight || box.height;
        const cssRadius = Math.max(0, Math.min(Number.parseFloat(style.borderTopLeftRadius || "0") || 0, localWidth / 2, localHeight / 2));
        const radius = cssRadius * box.width / Math.max(1, localWidth);
        const radiusY = cssRadius * box.height / Math.max(1, localHeight);
        const radiusYChanged = Math.abs(radiusY - (rec.state.borderRadiusY ?? rec.state.borderRadius)) > 0.001;
        const nextMax = inferMaxHeight(rec.element, mobile, box.height);
        const bins = Math.max(8, Math.min(64, Math.ceil(Math.max(1, box.width) / 8)));
        if (box.width > 0 && (Math.abs(box.width - rec.state.width) > 0.01 || bins !== rec.state.massBins.length || Math.abs(nextMax - rec.state.maxHeight) > 0.01)) {
          const result = rebinSurfaceConservative(rec.state, box.width, bins, radius, nextMax, 0, totalPending);
          ledger.stored = Math.max(0, ledger.stored + result.deltaBins);
          ledger.pending += result.toPending; totalPending += result.toPending; ledger.budgetOut += result.budgetOut;
        } else if (Math.abs(radius - rec.state.borderRadius) > 0.01) {
          rec.state.borderRadius = radius;
          rec.state.contour = buildRoundedContour(box.width, radius, bins, radiusY);
        }
        rec.state.borderRadiusY = radiusY;
        if (radiusYChanged) rec.state.contour = buildRoundedContour(box.width, radius, bins, radiusY);
        rec.state.height = box.height;
        if (unsupported || hidden) {
          rec.visibleArea = 0;
        } else {
          rec.visibleArea = Math.max(0, Math.min(clip.right, box.right ?? box.left + box.width) - Math.max(clip.left, box.left)) *
            Math.max(0, Math.min(clip.bottom, box.bottom ?? box.top + box.height) - Math.max(clip.top, box.top));
        }
      }
      landingStates = activeStates.filter(
        (s) =>
          s.phase === "eligible" &&
          activeNow >= (keyToRecord.get(s.key)?.settleUntil ?? 0) &&
          (keyToRecord.get(s.key)?.visibleArea ?? 0) > 0 &&
          s.top >= (keyToRecord.get(s.key)?.clip?.top ?? 0) &&
          s.top < (keyToRecord.get(s.key)?.clip?.bottom ?? window.innerHeight) &&
          s.top >= 0 &&
          s.top < window.innerHeight &&
          (keyToRecord.get(s.key)?.fixed || (s.top >= topBoundary && s.top < bottomBoundary)),
      );
      stepClearing(activeNow);
      gusts = gusts.filter((g) => now - g.born < g.duration);

      // Local wind shedding on eligible surfaces (INT-01, MASS-02)
      if (!modalOpen && gusts.length > 0) {
        for (const rec of activeRecords) {
          const s = rec.state;
          if (s.phase !== "eligible") continue;
          const n = s.massBins.length;
          for (let i = 0; i < n; i++) {
            if (s.massBins[i] <= 0.01) continue;
            const x = s.left + (i + 0.5) * (s.width / n);
            const wind = windAt(x, s.top, gusts, now);
            const force = Math.hypot(wind.x, wind.y);
            if (force <= 1) continue;
            // Voluntary shedding under saturation keeps unplaceable mass in bins
            if (powder.length >= maxPowder() && rec.dustMass >= 2) continue;
            const removed = (s.massBins[i] * Math.min(0.18, force * dt * 0.013)) / s.adhesionFactor;
            if (removed <= 0) continue;
            s.massBins[i] = Math.max(0, s.massBins[i] - removed);
            ledger.stored = Math.max(0, ledger.stored - removed);
            rec.dustMass += removed;
            if (emitPowder(x, s.top - binHeight(s, i), rec.dustMass, wind.x, wind.y, true)) {
              ledger.airborne += rec.dustMass;
              rec.dustMass = 0;
            } else {
              // Put back into bin if powder pool rejected it
              s.massBins[i] += removed;
              ledger.stored += removed;
              rec.dustMass -= removed;
            }
          }
        }
      }

      // Owner hat wind response: cloth target +-6.5 deg, pompom target +-18 deg; damped springs.
      if (brand && brandBox) {
        const gustWind = windAt(brandBox.left + brandBox.width / 2, brandBox.top, gusts, now);
        const air = breezeAt(brandBox.left, brandBox.top, breezeTime);
        const wind = { x: gustWind.x + air.x * 0.8, y: gustWind.y };
        const targetHat = Math.max(-6.5, Math.min(6.5, wind.x / 32));
        const targetPom = Math.max(-18, Math.min(18, -targetHat * 2.8));
        const nextHat = springStep(hatAngle, hatVel, targetHat, dt, 10, 0.8);
        const nextPom = springStep(pomAngle, pomVel, targetPom, dt, 8.5, 0.72);
        hatAngle = nextHat.pos;
        hatVel = nextHat.vel;
        pomAngle = nextPom.pos;
        pomVel = nextPom.vel;
        if (Math.abs(hatAngle) < 0.01 && Math.abs(hatVel) < 0.01 && targetHat === 0) {
          hatAngle = 0;
          hatVel = 0;
        }
        brand.style.setProperty("--hat-wind", `${hatAngle.toFixed(2)}deg`);
        brand.style.setProperty("--hat-pom-wind", `${pomAngle.toFixed(2)}deg`);
      }
    },
    /** Apply a content mask to airborne particles only. Piles have their own
     * exterior silhouettes so ancestor/header holes cannot erase them. Even-odd
     * overlapping holes re-enable pixels, so intersect independent hole clips. */
    clipProtected(context: CanvasRenderingContext2D, width: number, height: number, source?: Element) {
      const viewport = window.visualViewport;
      context.beginPath();
      context.rect(viewport?.offsetLeft ?? 0, viewport?.offsetTop ?? 0, viewport?.width ?? window.innerWidth, viewport?.height ?? window.innerHeight);
      context.clip();
      const bounds = emissionBounds();
      if (bounds) {
        context.beginPath(); context.rect(bounds.left, bounds.top, bounds.width, bounds.height); context.clip();
      }
      // The exterior of a nested CTA belongs to that CTA's scene. Its header
      // or wrapping anchor must not erase the actual released chunks either.
      const rects = protectedElements.filter(element => !source || element === source || !element.contains?.(source)).map((element) => geometry.visibleRect(element));
      for (const box of rects) {
        if (!box) continue;
        context.beginPath();
        context.rect(0, 0, width, height);
        // Content starts below the external top-edge pile.
        context.rect(box.left, box.top, box.width, box.height);
        context.clip("evenodd");
      }
    },
    trimPowder(nextMobile?: boolean) {
      if (nextMobile !== undefined) mobile = nextMobile;
      const removed = powder.splice(maxPowder());
      for (const p of removed) {
        const mass = p.mass ?? 0;
        ledger.airborne = Math.max(0, ledger.airborne - mass);
        ledger.budgetOut += mass;
      }
    },
    land,
    landV2,
    releasePending(freeAirborneSlots: number) {
      if (!enabled || reduced || document.hidden || modalOpen || freeAirborneSlots <= 0) return [];
      const { released, nextCursor } = releasePendingRoundRobin(landingStates, pendingCursor, freeAirborneSlots);
      pendingCursor = nextCursor;
      for (const item of released) {
        ledger.pending = Math.max(0, ledger.pending - item.mass);
        totalPending = Math.max(0, totalPending - item.mass);
        ledger.airborne += item.mass;
      }
      return released;
    },
    clearVisible,
    clearScene,
    invalidateGeometry(reason: "resize" | "scroll" | "reveal" | "filter") {
      dirty = true;
      rescan = true;
      if (reason === "reveal") motionUntil = performance.now() + 700;
    },
    isModalOpen: () => modalOpen,
    hasContactDialog: () => Boolean(contactDialog),
    getEmissionBounds: emissionBounds,
    nextBoundaryTarget() {
      const candidates = activeRecords.filter(rec => rec.element.dataset.snowSurface === "faq" &&
        rec.state.phase === "eligible" && landingStates.includes(rec.state) && rec.visibleArea > 0);
      if (!candidates.length) return null;
      // Share actual landings, not just attempted trajectories. A roof missed
      // by sway or a full particle pool must not keep losing its next turn.
      const fewestLandings = Math.min(...candidates.map(rec => rec.landings));
      const waiting = candidates.filter(rec => rec.landings === fewestLandings);
      const target = waiting[boundaryCursor++ % waiting.length].state;
      const previousTop = candidates.reduce((top, rec) => rec.state.top < target.top
        ? Math.max(top, rec.state.top) : top, 0);
      return { left: target.left, top: target.top, width: target.width, previousTop };
    },
    breeze(x: number, y: number) { return breezeAt(x, y, breezeTime); },
    wind(x: number, y: number, now: number) {
      return windAt(x, y, gusts, now);
    },
    drawPowder(context: CanvasRenderingContext2D, seconds: number, now = 0) {
      if (modalOpen) { clearCapLayers(); return; }
      const dt = snowDelta(seconds);
      const painted = new Set<RoofRecord>();
      const perfNow = performance.now();
      const quiet = perfNow - scrolledAt > 250 && perfNow >= motionUntil && clearingRecords.length === 0 && gusts.length === 0;
      let rasterArea = 0;
      for (const s of activeStates) {
        if (s.phase !== "eligible" && s.phase !== "clearing") continue;
        const rec = keyToRecord.get(s.key);
        if (!rec) continue;
        if (rec.element.isConnected === false) { removeCapLayer(rec); continue; }
        if (s.top < 0 || s.top >= window.innerHeight || rec.visibleArea <= 0) continue;
        if (!rec.fixed && (s.top < topBoundary || s.top >= bottomBoundary)) continue;
        const n = s.massBins.length;
        if (n < 2) continue;
        if (!s.massBins.some(mass => mass > 0)) continue;
        // Prefer the owner itself: its hover/press transform then carries the
        // raster atomically too. Clipped owners (notably CTA buttons) use their
        // nearest positioned/transformed ancestor, outside the owner's clip.
        let host: HTMLElement | null = rec.element;
        while (host && host !== document.body) {
          const css = geometry.style(host);
          const clipsSelf = host === rec.element && /(hidden|clip|auto|scroll)/.test(`${css.overflow} ${css.overflowX} ${css.overflowY}`);
          if (!clipsSelf && (positionHosts.has(host) || (css.position && css.position !== "static") || (css.transform && css.transform !== "none"))) break;
          if (!clipsSelf && /(auto|scroll|hidden|clip)/.test(`${css.overflow} ${css.overflowX} ${css.overflowY}`)) {
            if (guardPositionHost(host)) break;
            // An absolute sibling may rely on an outer CB. Lease a narrower
            // safe branch inside the scroll root instead of moving that sibling.
            let branch: HTMLElement | null = rec.element;
            while (branch && branch !== host) {
              const branchStyle = geometry.style(branch);
              const clipsOwner = branch === rec.element && /(hidden|clip|auto|scroll)/.test(`${branchStyle.overflow} ${branchStyle.overflowX} ${branchStyle.overflowY}`);
              if (!clipsOwner && guardPositionHost(branch)) { host = branch; break; }
              branch = branch.parentElement;
            }
            if (branch && host === branch) break;
          }
          host = host.parentElement;
        }
        host ??= document.body;
        let layer = capLayers.get(rec);
        if (layer && layer.host !== host) { removeCapLayer(rec); layer = undefined; }
        if (layer && (layer.canvas.parentElement !== host || layer.canvas.isConnected === false)) {
          // React textContent updates can remove our unmanaged child without
          // replacing the live owner. Keep its mass, lease and animation clock.
          host.appendChild(layer.canvas);
        }
        if (!layer) {
          const canvas = document.createElement("canvas");
          canvas.setAttribute("data-snow-cap", "");
          canvas.setAttribute("aria-hidden", "true");
          canvas.style.cssText = "position:absolute;pointer-events:none;contain:strict;z-index:45;";
          const localContext = canvas.getContext("2d");
          if (!localContext) { releasePositionHost(host); continue; }
          host.appendChild(canvas);
          const guarded = positionHosts.get(host);
          if (guarded) guarded.count++;
          layer = { canvas, context: localContext, host, mirrors: new Map() };
          capLayers.set(rec, layer);
        }
        const canvas = layer.canvas;
        const parent = canvas.offsetParent as HTMLElement | null;
        const documentLayer = !parent || (parent === document.body && geometry.style(parent).position === "static");
        const parentBox = !documentLayer && parent ? geometry.rect(parent) : null;
        const scaleX = parentBox && parent?.offsetWidth ? parentBox.width / parent.offsetWidth : 1;
        const scaleY = parentBox && parent?.offsetHeight ? parentBox.height / parent.offsetHeight : 1;
        // An exterior CTA raster cannot be its clipped owner's child. Mirror
        // the owner's transform on that raster, using untransformed base
        // geometry and the same origin. WAAPI copies run on the browser's
        // timeline, including between our 30/24 Hz paint frames.
        const ownerStyle = geometry.style(rec.element);
        const external = host !== rec.element;
        const transform = external ? ownerStyle.transform || "none" : "none";
        const values = transform.match(/matrix(?:3d)?\(([^)]+)\)/)?.[1].split(",").map(Number);
        const ownX = values?.[0] || 1, ownY = values?.[values.length === 16 ? 5 : 3] || 1;
        const translateX = values?.[values.length === 16 ? 12 : 4] || 0;
        const translateY = values?.[values.length === 16 ? 13 : 5] || 0;
        const pad = s.maxHeight + 2;
        const localWidth = s.width / Math.max(0.001, scaleX * ownX);
        const localHeight = (pad + (s.borderRadiusY ?? s.borderRadius) + 2) / Math.max(0.001, scaleY * ownY);
        const origin = (ownerStyle.transformOrigin || "").split(" ").map(Number.parseFloat);
        const ownerOriginX = Number.isFinite(origin[0]) ? origin[0] : localWidth / 2;
        const ownerOriginY = Number.isFinite(origin[1]) ? origin[1] : s.height / Math.max(0.001, scaleY * ownY) / 2;
        const localPad = pad / Math.max(0.001, scaleY * ownY);
        // Total extra raster is bounded independently of owner count/width.
        // Downsampling changes raster resolution only, never cap geometry/mass.
        const areaLimit = mobile ? 900_000 : 4_000_000;
        const share = areaLimit / MAX_VISIBLE;
        const ratio = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 2,
          4096 / Math.max(1, localWidth), 4096 / Math.max(1, localHeight),
          Math.sqrt(share / Math.max(1, localWidth * localHeight)));
        const rasterWidth = Math.max(1, Math.floor(localWidth * ratio));
        const rasterHeight = Math.max(1, Math.floor(localHeight * ratio));
        rasterArea += rasterWidth * rasterHeight;
        if (rasterArea > areaLimit) { removeCapLayer(rec); continue; }
        // Resizing a canvas wipes its bitmap, so the paint signature must be dropped with it.
        if (canvas.width !== rasterWidth) { canvas.width = rasterWidth; layer.sig = undefined; }
        if (canvas.height !== rasterHeight) { canvas.height = rasterHeight; layer.sig = undefined; }
        const originX = documentLayer ? -(window.scrollX || 0) : parentBox!.left + (parent?.clientLeft || 0) * scaleX - (parent?.scrollLeft || 0) * scaleX;
        const originY = documentLayer ? -(window.scrollY || 0) : parentBox!.top + (parent?.clientTop || 0) * scaleY - (parent?.scrollTop || 0) * scaleY;
        canvas.style.left = `${(s.left - originX) / scaleX - translateX - ownerOriginX * (1 - ownX)}px`;
        canvas.style.top = `${(s.top - originY) / scaleY - translateY - ownerOriginY * (1 - ownY) - localPad}px`;
        canvas.style.width = `${localWidth}px`;
        canvas.style.height = `${localHeight}px`;
        canvas.style.transform = transform;
        canvas.style.transformOrigin = `${ownerOriginX}px ${ownerOriginY + localPad}px`;
        const animations = new Set(external ? rec.element.getAnimations?.() || [] : []);
        for (const [source, mirror] of layer.mirrors) {
          if (!animations.has(source)) { mirror.cancel(); layer.mirrors.delete(source); }
        }
        for (const source of animations) {
          if (layer.mirrors.has(source) || !(source.effect instanceof KeyframeEffect)) continue;
          const frames = source.effect.getKeyframes();
          if (!frames.some(frame => typeof frame.transform === "string")) continue;
          const mirror = canvas.animate(frames.map(frame => ({transform: frame.transform as string, offset: frame.offset,
            easing: frame.easing, composite: frame.composite})), source.effect.getTiming());
          mirror.playbackRate = source.playbackRate;
          if (source.startTime !== null) mirror.startTime = source.startTime;
          else mirror.currentTime = source.currentTime;
          if (source.playState === "paused") mirror.pause();
          layer.mirrors.set(source, mirror);
        }
        painted.add(rec);
        const clip = rec.clip;
        // Occluders: real content that can touch this roof. The cached layout rect is a superset of
        // the visible rect, so it rejects far elements before any ancestor walk.
        const occluders: Array<{ left: number; top: number; width: number; height: number }> = [];
        for (const element of contentElements) {
          if (element === rec.element || element.contains?.(rec.element)) continue;
          const raw = geometry.rect(element);
          if (raw.right < s.left || raw.left > s.left + s.width || raw.top > s.top + s.borderRadius || raw.bottom < s.top - s.maxHeight) continue;
          const box = geometry.visibleRect(element);
          if (!box) continue;
          if (box.right < s.left || box.left > s.left + s.width || box.top > s.top + s.borderRadius || box.bottom < s.top - s.maxHeight) continue;
          occluders.push(box);
        }
        // Everything that shapes the raster, in roof-local coordinates. An unchanged pile
        // (the common case) skips clear + redraw; scrolling alone never changes this value.
        const mix = (h: number, v: number) => (Math.imul(h, 31) + Math.round(v * 100)) | 0;
        let sig = mix(mix(mix(17, rasterWidth), rasterHeight), n);
        for (const v of [s.width, s.maxHeight, s.borderRadius, s.borderRadiusY ?? s.borderRadius]) sig = mix(sig, v);
        for (let i = 0; i < n; i++) sig = mix(sig, s.massBins[i] * 0.5);
        if (clip) for (const v of [clip.left - s.left, clip.top - s.top, clip.right - s.left, clip.bottom - s.top]) sig = mix(sig, v);
        else sig = mix(sig, 7);
        sig = mix(sig, occluders.length);
        for (const box of occluders) for (const v of [box.left - s.left, box.top - s.top, box.width, box.height]) sig = mix(sig, v);
        // Skip only when nothing moves: any scroll or CSS motion keeps the exact per-frame
        // repaint, and a 1 s refresh recovers a bitmap the browser may have discarded.
        if (quiet && layer.sig === sig && perfNow - (layer.paintedAt ?? -Infinity) < 1000) continue;
        layer.sig = sig;
        layer.paintedAt = perfNow;

        const context = layer.context;
        context.setTransform(1, 0, 0, 1, 0, 0);
        context.clearRect(0, 0, canvas.width, canvas.height);
        const pixelX = rasterWidth / Math.max(0.001, s.width);
        const pixelY = rasterHeight / Math.max(0.001, pad + (s.borderRadiusY ?? s.borderRadius) + 2);
        context.setTransform(pixelX, 0, 0, pixelY, -s.left * pixelX, -(s.top - pad) * pixelY);
        context.save();
        if (clip) {
          context.beginPath(); context.rect(clip.left, clip.top, Math.max(0, clip.right - clip.left), Math.max(0, clip.bottom - clip.top)); context.clip();
        }
        // Unlike the particle mask, a parent card/header must not cut out
        // its child's exterior roof. Only real content and unrelated controls
        // occlude piles. The roof itself follows the rounded external contour.
        for (const box of occluders) {
          context.beginPath(); context.rect(0, 0, window.innerWidth, window.innerHeight);
          context.rect(box.left, box.top, box.width, box.height); context.clip("evenodd");
        }
        const step = s.width / (n - 1);
        // The independent clip follows exact circular/elliptical arcs. A
        // sampled chord lies inside a CSS rounded corner and is never safe.
        context.beginPath();
        context.moveTo(s.left, Math.max(0, s.top - s.maxHeight - 2));
        context.lineTo(s.left + s.width, Math.max(0, s.top - s.maxHeight - 2));
        traceRoof(context, s, s.width, 0);
        context.closePath(); context.clip();
        // Cool body gradient: bright crest, bluish base. Heights are <= maxHeight, so the
        // gradient spans exactly the pile's own vertical range.
        let body: string | CanvasGradient = "#e9e7e2";
        const gradient = typeof context.createLinearGradient === "function"
          ? context.createLinearGradient(0, s.top - s.maxHeight, 0, s.top + 2) : undefined;
        if (gradient && typeof gradient.addColorStop === "function") {
          gradient.addColorStop(0, "#ffffff"); gradient.addColorStop(0.5, "#f0f3f7"); gradient.addColorStop(1, "#d6dee8");
          body = gradient;
        }
        for (let start = 0; start < n; start++) {
          if (binHeight(s, start) <= 0.06) continue;
          let end = start;
          while (end + 1 < n && binHeight(s, end + 1) > 0.06) end++;
          const left = Math.max(0, start - 1);
          const right = Math.min(n - 1, end + 1);
          context.beginPath();
          context.moveTo(s.left + left * step, s.top + surfaceContourOffsetAt(s, left / (n - 1)));
          const positions = Array.from({ length: right - left + 1 }, (_, index) => (left + index) * step);
          // Resolve the corner independently of bin spacing. Heights still use
          // the collision heightfield; sparse base chords must not eat a small
          // real corner deposit when the exact exterior clip is applied.
          for (let angle = 0; angle <= 32; angle++) {
            const x = s.borderRadius * (1 - Math.cos(angle * Math.PI / 64));
            for (const localX of [x, s.width - x]) {
              if (localX > left * step && localX < right * step) positions.push(localX);
            }
          }
          positions.sort((a, b) => a - b);
          let previousX = s.left + left * step;
          let previousY = s.top + surfaceContourOffsetAt(s, left / (n - 1));
          const crest: Array<[number, number]> = [[previousX, previousY]];
          for (const localX of positions) {
            const u = localX / s.width;
            const x = s.left + localX;
            const y = s.top + surfaceContourOffsetAt(s, u) - surfaceHeightAt(s, u);
            context.quadraticCurveTo((previousX + x) / 2, (previousY + y) / 2, x, y);
            previousX = x; previousY = y;
            crest.push([x, y]);
          }
          traceRoof(context, s, right * step, left * step);
          context.closePath();
          context.fillStyle = body;
          context.globalAlpha = 0.95;
          context.fill();
          // One-pixel lit edge along the crest only; the base edge stays untouched.
          if (typeof context.stroke !== "function") { start = end; continue; }
          context.beginPath();
          context.moveTo(crest[0][0], crest[0][1]);
          for (let i = 1; i < crest.length; i++) {
            context.quadraticCurveTo((crest[i - 1][0] + crest[i][0]) / 2, (crest[i - 1][1] + crest[i][1]) / 2, crest[i][0], crest[i][1]);
          }
          context.lineWidth = 0.9;
          context.lineJoin = "round";
          context.strokeStyle = "#ffffff";
          context.globalAlpha = 0.8;
          context.stroke();
          start = end;
        }
        context.restore();
      }

      for (const rec of capLayers.keys()) if (!painted.has(rec)) removeCapLayer(rec);

      const particleCount = powder.length;
      for (let index = 0; index < particleCount; index++) {
        const particle = powder[index];
        const gustW = windAt(particle.x, particle.y, gusts, now), airW = breezeAt(particle.x, particle.y, breezeTime);
        advancePowder(particle, dt, { x: gustW.x + airW.x, y: gustW.y + airW.y });
        // A saturated pool keeps a visible chunk; it must not shrink a large
        // tracked mass into a tiny powder dot without allocating its fragment.
        if (particle.life > 0 && particle.fragmentAfter !== undefined && particle.duration - particle.life >= particle.fragmentAfter && powder.length < maxPowder()) {
          particle.fragmentAfter = undefined;
          particle.radius = mobile ? 1.1 : 1.6;
          const half = (particle.mass ?? 0) / 2;
          particle.mass = half;
          powder.push({...particle, mass: half, vx: particle.vx + 18, radius: mobile ? 0.8 : 1.1});
          particle.vx -= 14;
        }
        if (particle.life <= 0) {
          if (particle.mass && particle.mass > 0) {
            ledger.airborne = Math.max(0, ledger.airborne - particle.mass);
            ledger.physicalOut += particle.mass;
          }
          continue;
        }
      }
      powder = powder.filter((p) => p.life > 0);
      // Share one mask per source, including fragments born this paint. Reads
      // still come exclusively from the shared geometry batch.
      const groups = new Map<string | undefined, Powder[]>();
      for (const particle of powder) {
        const group = groups.get(particle.sourceKey) ?? [];
        group.push(particle); groups.set(particle.sourceKey, group);
      }
      for (const [sourceKey, particles] of groups) {
        context.save();
        this.clipProtected(context, window.innerWidth, window.innerHeight, sourceKey ? keyToRecord.get(sourceKey)?.element : undefined);
        for (const particle of particles) {
          context.globalAlpha = Math.max(0, particle.life / particle.duration) * (mobile ? 0.6 : 0.85);
          context.fillStyle = "#edf3f8";
          context.beginPath();
          context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
          context.fill();
        }
        context.restore();
      }
      context.globalAlpha = 1;
    },
    getSurfaceDiagnostics: () => activeRecords.slice(0, MAX_VISIBLE).map(rec => {
      const actual = rec.element.getBoundingClientRect();
      const s = rec.state;
      const pileHeight = Math.max(0, ...Array.from(s.massBins, (_, i) => binHeight(s, i)));
      return { key: s.key, label: `${s.depth}:${rec.element.tagName?.toLowerCase() || "surface"}:${rec.element.dataset?.snowSurface || "edge"}`,
        rect: { left: actual.left, top: actual.top, width: actual.width, height: actual.height },
        roof: { left: s.left, top: s.top, width: s.width }, phase: s.phase,
        pileHeight, stored: totalSurfaceMass(s), landings: rec.landings,
        coverage: Array.from(s.massBins, (_, i) => binHeight(s, i) >= 0.35 ? 1 : 0).reduce<number>((a, b) => a + b, 0) / s.massBins.length,
        lastInteraction: rec.lastInteraction ? {...rec.lastInteraction} : null,
        maxEdgeGap: Math.max(Math.abs(s.left - actual.left), Math.abs(s.top - actual.top), Math.abs(s.width - actual.width)),
        visible: rec.visibleArea > 0 && !modalOpen };
    }),
    getLedger: () => ledger,
    getStats: () => ({
      trackedSurfaces: records.size,
      eligibleSurfaces: landingStates.length,
      frozenSurfaces: frozenCount,
      budgetExcludedSurfaces: budgetExcludedCount,
      evictions,
      geometryReads: geometry.reads(),
      dustCount: powder.length,
      ledgerError: ledgerDiscrepancy(ledger),
    }),
    closeLedger(reason: ClearReason = "route") {
      for (const rec of [...records.values()]) removeRecord(rec, reason);
      for (const p of powder) {
        if (p.mass && p.mass > 0) {
          ledger.airborne = Math.max(0, ledger.airborne - p.mass);
          ledgerRecordCleared(ledger, p.mass, reason);
        }
      }
      powder = [];
    },
    destroy() {
      clearCapLayers();
      geometry.clear();
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerover", onPointerOver);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerup", onPointerUp);
      document.removeEventListener("pointercancel", onPointerCancel);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const event of ["animationstart", "animationend", "animationcancel", "transitionrun", "transitionend", "transitioncancel"]) {
        document.removeEventListener(event, onMotion, true);
      }
      brand?.style.removeProperty("--hat-wind");
      brand?.style.removeProperty("--hat-pom-wind");
      if (previousDecor === undefined) delete root.dataset.snowDecor;
      else root.dataset.snowDecor = previousDecor;
      if (previousPaused === undefined) delete root.dataset.snowPaused;
      else root.dataset.snowPaused = previousPaused;
      records.clear();
      keyToRecord.clear();
      activeRecords = [];
      activeStates = [];
      landingStates = [];
      powder = [];
      gusts = [];
      clearingRecords = [];
    },
  };
}
