export type SnowMotion = {
  x: number; y: number; speed: number; drift: number; sway: number;
  phase: number; rotation: number; spin: number; windX?: number; windY?: number;
};
export type SnowRoof = { left: number; top: number; width: number };
export type Powder = {
  x: number; y: number; vx: number; vy: number; life: number; duration: number; radius: number;
  mass?: number;
  /** Chunks fragment once into lighter, mass-carrying powder. */
  fragmentAfter?: number;
  sourceKey?: string;
};
export type Gust = { x: number; y: number; vx: number; vy: number; radius: number; born: number; duration: number };
export type Wind = { x: number; y: number };

// ---------- Winter v2 types (API-01, PHY-01..03, MASS-01..02, SNOW-01..02) ----------
export type MassU = number;
export type SurfaceDepth = "blocks" | "controls";
export type SurfacePhase = "unseen" | "revealing" | "eligible" | "frozen" | "budget-frozen" | "clearing";
export type SnowParticleClass = "far" | "mid" | "near";

export type SurfaceState = {
  key: string;
  generation: number;
  depth: SurfaceDepth;
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: number;
  borderRadiusY?: number;
  maxHeight: number;
  massBins: Float32Array;
  pendingEjection: MassU;
  contour: Float32Array;
  seed: number;
  densityFactor: number;   // 1 +- 0.10 from surface seed
  adhesionFactor: number;  // 1 +- 0.15 from surface seed
  phase: SurfacePhase;
  zOrder: number;
};

export type Hit = {
  surfaceKey: string;
  toi: number;
  localU: number;
  contactX: number;
  contactY: number;
};

export type DepositResult = {
  accepted: boolean;
  toBins: MassU;
  toPending: MassU;
  toAirborne: MassU;
  edgeX: number;
  edgeY: number;
  edgeDir: -1 | 1;
};

export type ClearReason = "clear" | "eviction" | "removal" | "route" | "reset";

export type MassLedger = {
  initial: MassU;
  in: MassU;
  stored: MassU;
  pending: MassU;
  airborne: MassU;
  physicalOut: MassU;
  budgetOut: MassU;
  melt: MassU;
  cleared: MassU;
  clearedByReason: Record<ClearReason, MassU>;
};

export type ParticleV2 = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  vTerminal: number;
  drift: number;
  swayAmp: number;
  swayPeriod: number;
  phase: number;
  rotation: number;
  spin: number;
  size: number;
  radius: number;
  alpha: number;
  sprite: number;
  kind: SnowParticleClass;
  foreground: boolean;
  depth: SurfaceDepth;
  mass: MassU;
  excludeKey?: string;
  excludeUntilY?: number;
  isAggregate?: boolean;
  /** Ambient-layer extras (optional, so mass-carrying particles are untouched). */
  tilt?: number;
  tiltSpeed?: number;
  swayAmp2?: number;
  phase2?: number;
  age?: number;
};

export const SIM_DT = 1 / 120;
export const MAX_SUBSTEPS = 6;
export const DRAG_LAMBDA = 3;
export const MAX_PENDING_PER_RECORD = 64;
export const MAX_PENDING_TOTAL = 12_288;
export const MAX_RELEASE_PER_STEP = 12;
export const SLOPE_LIMIT = Math.tan(Math.PI / 6); // tan(30 deg)
export const DEPOSIT_KERNEL = [0.12, 0.55, 1.0, 0.55, 0.12] as const;

// ---------- Deterministic PRNG (Mulberry32) ----------
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ---------- Baseline helpers (preserved for compatibility) ----------
export function snowDelta(seconds: number) {
  return Number.isFinite(seconds) ? Math.min(0.05, Math.max(0, seconds)) : 0;
}

export function advanceSnowflake(flake: SnowMotion, seconds: number, now: number, wind: Wind = { x: 0, y: 0 }) {
  const dt = snowDelta(seconds), previousY = flake.y, blend = 1 - Math.exp(-5 * dt);
  flake.windX = (flake.windX ?? 0) + (wind.x - (flake.windX ?? 0)) * blend;
  flake.windY = (flake.windY ?? 0) + (wind.y - (flake.windY ?? 0)) * blend;
  flake.y += (flake.speed + flake.windY * 0.25) * dt;
  flake.x += (flake.drift + Math.sin(now * 0.00045 + flake.phase) * flake.sway + flake.windX) * dt;
  flake.rotation += (flake.spin + flake.windX * 0.004) * dt;
  return previousY;
}

export function snowLanding<T extends SnowRoof>(x: number, previousY: number, y: number, radius: number, roofs: readonly T[]): T | undefined {
  if (y <= previousY) return;
  let first: T | undefined;
  for (const roof of roofs) {
    if (roof.width <= 0 || x < roof.left + 2 || x > roof.left + roof.width - 2) continue;
    if (previousY + radius <= roof.top && y + radius >= roof.top && (!first || roof.top < first.top)) first = roof;
  }
  return first;
}

/** Local mass only: no initial fill and no accumulation clock. */
export function depositSnow(bins: number[], position: number, amount: number, maximum: number) {
  const center = Math.round(Math.max(0, Math.min(1, position)) * (bins.length - 1));
  for (let offset = -2; offset <= 2; offset++) {
    const index = center + offset;
    if (index >= 0 && index < bins.length) bins[index] = Math.min(maximum, bins[index] + amount * DEPOSIT_KERNEL[offset + 2]);
  }
}

