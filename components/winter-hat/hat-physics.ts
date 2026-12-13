/**
 * Hat physics v2 — one small simulation instead of a pile of independent keyframes.
 *
 * Every interaction (hover, leave, press, release, scroll, wind, idle draft) only
 * pushes energy into the same set of springs, so motion is always continuous:
 * leaving the logo mid-greeting never snaps, pressing during a settle never restarts.
 *
 * Pure functions, no DOM — safe to unit-test in Node.
 */

export type Spring = { x: number; v: number };

export const spring = (x = 0): Spring => ({ x, v: 0 });
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** One semi-implicit Euler step of a damped spring. Returns the acceleration it applied. */
export function stepSpring(s: Spring, target: number, dt: number, omega: number, zeta: number): number {
  const a = omega * omega * (target - s.x) - 2 * zeta * omega * s.v;
  s.v += a * dt;
  s.x += s.v * dt;
  return a;
}

/** Tuning in one place. omega = stiffness (1/s), zeta = damping ratio (<1 overshoots). */
export const TUNING = {
  rot: { omega: 11, zeta: 0.62 },     // cap sway, degrees
  lift: { omega: 15, zeta: 0.5 },     // cap rises off the cuff, svg units
  squash: { omega: 28, zeta: 0.45 },  // press / release pop
  hover: { omega: 14, zeta: 0.55 },   // logo growth 0..1
  tilt: { omega: 13, zeta: 0.85 },    // pointer parallax -1..1
  pom: { omega: 9.5, zeta: 0.3 },    // pompom pendulum, degrees relative to cap
  pomCoupling: 0.85,                  // how much of the cap's angular acceleration the pompom "feels"
  maxRot: 14,
  maxPom: 26,
  hoverLift: -4,
  hoverScale: 0.07,
  pressSquash: 0.9,
} as const;

export type HatBody = {
  rot: Spring;
  lift: Spring;
  squash: Spring;
  hover: Spring;
  tx: Spring;
  ty: Spring;
  pom: Spring;
};

export type HatInput = {
  hover: boolean;
  pressed: boolean;
  /** pointer position inside the logo, -1..1 */
  pointerX: number;
  pointerY: number;
  /** wind the simulation should lean into (deg) — fed through the rot spring */
  windTarget: number;
  /** wind that is already smoothed elsewhere (deg), e.g. the site's existing --hat-wind */
  windDeg: number;
  /** angular acceleration of that external wind (deg/s²), so the pompom can lag behind it */
  windAcc: number;
  /** smoothed page scroll velocity, px/s */
  scrollV: number;
  /** cursor nearby but not hovering: -1..1, sign = side, magnitude = closeness */
  near: number;
};

export type HatPose = {
  rot: number; skew: number; lift: number; sx: number; sy: number;
  /** how far the cap tip is dragged (svg units): lags the sway and trails behind quick lifts */
  tipX: number; tipY: number; pom: number; psx: number; psy: number;
  tx: number; ty: number; brandScale: number;
  /** whole-hat trick: vertical jump in % of the hat's height and spin in degrees */
  flipY: number; flipRot: number;
};

export const createBody = (): HatBody => ({
  rot: spring(), lift: spring(), squash: spring(1), hover: spring(), tx: spring(), ty: spring(), pom: spring(),
});

export const createInput = (): HatInput => ({
  hover: false, pressed: false, pointerX: 0, pointerY: 0, windTarget: 0, windDeg: 0, windAcc: 0, scrollV: 0, near: 0,
});

export function targets(i: HatInput) {
  const scrollLean = clamp(-i.scrollV * 0.0035, -3.2, 3.2);
  return {
    rot: clamp(i.windTarget, -6.5, 6.5) + (i.hover ? i.pointerX * 1.5 : i.near * 1.6) + scrollLean,
    lift: (i.hover ? TUNING.hoverLift : Math.abs(i.near) * -0.8) + clamp(-i.scrollV * 0.0009, -1.4, 1.4),
    squash: i.pressed ? TUNING.pressSquash : 1,
    hover: i.hover ? 1 : 0,
    tx: i.hover ? i.pointerX : 0,
    ty: i.hover ? i.pointerY : 0,
  };
}

