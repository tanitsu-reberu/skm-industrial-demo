import {
  advancePowder,
  binHeight,
  createMassLedger,
  createSurfaceState,
  ledgerDiscrepancy,
  ledgerRecordCleared,
  makeGust,
  planAndDeposit,
  rebinSurfaceConservative,
  releasePendingRoundRobin,
  shedSurfaceLocal,
  snowDelta,
  springStep,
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
  let lastBatch = -Infinity, reads = 0;
  const style = (element: Element): CSSStyleDeclaration => {
    let value = styles.get(element);
    if (!value) {
      const current = getComputedStyle(element);
      // ComputedStyle is live in browsers: retain a snapshot, not its lazy reads.
      value = Object.fromEntries(["display", "visibility", "opacity", "transform", "position", "overflow", "overflowX", "overflowY", "borderTopLeftRadius"].map(key => [key, current[key as keyof CSSStyleDeclaration]])) as unknown as CSSStyleDeclaration;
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
        cached = { box: element.getBoundingClientRect(), x: window.scrollX || 0, y: window.scrollY || 0, dynamic: dynamic(element) };
        rects.set(element, cached);
      }
      if (cached.dynamic) return cached.box;
      const dx = (window.scrollX || 0) - cached.x, dy = (window.scrollY || 0) - cached.y;
      if (!dx && !dy) return cached.box;
      return { x: cached.box.left - dx, y: cached.box.top - dy, width: cached.box.width, height: cached.box.height, left: cached.box.left - dx, right: cached.box.right - dx, top: cached.box.top - dy, bottom: cached.box.bottom - dy } as DOMRect;
    },
    begin(now: number, full: boolean) {
      if (full) { rects.clear(); styles.clear(); }
      if (now === lastBatch && !full) return;
      lastBatch = now;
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
      }
      lastBatch = -Infinity;
    },
    clear() { rects.clear(); styles.clear(); moving.clear(); },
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
  measuredTop: number;
  measuredLeft: number;
  measuredScroll: number;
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
  clearStartBins?: Float32Array;
  clearStartPending?: MassU;
};