export function makeGust(from: { x: number; y: number }, to: { x: number; y: number }, elapsedMs: number, now: number): Gust | undefined {
  if (elapsedMs < 8 || elapsedMs > 120 || !Number.isFinite(elapsedMs)) return;
  const dx = to.x - from.x, dy = to.y - from.y, speed = Math.hypot(dx, dy) * 1000 / elapsedMs;
  if (!Number.isFinite(speed) || speed < 260) return;
  const scale = Math.min(850, speed) / Math.max(1, Math.hypot(dx, dy));
  return {
    x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, vx: dx * scale * 0.48, vy: dy * scale * 0.32,
    radius: Math.min(135, 72 + speed * 0.045), born: now, duration: 720,
  };
}

export function windAt(x: number, y: number, gusts: readonly Gust[], now: number): Wind {
  let wx = 0, wy = 0;
  for (const gust of gusts) {
    const age = Math.max(0, now - gust.born) / gust.duration;
    if (age >= 1) continue;
    const distance = Math.hypot(x - gust.x, y - gust.y) / gust.radius;
    if (distance >= 1) continue;
    const weight = (1 - distance) ** 2 * (1 - age) ** 2;
    wx += gust.vx * weight; wy += gust.vy * weight;
  }
  return { x: Math.max(-240, Math.min(240, wx)), y: Math.max(-120, Math.min(120, wy)) };
}

export function advancePowder(particle: Powder, seconds: number, wind: Wind = { x: 0, y: 0 }) {
  const dt = snowDelta(seconds);
  particle.vx += (wind.x - particle.vx) * (1 - Math.exp(-1.5 * dt));
  particle.vy += (110 + wind.y * 1.2) * dt;
  particle.x += particle.vx * dt; particle.y += particle.vy * dt;
  particle.life = Math.max(0, particle.life - dt);
}

/** A shared visual/raster budget, including narrow windows without touch. */
export function snowProfile(width: number, height: number, dpr: number, intensity: number, coarse: boolean) {
  const mobile = coarse || width < 768;
  const level = Math.max(0, Math.min(100, intensity));
  const area = Math.max(1, width * height);
  return {
    mobile,
    pixelRatio: Math.min(Math.max(1, dpr), mobile ? 1.25 : 1.75, Math.sqrt((mobile ? 900_000 : 2_500_000) / area)),
    frameInterval: 1000 / (mobile ? 24 : 30),
    count: Math.max(3, Math.round(Math.min(mobile ? 40 : 100, Math.max(mobile ? 20 : 28, area / 26000) * level / 50))),
    radius: mobile ? [0.9, 1.8] : [0.8, 2.5],
    speed: mobile ? [18, 28] : [18, 33],
    alpha: mobile ? [0.48, 0.78] : [0.3, 0.7],
  };
}

// ---------- Winter v2 simulation, contour, swept collision, mass conservation ----------

/** Fixed-timestep accumulator (PHY-03): 1/120 s step, max 6 substeps, wall delta <= 0.05 s. */
export function stepSimulationClock(
  accumulator: number,
  wallDeltaSeconds: number,
  onStep: (dt: number) => void,
): { accumulator: number; steps: number; simDelta: number; discardedTime: number } {
  const raw = Number.isFinite(wallDeltaSeconds) ? Math.max(0, wallDeltaSeconds) : 0;
  const clamped = Math.min(0.05, raw);
  let discardedTime = Math.max(0, raw - clamped);
  let acc = accumulator + clamped;
  let steps = 0;
  while (acc >= SIM_DT - 1e-9 && steps < MAX_SUBSTEPS) {
    onStep(SIM_DT);
    acc = Math.max(0, acc - SIM_DT);
    steps += 1;
  }
  if (acc > SIM_DT * MAX_SUBSTEPS) {
    discardedTime += acc - SIM_DT;
    acc = SIM_DT;
  }
  return { accumulator: acc, steps, simDelta: steps * SIM_DT, discardedTime };
}

/** Damped harmonic spring (MOT-01): omega = 10 s^-1, zeta = 0.8 for hat wind response. */
export function springStep(
  pos: number,
  vel: number,
  target: number,
  dt: number,
  omega = 10,
  zeta = 0.8,
): { pos: number; vel: number } {
  const safeDt = Math.min(0.05, Math.max(0, dt));
  const accel = omega * omega * (target - pos) - 2 * zeta * omega * vel;
  const nextVel = vel + accel * safeDt;
  const nextPos = pos + nextVel * safeDt;
  return { pos: nextPos, vel: nextVel };
}

