export type SnowMotion = {
  x: number; y: number; speed: number; drift: number; sway: number;
  phase: number; rotation: number; spin: number; windX?: number; windY?: number;
};
export type SnowRoof = { left: number; top: number; width: number };
export type Powder = { x: number; y: number; vx: number; vy: number; life: number; duration: number; radius: number };
export type Gust = { x: number; y: number; vx: number; vy: number; radius: number; born: number; duration: number };
export type Wind = { x: number; y: number };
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
    if (index >= 0 && index < bins.length) bins[index] = Math.min(maximum, bins[index] + amount * [0.12, 0.55, 1, 0.55, 0.12][offset + 2]);
  }
}
export function makeGust(from: { x: number; y: number }, to: { x: number; y: number }, elapsedMs: number, now: number): Gust | undefined {
  if (elapsedMs < 8 || elapsedMs > 120 || !Number.isFinite(elapsedMs)) return;
  const dx = to.x - from.x, dy = to.y - from.y, speed = Math.hypot(dx, dy) * 1000 / elapsedMs;
  if (!Number.isFinite(speed) || speed < 260) return;
  const scale = Math.min(850, speed) / Math.max(1, Math.hypot(dx, dy));
  return { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, vx: dx * scale * 0.48, vy: dy * scale * 0.32,
    radius: Math.min(135, 72 + speed * 0.045), born: now, duration: 720 };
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
    count: Math.max(3, Math.round(Math.min(mobile ? 18 : 70, (mobile ? 12 : Math.max(16, area / 34000)) * level / 70))),
    radius: mobile ? [0.45, 1.1] : [0.6, 1.7],
    speed: mobile ? [13, 23] : [18, 30],
    alpha: mobile ? [0.16, 0.32] : [0.25, 0.52],
  };
}
