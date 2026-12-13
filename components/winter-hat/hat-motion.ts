import {
  REST_POSE, clamp, createBody, createInput, idleDraft, isAtRest, kick, settle, stepHat,
  type HatPose,
} from "./hat-physics";
import { capPath } from "./hat-shape";
import { MAX_GUSTS, makeGust, windAt, type Gust } from "./hat-wind";

export type HatMotionOptions = {
  /**
   * Compute cursor wind inside this controller (gusts from fast mouse movement near the logo).
   * Leave false on the site: the existing snow controller already writes --hat-wind, and this
   * controller reads it, so nothing is counted twice.
   */
  ownWind?: boolean;
  /** Rare random drafts of air while the page is idle. */
  idle?: boolean;
};

export type HatMotion = {
  destroy(): void;
  /** Push the hat from code, e.g. on a route change. Positive = clockwise, in deg/s. */
  gust(strength: number): void;
  /** The trick: the hat jumps, spins once and lands in a puff of snow. Also on double click. */
  flip(): void;
};

const VAR_NAMES: Record<keyof HatPose, string> = {
  rot: "--hat-rot", skew: "--hat-skew", lift: "--hat-lift", sx: "--hat-sx", sy: "--hat-sy",
  tipX: "--hat-tipx", tipY: "--hat-tipy", pom: "--hat-pom", psx: "--hat-psx", psy: "--hat-psy",
  tx: "--hat-tx", ty: "--hat-ty", brandScale: "--brand-s", flipY: "--hat-fy", flipRot: "--hat-fr",
};
const POSE_KEYS = Object.keys(VAR_NAMES) as (keyof HatPose)[];

const NOOP: HatMotion = { destroy() {}, gust() {}, flip() {} };