/** PHY-03 kinematic step: dvy/dt = g - lambda*vy, horizontal relaxation to drift + sway + wind. */
export function advanceParticleV2(
  p: ParticleV2,
  dt: number,
  simTime: number,
  wind: Wind = { x: 0, y: 0 },
): { x0: number; y0: number } {
  const x0 = p.x;
  const y0 = p.y;
  const g = DRAG_LAMBDA * p.vTerminal;
  const targetVy = p.vTerminal + wind.y * 0.25;
  p.vy += (g - DRAG_LAMBDA * p.vy + (targetVy - p.vTerminal) * DRAG_LAMBDA) * dt;
  const swayVel = (2 * Math.PI / p.swayPeriod) * p.swayAmp * Math.cos((2 * Math.PI * simTime) / p.swayPeriod + p.phase);
  const targetVx = p.drift + swayVel + wind.x;
  p.vx += (targetVx - p.vx) * (1 - Math.exp(-4.5 * dt));
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.rotation += (p.spin + p.vx * 0.003) * dt;
  return { x0, y0 };
}

/** GEO-01 rounded top contour: local vertical offset dy(u) >= 0 so snow never floats over rounded corners. */
/** Analytical CSS top edge, including elliptical corners after axis scaling. */
export function roundedRoofOffset(width: number, radiusX: number, radiusY: number, localU: number): number {
  const rx = Math.max(0, Math.min(radiusX, width / 2));
  const ry = Math.max(0, radiusY);
  if (!rx || !ry) return 0;
  const x = Math.max(0, Math.min(1, localU)) * width;
  const distance = x < rx ? rx - x : x > width - rx ? x - (width - rx) : 0;
  return ry * (1 - Math.sqrt(Math.max(0, 1 - (distance / rx) ** 2)));
}

export function buildRoundedContour(width: number, borderRadius: number, binCount: number, radiusY = borderRadius): Float32Array {
  const count = Math.max(2, binCount);
  return Float32Array.from({ length: count }, (_, i) => roundedRoofOffset(width, borderRadius, radiusY, i / (count - 1)));
}

/** Canvas roofs can follow positive axis-aligned CSS transforms exactly.
 * Reject rotation, skew, reflection and perspective, including transformed ancestors. */
export function isAxisAlignedSnowTransform(transform?: string): boolean {
  if (!transform || transform === "none") return true;
  const match = transform.match(/^(matrix|matrix3d)\(([^)]+)\)$/);
  if (!match) return false;
  const m = match[2].split(",").map(Number);
  if (m.some(value => !Number.isFinite(value))) return false;
  if (match[1] === "matrix") return m.length === 6 && m[0] > 0 && m[3] > 0 && Math.abs(m[1]) < 0.0001 && Math.abs(m[2]) < 0.0001;
  return m.length === 16 && m[0] > 0 && m[5] > 0 && m[10] > 0 && Math.abs(m[15] - 1) < 0.0001 &&
    [1, 2, 3, 4, 6, 7, 8, 9, 11].every(index => Math.abs(m[index]) < 0.0001);
}

export function createSurfaceState(params: {
  key: string;
  generation: number;
  depth: SurfaceDepth;
  left: number;
  top: number;
  width: number;
  height: number;
  borderRadius: number;
  maxHeight: number;
  zOrder?: number;
  phase?: SurfacePhase;
}): SurfaceState {
  const binCount = Math.max(8, Math.min(64, Math.ceil(Math.max(1, params.width) / 8)));
  const seed = hashString(`${params.key}#${params.generation}`);
  const rng = createRng(seed);
  return {
    key: params.key,
    generation: params.generation,
    depth: params.depth,
    left: params.left,
    top: params.top,
    width: params.width,
    height: params.height,
    borderRadius: params.borderRadius,
    maxHeight: Math.max(0, params.maxHeight),
    massBins: new Float32Array(binCount),
    pendingEjection: 0,
    contour: buildRoundedContour(params.width, params.borderRadius, binCount),
    seed,
    densityFactor: 0.9 + rng() * 0.2,    // 1 +- 10%
    adhesionFactor: 0.85 + rng() * 0.3,  // 1 +- 15%
    phase: params.phase ?? "unseen",
    zOrder: params.zOrder ?? 0,
  };
}

export function surfaceBinWidth(surface: Pick<SurfaceState, "width" | "massBins">): number {
  return Math.max(1, surface.width) / Math.max(1, surface.massBins.length);
}

export function binHeight(surface: Pick<SurfaceState, "width" | "massBins" | "densityFactor">, index: number): number {
  const dx = surfaceBinWidth(surface);
  return surface.massBins[index] / (surface.densityFactor * dx);
}

export function surfaceHeightAt(surface: SurfaceState, localU: number): number {
  const n = surface.massBins.length;
  if (n === 0) return 0;
  const f = Math.max(0, Math.min(1, localU)) * (n - 1);
  const i0 = Math.floor(f);
  const i1 = Math.min(n - 1, i0 + 1);
  const t = f - i0;
  return binHeight(surface, i0) * (1 - t) + binHeight(surface, i1) * t;
}

export function surfaceContourOffsetAt(surface: SurfaceState, localU: number): number {
  return roundedRoofOffset(surface.width, surface.borderRadius, surface.borderRadiusY ?? surface.borderRadius, localU);
}

/**
 * PHY-03 swept first-hit collision against baseContour(u) - pileHeight(u).
 * Computes exact contact X and localU at minimum TOI; ties broken by zOrder.
 */