const SURFACES = '[data-snow-surface], button, a.smooth-button, a.smooth-card, a.skm-nav-link, nav a, [role="tab"]';
const EXCLUDED_ANCESTORS = '[role="dialog"], [data-no-snow], [inert], form, #mobile-navigation';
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
  const isCard = marker === "card" || marker === "block";
  const base = isCard ? (mobile ? 2.5 : 5) : (mobile ? 1.5 : 2.5);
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
  const keyToRecord = new Map<string, RoofRecord>();
  let nextGeneration = 1;
  let activeRecords: RoofRecord[] = [];
  let activeStates: SurfaceState[] = [];
  let landingStates: SurfaceState[] = [];
  let powder: Powder[] = [];
  let gusts: Gust[] = [];
  let pendingCursor = 0;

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
  let lastPointer: { x: number; y: number; at: number } | undefined;
  let tapCandidate: { id: number; x: number; y: number; target: EventTarget | null } | undefined;
  let lastTappedEl: HTMLElement | null = null;
  let nextGustAt = 0;

  // Damped spring for hat wind (MOT-01: omega = 10, zeta = 0.8)
  let hatAngle = 0;
  let hatVel = 0;
  let pomAngle = 0;
  let pomVel = 0;
  let brand: HTMLElement | null = null;
  let brandBox: DOMRect | undefined;
  let topBoundary = 0;
  let bottomBoundary = window.innerHeight;
  const MASK_LIMIT = 256;
  let protectedElements: Element[] = [];
  let maskOverflow = false;

  // Clear-visible animation state (INT-03: 450 ms, merges concurrent calls)
  let clearingUntil = 0;
  let clearStartedAt = 0;
  let clearSteppedAt = 0;
  let clearingRecords: RoofRecord[] = [];

  const isMobile = () => window.innerWidth < 768 || window.matchMedia?.("(pointer: coarse)")?.matches === true;
  let mobile = isMobile();
  const scrollY = () => window.scrollY || 0;
  const maxPowder = () => (mobile ? MAX_POWDER_MOBILE : MAX_POWDER_DESKTOP);

  const removeRecord = (rec: RoofRecord, reason: ClearReason) => {
    if (!records.has(rec.element)) return;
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
    return Boolean(document.querySelector('[role="dialog"], #mobile-navigation'));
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
          measuredTop: 0,
          measuredLeft: 0,
          measuredScroll: 0,
          fixed: Boolean(element.closest("header, .fixed")),
          eligibleAt: now + 650,
          stablePaints: 0,
          lastRectTop: Number.NaN,
          lastRectLeft: Number.NaN,
          lastSeenAt: now,
          visibleArea: 0,
          distToCenter: Infinity,
          dustMass: 0,
        };
        records.set(element, rec);
        keyToRecord.set(key, rec);
      }
      brand = document.querySelector<HTMLElement>(".winter-brand");
      const protectedNodes = document.querySelectorAll('form, [role="dialog"], [data-no-snow], [inert], input, textarea, select, img, picture, video, iframe, h1, h2, h3, h4, p, label, button, a, header, nav.fixed, #mobile-navigation');
      maskOverflow = protectedNodes.length > MASK_LIMIT;
      protectedElements = Array.from(protectedNodes).slice(0, MASK_LIMIT);
      rescan = false;
    }

    // Single DOM read-batch (GEO-01)
    const measured: Array<{ rec: RoofRecord; box: DOMRect; borderRadius: number; hasUnsupportedTransform: boolean }> = [];
    for (const rec of records.values()) {
      const box = geometry.rect(rec.element);
      const style = geometry.style(rec.element);
      const borderRadius = Number.parseFloat((style as CSSStyleDeclaration).borderTopLeftRadius || "0") || 0;
      const transform = (style as CSSStyleDeclaration).transform || "";
      // Exclude rotated/skewed surfaces from collision while mid-transition (GEO-01)
      const hasUnsupportedTransform = Boolean(
        transform && transform !== "none" && /matrix\([^)]*\)/.test(transform) && !/^matrix\(1,\s*0,\s*0,\s*1,/.test(transform),
      );
      measured.push({ rec, box, borderRadius, hasUnsupportedTransform });
    }
    brandBox = brand ? geometry.rect(brand) : undefined;
    topBoundary = (document.querySelector("header") ? geometry.rect(document.querySelector("header")!).bottom : 0);
    bottomBoundary = window.innerHeight;
    for (const nav of document.querySelectorAll("nav.fixed")) {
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
      rec.state.top = box.top + 1;
      rec.state.height = box.height;
      rec.measuredTop = rec.state.top;
      rec.measuredLeft = rec.state.left;
      rec.measuredScroll = scrollY();

      const visW = Math.max(0, Math.min(viewportW, box.right) - Math.max(0, box.left));
      const visH = Math.max(0, Math.min(viewportH, box.top + box.height) - Math.max(0, box.top));
      const inView =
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
    gusts = [];
  };
  const onResize = () => {
    measuredAt = -1000;
    dirty = true;
    rescan = true;
  };
  const onMutation = () => {
    modalOpen = checkModalOpen();
    clock.pause(document.hidden || modalOpen, performance.now());
    dirty = true;
    rescan = true;
    measuredAt = -1000;
  };
  const onMotion = (event: Event) => {
    if (typeof Element !== "undefined" && event.target instanceof Element && event.target.closest(".winter-hat")) return;
    const property = (event as TransitionEvent).propertyName;
    if (property && !["transform", "opacity", "height", "width"].includes(property)) return;
    dirty = true;
    measuredAt = -1000;
    motionUntil = performance.now() + 700;
    geometry.motion(event, performance.now());
  };
  const onVisibility = () => {
    clock.pause(document.hidden || checkModalOpen(), performance.now());
    root.dataset.snowPaused = String(document.hidden);
    lastPointer = undefined;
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

  const triggerLocalTapShed = (el: HTMLElement, clientX: number) => {
    const rec = records.get(el);
    if (!rec || !activeRecords.includes(rec) || rec.state.phase !== "eligible") return;
    lastTappedEl = el;
    const freeSlots = Math.max(0, maxPowder() - powder.length);
    if (freeSlots <= 0) return;
    const res = shedSurfaceLocal(rec.state, clientX, 55, 0.18, freeSlots * 12);
    if (res.removed <= 0) return;
    ledger.stored = Math.max(0, ledger.stored - res.removed);
    ledger.airborne += res.removed;
    if (!emitPowder(res.weightedX, rec.state.top, res.removed, (res.weightedX - clientX) * 0.8, 0, true)) {
      ledger.airborne = Math.max(0, ledger.airborne - res.removed);
      ledger.physicalOut += res.removed;
    }
  };

  const onPointerMove = (event: PointerEvent) => {
    if (reduced || event.pointerType !== "mouse" || event.buttons || document.hidden || modalOpen) return;
    const now = performance.now();
    if (now - scrolledAt < 180) {
      lastPointer = undefined;
      return;
    }
    const point = { x: event.clientX, y: event.clientY, at: now };
    if (lastPointer && now >= nextGustAt) {
      const gust = makeGust(lastPointer, point, now - lastPointer.at, now);
      if (gust) {
        gusts.push(gust);
        gusts = gusts.slice(-MAX_GUSTS);
        nextGustAt = now + 45;
      }
    }
    if (!lastPointer || now - lastPointer.at >= 8) lastPointer = point;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (reduced || document.hidden || !event.isPrimary || modalOpen) return;
    if (event.pointerType === "touch") {
      // INT-02: defer touch shedding until confirmed tap on pointerup (no scroll interference)
      tapCandidate = { id: event.pointerId, x: event.clientX, y: event.clientY, target: event.target };
      return;
    }
    if (event.button !== 0) return;
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(SURFACES) : null;
    if (el) triggerLocalTapShed(el, event.clientX);
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!tapCandidate || event.pointerId !== tapCandidate.id) return;
    const cand = tapCandidate;
    tapCandidate = undefined;
    if (reduced || document.hidden || modalOpen) return;
    if (Math.hypot(event.clientX - cand.x, event.clientY - cand.y) > 10) return;
    const el = cand.target instanceof Element ? cand.target.closest<HTMLElement>(SURFACES) : null;
    if (el) triggerLocalTapShed(el, event.clientX);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (reduced || document.hidden || modalOpen) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const el = event.target instanceof Element ? event.target.closest<HTMLElement>(SURFACES) : null;
    if (!el) return;
    const rec = records.get(el);
    if (!rec) return;
    triggerLocalTapShed(el, rec.state.left + rec.state.width / 2);
  };

  const observer = enabled && !reduced ? new MutationObserver(onMutation) : undefined;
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
    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("pointerup", onPointerUp, { passive: true });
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
    if (!rec || now < rec.eligibleAt || rec.state.phase !== "eligible") return false;
    const mass = Math.max(4, Math.min(12, radius * 5));
    const res = planAndDeposit(rec.state, hit.localU, mass, 1, totalPending);
    if (!res.accepted) return false;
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
    if (!rec || rec.state.phase !== "eligible") return miss;
    const res = planAndDeposit(rec.state, hit.localU, mass, freeAirborneSlots, totalPending);
    if (!res.accepted) return miss;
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
    const targets = activeRecords.filter((r) => r.state.phase === "eligible" || r.state.phase === "clearing");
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

  const stepClearing = (now: number) => {
    if (clearingRecords.length === 0 || now <= clearSteppedAt) return;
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

  return {
    refresh(now: number, seconds: number) {
      if (!enabled || reduced) return;
      modalOpen = checkModalOpen();
      clock.pause(document.hidden || modalOpen, now);
      const activeNow = clock.now(now);
      if (clock.isPaused()) return;
      const dt = snowDelta(seconds);
      // GEO-01: quiet <= 10 Hz / 800 ms fallback; active motion <= paint rate
      const fullBatch = now - measuredAt >= (dirty ? 100 : 800);
      geometry.begin(now, fullBatch);
      if (fullBatch) measure(now);
      // Shared cached batch: ordinary document rects follow scroll deltas;
      // sticky/fixed, inner-scroll and motion targets refresh their actual rects.
      const activeGeometry = activeRecords.map((rec) => ({rec, box: geometry.rect(rec.element), style: geometry.style(rec.element)}));
      for (const {rec, box, style} of activeGeometry) {
        rec.state.left = box.left;
        rec.state.top = box.top + 1;
        const transform = style.transform || "none";
        let unsupported = transform !== "none" && !/^matrix\(1,\s*0,\s*0,\s*1,/.test(transform);
        let hidden = style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.95;
        let ancestor = rec.element.parentElement;
        const clip = {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight};
        let ancestorCount = 0;
        while (ancestor && ancestor !== document.body && ancestorCount++ < 32) {
          const parentStyle = geometry.style(ancestor);
          const parentTransform = parentStyle.transform || "none";
          unsupported ||= parentTransform !== "none" && !/^matrix\(1,\s*0,\s*0,\s*1,/.test(parentTransform);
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
        const resized = Math.abs(box.width - rec.state.width) > 1 || Math.abs(box.height - rec.state.height) > 1;
        if (unsupported || resized || hidden) {
          if (rec.state.phase !== "clearing") rec.state.phase = "revealing";
          dirty = true;
          // Stale widths / unsupported transforms must not draw an incorrect roof.
          rec.visibleArea = 0;
        } else rec.visibleArea = Math.max(0, box.width * box.height);
      }
      landingStates = activeStates.filter(
        (s) =>
          s.phase === "eligible" &&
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

      // Hat damped spring response (MOT-01: omega = 10, zeta = 0.8, cloth +-3 deg, pom +-8 deg)
      if (brand && brandBox) {
        const wind = windAt(brandBox.left + brandBox.width / 2, brandBox.top, gusts, now);
        const targetHat = Math.max(-3, Math.min(3, wind.x / 60));
        const targetPom = Math.max(-8, Math.min(8, -targetHat * 2.4));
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
    /** Apply one union exclusion mask to particles, piles and dust. Even-odd
     * overlapping holes re-enable pixels, so intersect independent hole clips. */
    clipProtected(context: CanvasRenderingContext2D, width: number, height: number) {
      const viewport = window.visualViewport;
      context.beginPath();
      context.rect(viewport?.offsetLeft ?? 0, viewport?.offsetTop ?? 0, viewport?.width ?? window.innerWidth, viewport?.height ?? window.innerHeight);
      context.clip();
      if (maskOverflow) { context.beginPath(); context.rect(0, 0, 0, 0); context.clip(); return; }
      const rects = protectedElements.map((element) => geometry.rect(element));
      for (const box of rects) {
        if (box.width <= 0 || box.height <= 0) continue;
        context.beginPath();
        context.rect(0, 0, width, height);
        // Content starts below the external top-edge pile.
        context.rect(box.left, box.top + 1, box.width, Math.max(0, box.height - 1));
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
    invalidateGeometry(reason: "resize" | "scroll" | "reveal" | "filter") {
      dirty = true;
      rescan = true;
      if (reason === "reveal") motionUntil = performance.now() + 700;
    },
    isModalOpen: () => modalOpen,
    wind(x: number, y: number, now: number) {
      return windAt(x, y, gusts, now);
    },
    drawPowder(context: CanvasRenderingContext2D, seconds: number, now = 0) {
      if (modalOpen) return;
      const dt = snowDelta(seconds);
      for (const s of activeStates) {
        if (s.phase !== "eligible" && s.phase !== "clearing") continue;
        if (s.top < 0 || s.top >= window.innerHeight || (keyToRecord.get(s.key)?.visibleArea ?? 0) <= 0) continue;
        const rec = keyToRecord.get(s.key);
        if (!rec?.fixed && (s.top < topBoundary || s.top >= bottomBoundary)) continue;
        const n = s.massBins.length;
        if (n < 2) continue;
        const clip = rec?.clip;
        context.save();
        if (clip) {
          context.beginPath(); context.rect(clip.left, clip.top, Math.max(0, clip.right - clip.left), Math.max(0, clip.bottom - clip.top)); context.clip();
        }
        const step = (s.width - 4) / (n - 1);
        for (let start = 0; start < n; start++) {
          if (binHeight(s, start) <= 0.06) continue;
          let end = start;
          while (end + 1 < n && binHeight(s, end + 1) > 0.06) end++;
          const left = Math.max(0, start - 1);
          const right = Math.min(n - 1, end + 1);
          context.beginPath();
          context.moveTo(s.left + 2 + left * step, s.top + s.contour[left]);
          for (let i = left; i <= right; i++) {
            const x = s.left + 2 + i * step;
            const y = s.top + s.contour[i] - binHeight(s, i);
            const nextIdx = Math.min(i + 1, right);
            const nextY = s.top + s.contour[nextIdx] - binHeight(s, nextIdx);
            context.quadraticCurveTo(x, y, Math.min(s.left + s.width - 2, x + step / 2), (y + nextY) / 2);
          }
          context.lineTo(s.left + 2 + right * step, s.top + s.contour[right]);
          context.closePath();
          context.fillStyle = "#e9e7e2";
          context.globalAlpha = 0.94;
          context.fill();
          start = end;
        }
        context.restore();
      }

      for (const particle of powder) {
        advancePowder(particle, dt, windAt(particle.x, particle.y, gusts, now));
        if (particle.life <= 0) {
          if (particle.mass && particle.mass > 0) {
            ledger.airborne = Math.max(0, ledger.airborne - particle.mass);
            ledger.physicalOut += particle.mass;
          }
          continue;
        }
        context.globalAlpha = Math.max(0, particle.life / particle.duration) * (mobile ? 0.45 : 0.78);
        context.fillStyle = "#edf3f8";
        context.beginPath();
        context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        context.fill();
      }
      powder = powder.filter((p) => p.life > 0);
      context.globalAlpha = 1;
    },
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
      geometry.clear();
      observer?.disconnect();
      window.removeEventListener("scroll", onScroll, true);
      window.visualViewport?.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("pointerup", onPointerUp);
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