export function createHatMotion(el: HTMLElement, options: HatMotionOptions = {}): HatMotion {
  const { ownWind = false, idle = true } = options;
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  if (!win) return NOOP;

  const reduce = win.matchMedia("(prefers-reduced-motion: reduce)");
  let enabled = !reduce.matches;

  const body = createBody();
  const input = createInput();
  const written: Partial<Record<keyof HatPose, string>> = {};

  let raf = 0;
  let last = 0;
  let idleTimer = 0;
  let touchTimer = 0;
  let pageVisible = doc.visibilityState !== "hidden";
  let onScreen = true;
  let lastScrollY = win.scrollY;
  let prevWind = 0;
  let prevWindV = 0;
  let gusts: Gust[] = [];
  let lastPointer: { x: number; y: number; at: number } | undefined;
  let nextGustAt = 0;

  // Cap silhouette: every element marked data-hat-cap shares the same bendable outline.
  const capEls = Array.from(el.querySelectorAll<SVGPathElement>("[data-hat-cap]"));
  let capKey = "";

  // Snow that shakes off the cuff and pompom. Pool of circles already present in the SVG.
  type Flake = { node: SVGCircleElement; alive: boolean; x: number; y: number; vx: number; vy: number; age: number; life: number; r: number };
  const flakes: Flake[] = Array.from(el.querySelectorAll<SVGCircleElement>("[data-hat-flake]")).map((node) => ({
    node, alive: false, x: 0, y: 0, vx: 0, vy: 0, age: 0, life: 1, r: 3,
  }));
  let nextShakeAt = 0;
  let flipStart = 0;
  const FLIP_MS = 760;
  let rectAt = 0;
  let center = { x: 0, y: 0, w: 1 };

  const sitePaused = () => doc.documentElement.dataset.snowPaused === "true";
  const canAnimate = () => enabled && pageVisible && !sitePaused();


  function emitFlakes(count: number, fromX: number, toX: number, y: number, up: number) {
    let left = count;
    for (const f of flakes) {
      if (left <= 0) break;
      if (f.alive) continue;
      f.alive = true;
      f.x = fromX + Math.random() * (toX - fromX);
      f.y = y + Math.random() * 6;
      f.vx = (Math.random() - 0.5) * 70;
      f.vy = -up * (0.7 + Math.random() * 0.9);
      f.age = 0;
      f.life = 0.55 + Math.random() * 0.5;
      f.r = 1.9 + Math.random() * 2.4;
      left--;
    }
  }

  function stepFlakes(dt: number): boolean {
    let any = false;
    for (const f of flakes) {
      if (!f.alive) continue;
      f.age += dt;
      if (f.age >= f.life) {
        f.alive = false;
        f.node.setAttribute("fill-opacity", "0");
        f.node.setAttribute("stroke-opacity", "0");
        continue;
      }
      any = true;
      f.vy += 260 * dt;
      f.vx *= 1 - Math.min(1, dt * 1.6);
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      const o = (1 - f.age / f.life) ** 0.8;
      f.node.setAttribute("cx", f.x.toFixed(1));
      f.node.setAttribute("cy", f.y.toFixed(1));
      f.node.setAttribute("r", (f.r * (0.7 + 0.3 * o)).toFixed(2));
      f.node.setAttribute("fill-opacity", o.toFixed(2));
      f.node.setAttribute("stroke-opacity", (o * 0.9).toFixed(2));
    }
    return any;
  }

  function writeCap(pose: HatPose) {
    if (!capEls.length) return;
    const x = Math.round(pose.tipX * 20) / 20;
    const y = Math.round(pose.tipY * 20) / 20;
    const key = `${x}|${y}`;
    if (key === capKey) return;
    capKey = key;
    const d = capPath(x, y);
    for (const node of capEls) node.setAttribute("d", d);
  }

  const BRIM_X0 = 24, BRIM_X1 = 168, BRIM_Y = 18;

  function write(pose: HatPose) {
    writeCap(pose);
    for (const key of POSE_KEYS) {
      const value = pose[key].toFixed(2);
      if (written[key] !== value) {
        written[key] = value;
        el.style.setProperty(VAR_NAMES[key], value);
      }
    }
  }

  function clearVars() {
    for (const key of POSE_KEYS) el.style.removeProperty(VAR_NAMES[key]);
    for (const key of POSE_KEYS) delete written[key];
  }

  function readSiteWind(): number {
    const n = parseFloat(el.style.getPropertyValue("--hat-wind"));
    return Number.isFinite(n) ? n : 0;
  }

  function wake() {
    if (raf || !canAnimate()) return;
    last = win!.performance.now();
    lastScrollY = win!.scrollY;
    raf = win!.requestAnimationFrame(tick);
  }

  function tick(now: number) {
    raf = 0;
    if (!canAnimate()) return;
    const dt = clamp((now - last) / 1000, 0.001, 0.033);
    last = now;

    // Scroll velocity, low-passed so a mouse-wheel notch reads as a breath, not a jolt.
    const sy = win!.scrollY;
    const instant = (sy - lastScrollY) / dt;
    lastScrollY = sy;
    input.scrollV += (instant - input.scrollV) * Math.min(1, dt * 10);
    if (Math.abs(input.scrollV) < 6 && instant === 0) input.scrollV = 0;

    // Wind already smoothed by the site's own controller (--hat-wind). Its second derivative
    // lets the pompom swing against it without this file knowing how the wind is made.
    const sw = readSiteWind();
    const windV = (sw - prevWind) / dt;
    const rawAcc = (windV - prevWindV) / dt;
    input.windAcc += (clamp(rawAcc, -2500, 2500) - input.windAcc) * 0.35;
    prevWind = sw;
    prevWindV = windV;
    input.windDeg = sw;

    if (ownWind) {
      gusts = gusts.filter((g) => now - g.born < g.duration);
      if (gusts.length) {
        const r = el.getBoundingClientRect();
        const w = windAt(r.left + r.width / 2, r.top, gusts, now);
        input.windTarget = clamp(w.x / 32, -6.5, 6.5);
      } else {
        input.windTarget = 0;
      }
    }

    const pose = stepHat(body, input, dt);
    if (flipStart) {
      const u = (now - flipStart) / FLIP_MS;
      if (u >= 1) {
        flipStart = 0;
        kick(body, { squash: -2.8, pom: 260, lift: 40 });
        emitFlakes(10, BRIM_X0, BRIM_X1, BRIM_Y, 120);
        emitFlakes(4, 182, 196, 22, 100);
      } else {
        const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
        pose.flipRot = e * 360;
        pose.flipY = -80 * 4 * u * (1 - u);
        pose.sy *= 1 + 0.06 * Math.sin(u * Math.PI);
      }
    }
    write(pose);
    if (Math.abs(body.rot.v) > 85 && now >= nextShakeAt) {
      nextShakeAt = now + 260;
      emitFlakes(2, BRIM_X0, BRIM_X1, BRIM_Y, 40);
    }
    const flakesAlive = stepFlakes(dt);

    if (!flakesAlive && !flipStart && isAtRest(body, input) && !gusts.length && input.scrollV === 0) {
      settle(body, input);
      input.windAcc = 0;
      if (!input.hover) write(REST_POSE);
      return; // sleep: no frames are spent while nothing moves
    }
    raf = win!.requestAnimationFrame(tick);
  }

  function hoverOn(dirX: number) {
    const d = dirX === 0 ? 1 : Math.sign(dirX);
    input.hover = true;
    input.near = 0;
    kick(body, { rot: 100 * d, pom: -280 * d, lift: -60, squash: 1.1 });
    emitFlakes(3, BRIM_X0, BRIM_X1, BRIM_Y, 55);
    wake();
  }

  function hoverOff(dirX: number) {
    const d = dirX === 0 ? 1 : Math.sign(dirX);
    input.hover = false;
    input.pressed = false;
    input.pointerX = 0;
    input.pointerY = 0;
    kick(body, { rot: 60 * d, pom: 150 * d, squash: -0.6 });
    wake();
  }

  function onPointerEnter(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    hoverOn(e.movementX);
  }

  function onPointerMove(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    const r = el.getBoundingClientRect();
    input.pointerX = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
    input.pointerY = clamp((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1, 1);
    wake();
  }

  function onPointerLeave(e: PointerEvent) {
    if (e.pointerType === "touch") return;
    hoverOff(e.movementX);
  }

  function onPointerDown(e: PointerEvent) {
    input.pressed = true;
    kick(body, { pom: -110 });
    if (e.pointerType === "touch") {
      win!.clearTimeout(touchTimer);
      hoverOn(0);
    }
    wake();
  }

  function onPointerUp(e: PointerEvent) {
    if (!input.pressed) return;
    input.pressed = false;
    kick(body, { pom: 150, lift: -70 }); // the release "pop": the squash spring overshoots, the pompom jumps
    emitFlakes(7, BRIM_X0, BRIM_X1, BRIM_Y, 95);
    emitFlakes(3, 182, 196, 22, 85);
    if (e.pointerType === "touch") {
      touchTimer = win!.setTimeout(() => hoverOff(0), 380);
    }
    wake();
  }

  function onPointerCancel(e: PointerEvent) {
    input.pressed = false;
    if (e.pointerType === "touch") {
      win!.clearTimeout(touchTimer);
      touchTimer = 0;
      hoverOff(0);
    }
    wake();
  }

  function flip() {
    if (flipStart || !canAnimate()) return;
    flipStart = win!.performance.now();
    kick(body, { pom: -320, lift: -30 });
    emitFlakes(4, BRIM_X0, BRIM_X1, BRIM_Y, 80);
    wake();
  }

  function onDoubleClick() {
    flip();
  }

  function onNear(e: PointerEvent) {
    if (e.pointerType !== "mouse" || input.hover || !canAnimate()) return;
    const now = e.timeStamp;
    if (now - rectAt > 400) {
      const r = el.getBoundingClientRect();
      center = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.max(40, r.width) };
      rectAt = now;
    }
    const dx = e.clientX - center.x;
    const dist = Math.hypot(dx, e.clientY - center.y);
    const reach = center.w * 2.6;
    const near = dist < reach && dist > center.w * 0.5 ? clamp(dx / reach, -1, 1) * (1 - dist / reach) * 2.2 : 0;
    if (Math.abs(near - input.near) > 0.03) {
      input.near = clamp(near, -1, 1);
      wake();
    }
  }

  function onFocus() {
    if (el.matches(":focus-visible")) hoverOn(0);
  }

  function onBlur() {
    if (input.hover) hoverOff(0);
  }

  function onWindowPointerMove(e: PointerEvent) {
    if (e.pointerType !== "mouse" || e.buttons !== 0 || !canAnimate()) return;
    const now = win!.performance.now();
    const point = { x: e.clientX, y: e.clientY, at: now };
    if (lastPointer && now >= nextGustAt) {
      const gust = makeGust(lastPointer, point, now - lastPointer.at, now);
      if (gust) {
        gusts = [...gusts, gust].slice(-MAX_GUSTS);
        nextGustAt = now + 45;
        wake();
      }
    }
    if (!lastPointer || now - lastPointer.at >= 8) lastPointer = point;
  }

  function scheduleIdle() {
    if (!idle || idleTimer || !enabled || !pageVisible) return;
    idleTimer = win!.setTimeout(() => {
      idleTimer = 0;
      if (canAnimate() && onScreen && !input.hover) {
        const strong = Math.random() < 0.3;
        idleDraft(body, Math.random() < 0.5 ? -1 : 1, strong);
        if (strong) emitFlakes(2, BRIM_X0, BRIM_X1, BRIM_Y, 30);
        wake();
      }
      scheduleIdle();
    }, 4000 + Math.random() * 5000);
  }

  function onVisibility() {
    pageVisible = doc.visibilityState !== "hidden";
    if (pageVisible) {
      lastPointer = undefined;
      wake();
      scheduleIdle();
    } else {
      if (raf) win!.cancelAnimationFrame(raf);
      raf = 0;
      win!.clearTimeout(idleTimer);
      idleTimer = 0;
      gusts = [];
    }
  }

  function onReduceChange() {
    enabled = !reduce.matches;
    if (!enabled) {
      win!.clearTimeout(idleTimer);
      idleTimer = 0;
      if (raf) win!.cancelAnimationFrame(raf);
      raf = 0;
      clearVars();
      capKey = "";
      for (const node of capEls) node.setAttribute("d", capPath());
    } else {
      wake();
      scheduleIdle();
    }
  }

  // The site's wind controller changes --hat-wind from outside; wake up when it does.
  const mutation = new win.MutationObserver(() => {
    if (Math.abs(readSiteWind() - prevWind) > 0.005) wake();
  });
  mutation.observe(el, { attributes: true, attributeFilter: ["style"] });

  const io = typeof win.IntersectionObserver === "function"
    ? new win.IntersectionObserver((entries) => { onScreen = entries[entries.length - 1]?.isIntersecting ?? true; })
    : undefined;
  io?.observe(el);

  el.dataset.hatMotion = "on";
  el.addEventListener("pointerenter", onPointerEnter);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerleave", onPointerLeave);
  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointercancel", onPointerCancel);
  el.addEventListener("dblclick", onDoubleClick);
  el.addEventListener("focus", onFocus);
  el.addEventListener("blur", onBlur);
  win.addEventListener("scroll", wake, { passive: true });
  win.addEventListener("pointermove", onNear, { passive: true });
  if (ownWind) win.addEventListener("pointermove", onWindowPointerMove, { passive: true });
  doc.addEventListener("visibilitychange", onVisibility);
  reduce.addEventListener("change", onReduceChange);
  scheduleIdle();

  return {
    flip,
    gust(strength: number) {
      kick(body, { rot: strength, pom: -strength * 2.5 });
      if (Math.abs(strength) > 40) emitFlakes(3, BRIM_X0, BRIM_X1, BRIM_Y, 50);
      wake();
    },
    destroy() {
      if (raf) win.cancelAnimationFrame(raf);
      win.clearTimeout(idleTimer);
      win.clearTimeout(touchTimer);
      mutation.disconnect();
      io?.disconnect();
      el.removeEventListener("pointerenter", onPointerEnter);
      el.removeEventListener("pointermove", onPointerMove);
      el.removeEventListener("pointerleave", onPointerLeave);
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerCancel);
      el.removeEventListener("dblclick", onDoubleClick);
      el.removeEventListener("focus", onFocus);
      el.removeEventListener("blur", onBlur);
      win.removeEventListener("scroll", wake);
      win.removeEventListener("pointermove", onNear);
      win.removeEventListener("pointermove", onWindowPointerMove);
      doc.removeEventListener("visibilitychange", onVisibility);
      reduce.removeEventListener("change", onReduceChange);
      clearVars();
      const rest = capPath();
      for (const node of capEls) node.setAttribute("d", rest);
      for (const f of flakes) { f.node.setAttribute("fill-opacity", "0"); f.node.setAttribute("stroke-opacity", "0"); }
      delete el.dataset.hatMotion;
    },
  };
}