export function sweptLanding(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  depth: SurfaceDepth,
  surfaces: readonly SurfaceState[],
  excludeKey?: string,
): Hit | undefined {
  const dy = y1 - y0;
  if (dy <= 0) return undefined;
  const dx = x1 - x0;
  let best: Hit | undefined;
  let bestZ = -Infinity;

  for (const s of surfaces) {
    if (s.phase !== "eligible" || s.depth !== depth || s.width <= 4 || s.maxHeight <= 0) continue;
    if (excludeKey && s.key === excludeKey) continue;

    // Quick AABB vertical and horizontal reject
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const inset = Math.min(s.width * 0.2, Math.max(1, s.borderRadius * 0.25));
    const leftEdge = s.left + inset;
    const rightEdge = s.left + s.width - inset;
    if (maxX < leftEdge || minX > rightEdge) continue;

    const minSurfaceY = s.top - s.maxHeight;
    const maxSurfaceY = s.top + (s.borderRadiusY ?? s.borderRadius);
    if (y1 + radius < minSurfaceY || y0 + radius > maxSurfaceY + 2) continue;

    let enter = 0, exit = 1;
    if (dx === 0) {
      if (x0 < leftEdge || x0 > rightEdge) continue;
    } else {
      const a = (leftEdge - x0) / dx, b = (rightEdge - x0) / dx;
      enter = Math.max(0, Math.min(a, b));
      exit = Math.min(1, Math.max(a, b));
      if (enter > exit) continue;
    }
    const cuts = [enter, exit];
    if (dx !== 0) {
      for (const x of [s.borderRadius, s.width - s.borderRadius]) {
        const t = (s.left + x - x0) / dx;
        if (t > enter && t < exit) cuts.push(t);
      }
      for (const n of [s.massBins.length, s.contour.length]) {
        for (let i = 1; i < n - 1; i++) {
          const t = (s.left + s.width * i / (n - 1) - x0) / dx;
          if (t > enter && t < exit) cuts.push(t);
        }
      }
    }
    cuts.sort((a, b) => a - b);
    const gap = (t: number) => {
      const u = (x0 + dx * t - s.left) / s.width;
      return y0 + dy * t + radius - s.top - surfaceContourOffsetAt(s, u) + surfaceHeightAt(s, u);
    };
    let toi = -1;
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], ga = gap(a);
      if (b <= a || ga > 0) continue;
      let upper = b, upperGap = gap(b);
      const rx = s.borderRadius, ry = s.borderRadiusY ?? rx;
      const midX = x0 + dx * ((a + b) / 2) - s.left;
      // On a corner, gap is concave. Include its analytical maximum so a
      // diagonal trajectory crossing a corner twice cannot skip the first hit.
      if (upperGap < 0 && dx !== 0 && rx > 0 && ry > 0 && (midX < rx || midX > s.width - rx)) {
        const heightSlope = (surfaceHeightAt(s, (x0 + dx * b - s.left) / s.width) -
          surfaceHeightAt(s, (x0 + dx * a - s.left) / s.width)) / (b - a);
        const k = (dy + heightSlope) * rx / (ry * dx);
        const center = s.left + (midX < rx ? rx : s.width - rx);
        const peak = (center + rx * k / Math.sqrt(1 + k * k) - x0) / dx;
        if (peak > a && peak < b) { upper = peak; upperGap = gap(peak); }
      }
      if (upperGap >= 0 && upperGap > ga) {
        let lower = a;
        for (let iteration = 0; iteration < 32; iteration++) {
          const middle = (lower + upper) / 2;
          if (gap(middle) >= 0) upper = middle;
          else lower = middle;
        }
        toi = (lower + upper) / 2;
        break;
      }
    }
    if (toi < 0) continue;
    const contactX = x0 + dx * toi;
    const localU = (contactX - s.left) / s.width;
    const targetY = s.top + surfaceContourOffsetAt(s, localU) - surfaceHeightAt(s, localU);
    if (!best || toi < best.toi - 1e-6 || (Math.abs(toi - best.toi) <= 1e-6 && s.zOrder > bestZ)) {
      best = { surfaceKey: s.key, toi, localU, contactX, contactY: targetY };
      bestZ = s.zOrder;
    }
  }

  return best;
}

/**
 * MASS-01 / MASS-02: plan-then-commit mass deposition with normalized kernel,
 * angle-of-repose settling (<= 30 deg, up to 4 passes), overflow routing to airborne/pending,
 * and strict rejection if any mass cannot be placed.
 */