/** Add velocity to springs (deg/s for rot and pom, svg units/s for lift, 1/s for squash). */
export function kick(b: HatBody, k: { rot?: number; pom?: number; lift?: number; squash?: number }) {
  if (k.rot) b.rot.v += k.rot;
  if (k.pom) b.pom.v += k.pom;
  if (k.lift) b.lift.v += k.lift;
  if (k.squash) b.squash.v += k.squash;
}

export function stepHat(b: HatBody, i: HatInput, dt: number): HatPose {
  const t = targets(i);
  const steps = Math.max(1, Math.ceil(dt / 0.008));
  const h = dt / steps;
  for (let n = 0; n < steps; n++) {
    const rotAcc = stepSpring(b.rot, t.rot, h, TUNING.rot.omega, TUNING.rot.zeta);
    stepSpring(b.lift, t.lift, h, TUNING.lift.omega, TUNING.lift.zeta);
    stepSpring(b.squash, t.squash, h, TUNING.squash.omega, TUNING.squash.zeta);
    stepSpring(b.hover, t.hover, h, TUNING.hover.omega, TUNING.hover.zeta);
    stepSpring(b.tx, t.tx, h, TUNING.tilt.omega, TUNING.tilt.zeta);
    stepSpring(b.ty, t.ty, h, TUNING.tilt.omega, TUNING.tilt.zeta);
    stepSpring(b.pom, 0, h, TUNING.pom.omega, TUNING.pom.zeta);
    // The pompom is a pendulum hanging off the cap: when the cap accelerates one way,
    // the pompom lags the other way (follow-through), then swings back on its own spring.
    b.pom.v -= (rotAcc + i.windAcc) * TUNING.pomCoupling * h;
    if (Math.abs(b.pom.x) > TUNING.maxPom) {
      b.pom.x = Math.sign(b.pom.x) * TUNING.maxPom;
      b.pom.v *= -0.35;
    }
  }
  const sq = b.squash.x;
  const sx = 1 + (1 - sq) * 0.22;
  return {
    rot: clamp(b.rot.x + i.windDeg, -TUNING.maxRot, TUNING.maxRot),
    skew: clamp(-b.rot.v * 0.045, -4.5, 4.5),
    lift: b.lift.x,
    sx,
    sy: sq,
    tipX: clamp(-b.pom.x * 0.12, -4, 4),
    tipY: clamp(b.pom.x * 0.5 - b.lift.v * 0.08, -10, 10),
    pom: b.pom.x,
    psx: 1 / sx,
    psy: 1 / sq,
    tx: clamp(b.tx.x, -1.2, 1.2),
    ty: clamp(b.ty.x, -1.2, 1.2),
    brandScale: 1 + TUNING.hoverScale * b.hover.x - (1 - sq) * 0.5,
    flipY: 0,
    flipRot: 0,
  };
}

export const REST_POSE: HatPose = {
  rot: 0, skew: 0, lift: 0, sx: 1, sy: 1, tipX: 0, tipY: 0, pom: 0, psx: 1, psy: 1, tx: 0, ty: 0, brandScale: 1, flipY: 0, flipRot: 0,
};

/** True when every spring sits on its target and has stopped — the render loop can sleep. */
export function isAtRest(b: HatBody, i: HatInput): boolean {
  const t = targets(i);
  const calm = (s: Spring, target: number, eps: number) => Math.abs(s.x - target) < eps && Math.abs(s.v) < eps * 4;
  return (
    calm(b.rot, t.rot, 0.01) && calm(b.lift, t.lift, 0.01) && calm(b.squash, t.squash, 0.0005) &&
    calm(b.hover, t.hover, 0.0005) && calm(b.tx, t.tx, 0.002) && calm(b.ty, t.ty, 0.002) &&
    calm(b.pom, 0, 0.01) && Math.abs(i.windDeg) < 0.02 && Math.abs(i.windAcc) < 1
  );
}

/** Snap a resting body exactly onto its targets so no sub-pixel residue remains. */
export function settle(b: HatBody, i: HatInput) {
  const t = targets(i);
  b.rot = spring(t.rot); b.lift = spring(t.lift); b.squash = spring(t.squash);
  b.hover = spring(t.hover); b.tx = spring(t.tx); b.ty = spring(t.ty); b.pom = spring(0);
}

/** A rare draft of air. Alternates direction and occasionally comes in stronger. */
export function idleDraft(b: HatBody, dir: 1 | -1, strong: boolean) {
  kick(b, { rot: dir * (strong ? 60 : 28), pom: -dir * (strong ? 190 : 85) });
}
