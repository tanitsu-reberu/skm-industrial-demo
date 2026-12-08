export type SnowMotion = {
  x: number; y: number; speed: number; drift: number; sway: number;
  phase: number; rotation: number; spin: number;
};
export type SnowRoof = { left: number; top: number; width: number };
export type Powder = { x: number; y: number; vx: number; vy: number; life: number; duration: number; radius: number };

export function snowDelta(seconds: number) {
  return Number.isFinite(seconds) ? Math.min(0.05, Math.max(0, seconds)) : 0;
}

// Positions are viewport pixels, velocities pixels/second. Scroll is never a
// velocity input: changing browser chrome or scrolling cannot accelerate snow.
export function advanceSnowflake(flake: SnowMotion, seconds: number, now: number) {
  const delta = snowDelta(seconds);
  const previousY = flake.y;
  flake.y += flake.speed * delta;
  flake.x += (flake.drift + Math.sin(now * 0.0007 + flake.phase) * flake.sway) * delta;
  flake.rotation += flake.spin * delta;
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

export function accumulateSnow(fill: number, seconds: number, landed = false) {
  const safe = Math.min(0.72, Math.max(0, Number.isFinite(fill) ? fill : 0));
  return Math.min(0.72, safe + (0.72 - safe) * (snowDelta(seconds) * 0.008 + (landed ? 0.09 : 0)));
}

export function shedSnow(fill: number, pressed: boolean) {
  return Math.max(0.08, Math.min(0.72, fill) * (pressed ? 0.32 : 0.72));
}

export function advancePowder(particle: Powder, seconds: number) {
  const delta = snowDelta(seconds);
  particle.vx *= Math.exp(-1.6 * delta);
  particle.vy += 120 * delta;
  particle.x += particle.vx * delta;
  particle.y += particle.vy * delta;
  particle.life = Math.max(0, particle.life - delta);
}