export function planAndDeposit(
  surface: SurfaceState,
  localU: number,
  mass: MassU,
  freeAirborneSlots: number,
  totalPending: MassU,
): DepositResult {
  const reject: DepositResult = {
    accepted: false, toBins: 0, toPending: 0, toAirborne: 0, edgeX: surface.left, edgeY: surface.top, edgeDir: 1,
  };
  if (mass <= 0 || surface.phase !== "eligible" || surface.massBins.length === 0 || surface.maxHeight <= 0) {
    return reject;
  }

  const n = surface.massBins.length;
  const dx = surfaceBinWidth(surface);
  const maxBinMass = surface.maxHeight * surface.densityFactor * dx;
  const temp = new Float32Array(surface.massBins);

  // 1. Normalized kernel deposit: sum(delta) === mass
  const center = Math.round(Math.max(0, Math.min(1, localU)) * (n - 1));
  let kSum = 0;
  for (let offset = -2; offset <= 2; offset++) {
    const idx = center + offset;
    if (idx >= 0 && idx < n) kSum += DEPOSIT_KERNEL[offset + 2];
  }
  if (kSum <= 0) return reject;
  for (let offset = -2; offset <= 2; offset++) {
    const idx = center + offset;
    if (idx >= 0 && idx < n) {
      temp[idx] += (mass * DEPOSIT_KERNEL[offset + 2]) / kSum;
    }
  }

  // 2. Settling (up to 4 local passes, slope <= tan(30 deg), strictly conservative)
  const maxMassDiff = SLOPE_LIMIT * dx * dx * surface.densityFactor;
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (let i = 0; i < n - 1; i++) {
      const diff = temp[i] - temp[i + 1];
      if (Math.abs(diff) > maxMassDiff) {
        const transfer = (Math.abs(diff) - maxMassDiff) * 0.5;
        if (diff > 0) {
          temp[i] -= transfer;
          temp[i + 1] += transfer;
        } else {
          temp[i] += transfer;
          temp[i + 1] -= transfer;
        }
        moved = true;
      }
    }
    if (!moved) break;
  }

  // 3. Collect overflow above maxBinMass (pushes toward nearest edge)
  let overflow = 0;
  let leftOverflowWeight = 0;
  let rightOverflowWeight = 0;
  for (let i = 0; i < n; i++) {
    if (temp[i] > maxBinMass) {
      const excess = temp[i] - maxBinMass;
      temp[i] = maxBinMass;
      overflow += excess;
      if (i < n / 2) leftOverflowWeight += excess;
      else rightOverflowWeight += excess;
    }
  }

  // 4. Plan overflow placement into free airborne slot + bounded pendingEjection
  let toAirborne = 0;
  let toPending = 0;
  if (overflow > 1e-12) {
    let rem = overflow;
    if (freeAirborneSlots > 0) {
      toAirborne = Math.min(rem, MAX_RELEASE_PER_STEP);
      rem -= toAirborne;
    }
    if (rem > 1e-12) {
      const roomRecord = Math.max(0, MAX_PENDING_PER_RECORD - surface.pendingEjection);
      const roomGlobal = Math.max(0, MAX_PENDING_TOTAL - totalPending);
      const room = Math.min(roomRecord, roomGlobal);
      if (rem > room + 1e-9) {
        // Saturation: reject entire deposit without mutating surface bins
        return reject;
      }
      toPending = Math.min(rem, room);
      rem -= toPending;
    }
    if (rem > 1e-9) return reject;
  }

  // 5. Commit atomically
  let beforeSum = 0;
  for (let i = 0; i < n; i++) beforeSum += surface.massBins[i];
  surface.massBins.set(temp);
  let afterSum = 0;
  for (let i = 0; i < n; i++) afterSum += surface.massBins[i];
  const toBins = afterSum - beforeSum;
  surface.pendingEjection += toPending;

  const edgeDir: -1 | 1 = leftOverflowWeight > rightOverflowWeight ? -1 : 1;
  const edgeX = edgeDir < 0 ? surface.left + 2 : surface.left + surface.width - 2;
  const edgeY = surface.top + surface.contour[edgeDir < 0 ? 0 : n - 1];
  return { accepted: true, toBins, toPending, toAirborne, edgeX, edgeY, edgeDir };
}

/** Round-robin release from pendingEjection up to MAX_RELEASE_PER_STEP per step (MASS-02). */
export function releasePendingRoundRobin(
  surfaces: readonly SurfaceState[],
  cursor: number,
  freeAirborneSlots: number,
): { released: Array<{ surfaceKey: string; mass: MassU; x: number; y: number; dir: -1 | 1 }>; nextCursor: number } {
  const released: Array<{ surfaceKey: string; mass: MassU; x: number; y: number; dir: -1 | 1 }> = [];
  const count = surfaces.length;
  if (count === 0 || freeAirborneSlots <= 0) return { released, nextCursor: cursor };

  let slots = freeAirborneSlots;
  let budget = MAX_RELEASE_PER_STEP;
  let nextCursor = cursor % count;

  for (let i = 0; i < count && slots > 0 && budget > 1e-9; i++) {
    const idx = (cursor + i) % count;
    const s = surfaces[idx];
    nextCursor = (idx + 1) % count;
    if (s.phase !== "eligible" || s.pendingEjection <= 1e-9) continue;
    const amount = Math.min(s.pendingEjection, budget);
    s.pendingEjection = Math.max(0, s.pendingEjection - amount);
    budget -= amount;
    slots -= 1;
    const dir: -1 | 1 = (s.seed & 1) === 0 ? 1 : -1;
    const x = dir < 0 ? s.left + 2 : s.left + s.width - 2;
    const y = s.top + s.contour[dir < 0 ? 0 : s.contour.length - 1];
    released.push({ surfaceKey: s.key, mass: amount, x, y, dir });
  }
  return { released, nextCursor };
}

/**
 * GEO-01 / MASS-02 conservative resize rebinning.
 * Excess goes to airborne -> pending -> explicit budgetOut (reason = 'resize-capacity').
 */
