// Exact shared wind/spring declarations; no snowfall simulation.
export const MAX_GUSTS = 8;

export type Gust = { x: number; y: number; vx: number; vy: number; radius: number; born: number; duration: number };

export type Wind = { x: number; y: number };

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