export function rebinSurfaceConservative(
  surface: SurfaceState,
  newWidth: number,
  newBinCount: number,
  newBorderRadius: number,
  newMaxHeight: number,
  freeAirborneSlots: number,
  totalPending: MassU,
): { toAirborne: MassU; toPending: MassU; budgetOut: MassU; deltaBins: MassU } {
  const nOld = surface.massBins.length;
  const nNew = Math.max(8, Math.min(64, Math.round(newBinCount)));
  let totalOld = 0;
  for (let i = 0; i < nOld; i++) totalOld += surface.massBins[i];

  const nextBins = new Float32Array(nNew);
  if (nOld > 0 && totalOld > 0) {
    // Exact interval overlap redistribution: sum(nextBins) === totalOld
    for (let i = 0; i < nOld; i++) {
      const m = surface.massBins[i];
      if (m <= 0) continue;
      const a0 = i / nOld;
      const a1 = (i + 1) / nOld;
      const jStart = Math.floor(a0 * nNew);
      const jEnd = Math.min(nNew - 1, Math.ceil(a1 * nNew) - 1);
      for (let j = jStart; j <= jEnd; j++) {
        const b0 = j / nNew;
        const b1 = (j + 1) / nNew;
        const overlap = Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
        if (overlap > 0) nextBins[j] += m * (overlap / (a1 - a0));
      }
    }
  }

  surface.width = newWidth;
  surface.borderRadius = newBorderRadius;
  surface.maxHeight = Math.max(0, newMaxHeight);
  surface.contour = buildRoundedContour(newWidth, newBorderRadius, nNew, surface.borderRadiusY ?? newBorderRadius);

  const dx = Math.max(1, newWidth) / nNew;
  const maxBinMass = surface.maxHeight * surface.densityFactor * dx;
  let overflow = 0;
  for (let j = 0; j < nNew; j++) {
    if (nextBins[j] > maxBinMass) {
      overflow += nextBins[j] - maxBinMass;
      nextBins[j] = maxBinMass;
    }
  }
  surface.massBins = nextBins;

  let toAirborne = 0;
  let toPending = 0;
  let budgetOut = 0;
  if (overflow > 1e-12) {
    let rem = overflow;
    if (freeAirborneSlots > 0) {
      toAirborne = Math.min(rem, MAX_RELEASE_PER_STEP);
      rem -= toAirborne;
    }
    if (rem > 1e-12) {
      const room = Math.min(
        Math.max(0, MAX_PENDING_PER_RECORD - surface.pendingEjection),
        Math.max(0, MAX_PENDING_TOTAL - totalPending),
      );
      toPending = Math.min(rem, room);
      surface.pendingEjection += toPending;
      rem -= toPending;
    }
    if (rem > 1e-12) {
      budgetOut = rem;
    }
  }

  let totalNew = 0;
  for (let j = 0; j < nNew; j++) totalNew += nextBins[j];
  return { toAirborne, toPending, budgetOut, deltaBins: totalNew - totalOld };
}

/**
 * Voluntary shedding (local wind / tap / keyboard) per MASS-02 & INT-01..02:
 * under saturation, unplaceable mass stays in bins instead of being silently dropped.
 */
export function shedSurfaceLocal(
  surface: SurfaceState,
  centerX: number,
  radius: number,
  maxFraction: number,
  maxRemovableMass: MassU,
): { removed: MassU; weightedX: number } {
  if (surface.phase !== "eligible" || maxRemovableMass <= 1e-9 || surface.massBins.length === 0) {
    return { removed: 0, weightedX: centerX };
  }
  const n = surface.massBins.length;
  const desired = new Float32Array(n);
  let totalDesired = 0;
  for (let i = 0; i < n; i++) {
    const m = surface.massBins[i];
    if (m <= 1e-9) continue;
    const x = surface.left + (i + 0.5) * (surface.width / n);
    const dist = Math.abs(x - centerX);
    if (dist >= radius) continue;
    const w = 1 - dist / radius;
    const frac = Math.min(maxFraction, (w * maxFraction) / surface.adhesionFactor);
    const take = m * frac;
    desired[i] = take;
    totalDesired += take;
  }
  if (totalDesired <= 1e-9) return { removed: 0, weightedX: centerX };

  const scale = Math.min(1, maxRemovableMass / totalDesired);
  let removed = 0;
  let xSum = 0;
  for (let i = 0; i < n; i++) {
    if (desired[i] <= 0) continue;
    const actual = desired[i] * scale;
    surface.massBins[i] = Math.max(0, surface.massBins[i] - actual);
    removed += actual;
    xSum += actual * (surface.left + (i + 0.5) * (surface.width / n));
  }
  return { removed, weightedX: removed > 0 ? xSum / removed : centerX };
}

// ---------- Mass Ledger (MASS-02) ----------
export function createMassLedger(initial: MassU = 0): MassLedger {
  return {
    initial,
    in: 0,
    stored: initial,
    pending: 0,
    airborne: 0,
    physicalOut: 0,
    budgetOut: 0,
    melt: 0,
    cleared: 0,
    clearedByReason: { clear: 0, eviction: 0, removal: 0, route: 0, reset: 0 },
  };
}

export function ledgerRecordCleared(ledger: MassLedger, amount: MassU, reason: ClearReason): void {
  if (amount <= 0) return;
  ledger.cleared += amount;
  ledger.clearedByReason[reason] += amount;
}

export function ledgerDiscrepancy(ledger: MassLedger): number {
  const lhs = ledger.initial + ledger.in;
  const rhs = ledger.stored + ledger.pending + ledger.airborne + ledger.physicalOut + ledger.budgetOut + ledger.melt + ledger.cleared;
  return Math.abs(lhs - rhs);
}

export function totalSurfaceMass(surface: Pick<SurfaceState, "massBins">): MassU {
  let sum = 0;
  for (let i = 0; i < surface.massBins.length; i++) sum += surface.massBins[i];
  return sum;
}

// ---------- SNOW-01 / SNOW-02 / PERF-02 profile & class sampling ----------
export function snowProfileV2(
  width: number,
  height: number,
  dpr: number,
  intensity: number,
  coarse: boolean,
  degradeTier = 0,
) {
  const mobile = coarse || width < 768;
  const level = Math.max(0, Math.min(100, intensity));
  const area = Math.max(1, width * height);
  const cap = mobile ? 40 : 100;
  const refArea = mobile ? 390 * 844 : 1440 * 900;
  // Exact targets at reference viewports:
  // mobile 390x844: 16 at 40, 30 at 95; desktop 1440x900: 40 at 40, 95 at 95
  const refTarget = mobile
    ? 16 + ((level - 40) / 55) * 14
    : 40 + ((level - 40) / 55) * 55;
  const scaled = Math.max(mobile ? 10 : 24, Math.round(Math.min(cap, Math.max(3, refTarget * (area / refArea)))));
  const tierFactor = degradeTier >= 1 ? 0.8 : 1;
  const minFloor = mobile ? 10 : 24;
  const targetCount = level <= 0 ? 0 : Math.min(cap, Math.max(minFloor, Math.round(scaled * tierFactor)));
  // Count retains the decorative density target; capacity allows a steady
  // landing stream to coexist with slow flights without starving at level 40.
  // Below 40, scale available flight slots with flux too: a large fixed floor
  // otherwise makes low and default converge once both pools have filled.
  const capacity = level <= 0 ? 0 : Math.round(cap * Math.min(0.45 + 0.55 * level / 100, 0.67 * level / 40) * tierFactor);
  const bgCount = Math.min(mobile ? 4 : 8, Math.round(targetCount * 0.35), Math.floor(capacity * 0.25));
  const fgCount = Math.max(0, capacity - bgCount);

  // Intensity changes incoming flux only. Terminal speeds and gravity are
  // independent of it; these bounded pools naturally throttle crowded scenes.
  const baseRate = (mobile ? 8 : 20) * (level / 40);
  const entryRate = level <= 0 ? 0 : Math.max(0.1, baseRate * Math.min(1.5, area / refArea) * tierFactor);

  const fps = degradeTier >= 3 ? (mobile ? 18 : 24) : (mobile ? 24 : 30);
  // Ambient layer: purely decorative flakes with no mass and no collision, so
  // visual density no longer depends on the small mass-carrying stream pool.
  const ambientCap = mobile ? 64 : 200;
  const ambientTier = [1, 0.75, 0.5, 0.35][Math.min(3, Math.max(0, degradeTier))];
  const ambientCount = level <= 0 ? 0 : Math.min(ambientCap, Math.max(mobile ? 14 : 30,
    Math.round((mobile ? 110 : 85) * (area / 1e6) * (0.3 + 0.7 * level / 40) * ambientTier)));
  return {
    mobile,
    ambientCount,
    degradeTier,
    pixelRatio: Math.min(Math.max(1, dpr), mobile ? 1.25 : 1.75, Math.sqrt((mobile ? 900_000 : 2_500_000) / area)),
    frameInterval: 1000 / fps,
    fps,
    count: targetCount,
    bgCount,
    fgCount,
    cap,
    capacity,
    entryRate,
    simpleSprites: degradeTier >= 2,
    dustCap: degradeTier >= 2 ? Math.round((mobile ? 24 : 64) * 0.5) : (mobile ? 24 : 64),
  };
}

export function sampleParticleSpec(rng: () => number, mobile: boolean): {
  kind: SnowParticleClass;
  size: number;
  alpha: number;
  vTerminal: number;
  mass: MassU;
  sprite: number;
} {
  const r = rng();
  const lerp = (a: number, b: number) => a + rng() * (b - a);
  if (r < 0.35) {
    return {
      kind: "far",
      size: mobile ? lerp(3, 4) : lerp(3, 5),
      alpha: lerp(0.45, 0.58),
      vTerminal: lerp(14, 21),
      mass: lerp(4, 6),
      sprite: Math.floor(rng() * 5),
    };
  }
  if (r < 0.8) {
    return {
      kind: "mid",
      size: mobile ? lerp(4, 6) : lerp(5, 8),
      alpha: lerp(0.58, 0.74),
      vTerminal: lerp(20, 29),
      mass: lerp(6, 9),
      sprite: Math.floor(rng() * 5),
    };
  }
  return {
    kind: "near",
    size: mobile ? lerp(6, 9) : lerp(8, 12),
    alpha: lerp(0.68, 0.82),
    vTerminal: lerp(26, 38),
    mass: lerp(9, 12),
    sprite: Math.floor(rng() * 5),
  };
}

/** Normalized L1 profile difference between two non-empty heightfields (for §13.2 diversity check). */
export function normalizedProfileL1(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let sa = 0, sb = 0;
  for (let i = 0; i < n; i++) { sa += a[i]; sb += b[i]; }
  if (sa <= 1e-9 || sb <= 1e-9) return 0;
  let diff = 0;
  for (let i = 0; i < n; i++) diff += Math.abs(a[i] / sa - b[i] / sb);
  return diff * 0.5;
}


// ---------- Pointer speed: smoothed, but never stale ----------
export const POINTER_SPEED_TTL_MS = 150;

/** Folds a new sample into the smoothed speed. A stale or missing previous value is discarded, not blended. */
export function smoothPointerSpeed(prev: number, prevAt: number, sample: number, now: number): number {
  if (!Number.isFinite(sample) || sample < 0) return 0;
  if (!Number.isFinite(prev) || now - prevAt > POINTER_SPEED_TTL_MS || now < prevAt) return sample;
  return prev + (sample - prev) * 0.35;
}

/** Hover-entry strength multiplier, 0.88 (calm or unknown) .. 1.15 (quick). Old speed counts as calm. */
export function arrivalScale(speed: number, speedAt: number, now: number): number {
  const fresh = Number.isFinite(speed) && now >= speedAt && now - speedAt <= POINTER_SPEED_TTL_MS;
  return Math.min(1.15, 0.88 + (fresh ? Math.max(0, speed) : 0) / 3500);
}

// ---------- Ambient layer: coherent breeze, flutter and 3D tumble ----------
const TAU = Math.PI * 2;

/** Slow coherent breeze (px/s). Bounded: |x| <= 12, |y| <= 1.6. Neighbouring flakes share it. */
export function breezeAt(x: number, y: number, t: number): Wind {
  const envelope = 0.65 + 0.35 * Math.sin(t * 0.05 + 0.8);
  const bx = 6 * Math.sin(t * 0.23 + y * 0.0045) + 3.5 * Math.sin(t * 0.61 - y * 0.0095 + 1.7) +
    2.2 * Math.sin(t * 0.11 + x * 0.002 + 0.4);
  return { x: bx * envelope, y: 1.6 * Math.sin(t * 0.37 + x * 0.003 + y * 0.002) };
}

/** Apparent width of a flat crystal tumbling about an in-plane axis; never fully edge-on. */
export function tumbleScale(tilt: number): number {
  return 0.3 + 0.7 * Math.abs(Math.cos(tilt));
}

export function sampleAmbientSpec(rng: () => number, mobile: boolean): {
  kind: SnowParticleClass; size: number; alpha: number; vTerminal: number; sprite: number;
} {
  const r = rng();
  const lerp = (a: number, b: number) => a + rng() * (b - a);
  const sprite = Math.floor(rng() * 5);
  if (r < 0.5) return { kind: "far", size: mobile ? lerp(2.4, 3.6) : lerp(2.6, 4.4), alpha: lerp(0.32, 0.52), vTerminal: lerp(11, 18), sprite };
  if (r < 0.88) return { kind: "mid", size: mobile ? lerp(3.6, 5.4) : lerp(4.4, 7), alpha: lerp(0.48, 0.68), vTerminal: lerp(18, 27), sprite };
  return { kind: "near", size: mobile ? lerp(5.4, 8) : lerp(7, 11), alpha: lerp(0.6, 0.8), vTerminal: lerp(25, 35), sprite };
}

/**
 * Decorative flake step: two-harmonic sway, light flakes follow the air more,
 * slight vertical bobbing, and an in-flight tumble. No collisions, no mass.
 * Stable for any dt <= 0.05 (exponential relaxation, not raw Euler).
 */
export function advanceAmbient(p: ParticleV2, dt: number, simTime: number, wind: Wind = { x: 0, y: 0 }): void {
  const step = Math.min(0.05, Math.max(0, dt));
  if (step === 0) return;
  const light = 1 / (1 + p.size * 0.12);
  const w1 = TAU / p.swayPeriod, period2 = p.swayPeriod * 0.41;
  const sway1 = w1 * p.swayAmp * Math.cos(w1 * simTime + p.phase);
  const sway2 = (TAU / period2) * (p.swayAmp2 ?? p.swayAmp * 0.35) * Math.cos((TAU / period2) * simTime + (p.phase2 ?? 0));
  const bob = 1 + 0.09 * Math.sin((TAU / (p.swayPeriod * 0.37)) * simTime + (p.phase2 ?? 0));
  const targetVy = p.vTerminal * bob + wind.y * light;
  p.vy += (targetVy - p.vy) * (1 - Math.exp(-DRAG_LAMBDA * step));
  const targetVx = p.drift + sway1 + sway2 + wind.x * (0.55 + 0.9 * light);
  p.vx += (targetVx - p.vx) * (1 - Math.exp(-3.2 * step));
  p.x += p.vx * step;
  p.y += p.vy * step;
  p.rotation += (p.spin + p.vx * 0.003) * step;
  p.tilt = (p.tilt ?? 0) + (p.tiltSpeed ?? 0) * step;
  p.age = (p.age ?? 0) + step;
}
