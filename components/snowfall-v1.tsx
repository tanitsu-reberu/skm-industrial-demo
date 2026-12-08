"use client";

import { useEffect, useRef } from "react";
import { registerSnowScene, unregisterSnowScene, type SceneCommands } from "@/lib/winter-scene-bus";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/components/use-reduced-motion";
import { createSnowSurfacesV1 as createSnowSurfaces } from "@/components/snow-surfaces-v1";
import { advanceSnowflake, snowProfile } from "@/lib/snow-physics";

type Flake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  drift: number;
  sway: number;
  phase: number;
  alpha: number;
  rotation: number;
  spin: number;
  sprite: number;
};

const SPRITE_SIZE = 96;

function random(min: number, max: number) {
  return min + Math.random() * (max - min);
}

/**
 * Pre-rendered crystal: six arms with small branches and a hexagonal core.
 * Sprites keep the per-frame work to one drawImage per flake instead of dozens
 * of path operations, which matters on a long public page.
 */
function makeFlakeSprite(variant: number) {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return canvas;

  if (variant === 2) {
    for (const [radius, alpha] of [[32, 0.08], [21, 0.2], [11, 0.85]]) {
      context.beginPath(); context.arc(48, 48, radius, 0, Math.PI * 2);
      context.fillStyle = `rgba(246,250,255,${alpha})`; context.fill();
    }
    return canvas;
  }
  const center = SPRITE_SIZE / 2;
  const arm = SPRITE_SIZE * 0.36;
  context.translate(center, center);
  context.strokeStyle = "rgba(255,255,255,0.92)";
  context.fillStyle = "rgba(255,255,255,0.92)";
  context.lineWidth = 3.2;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.shadowColor = "rgba(255,255,255,0.55)";
  context.shadowBlur = 1.5;

  const branches = variant === 0 ? [0.44, 0.64, 0.8] : variant === 1 ? [0.52, 0.73] : [0.4, 0.6, 0.79];
  for (let index = 0; index < 6; index += 1) {
    context.save();
    context.rotate(index * (Math.PI / 3));
    context.beginPath();
    context.moveTo(0, 0);
    context.lineTo(0, -arm);
    context.stroke();

    for (const position of branches) {
      const y = -arm * position;
      const length = arm * (1 - position) * (variant === 2 ? 0.42 : 0.56);
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(length * 0.58, y - length * 0.82);
      context.moveTo(0, y);
      context.lineTo(-length * 0.58, y - length * 0.82);
      context.stroke();
    }

    if (variant !== 1) {
      context.beginPath();
      context.arc(0, -arm, 2.6, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  context.beginPath();
  for (let index = 0; index < 6; index += 1) {
    const angle = index * (Math.PI / 3);
    const x = Math.cos(angle) * 5.2;
    const y = Math.sin(angle) * 5.2;
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  }
  context.closePath();
  context.fill();

  return canvas;
}

export function SnowfallV1({ intensity }: { intensity: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const level = Math.max(0, Math.min(100, Math.round(intensity)));
  const hidden = /^\/(?:admin|login|telegram|maintenance|soglasie-administratora)(?:\/|$)/.test(pathname);
  const publicDecor = !/^\/(?:admin|login|telegram|maintenance)(?:\/|$)/.test(pathname);

  useEffect(() => {
    if (hidden || level <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const sprites = [makeFlakeSprite(0), makeFlakeSprite(1), makeFlakeSprite(2)];
    const surfaces = createSnowSurfaces(publicDecor, reducedMotion);
    let width = 0;
    let height = 0;
    let frame = 0;
    let resizeFrame = 0;
    let pixelRatio = 0;
    let previous = 0;
    let nextPaint = 0;
    let flakes: Flake[] = [];
    let profile = snowProfile(1, 1, 1, level, false);
    let scrolledAt = -1000;
    let sceneAge = 0;
    let scrollOpacity = 1;
    let canvasGeometryDirty = true;
    let canvasBox: DOMRect | undefined;
    const onScroll = () => { canvasGeometryDirty = true; scrolledAt = window.performance.now(); };

    const makeFlake = (initial: boolean): Flake => ({
      x: random(0, width),
      y: initial ? random(0, height) : random(-36, -4),
      radius: random(profile.radius[0], profile.radius[1]),
      speed: random(profile.speed[0], profile.speed[1]),
      drift: random(-4, 4),
      sway: random(2, 7),
      phase: random(0, Math.PI * 2),
      alpha: random(profile.alpha[0], profile.alpha[1]),
      rotation: random(0, Math.PI * 2),
      spin: random(-0.36, 0.36),
      sprite: Math.random() < 0.72 ? 2 : Math.floor(random(0, 2)),
    });

    const resize = () => {
      canvasGeometryDirty = true;
      const nextWidth = window.innerWidth;
      // Mobile browser chrome changes innerHeight during a scroll. Keep a
      // screen-sized canvas so those events neither reset flakes nor allocate
      // a new backing store at every step of the address-bar animation.
      const mobile = nextWidth < 768 || window.matchMedia?.("(pointer: coarse)")?.matches === true;
      const nextHeight = mobile ? Math.max(window.innerHeight, window.screen?.height || 0) : window.innerHeight;
      profile = snowProfile(nextWidth, nextHeight, window.devicePixelRatio || 1, level, mobile);
      const dpr = profile.pixelRatio;
      if (nextWidth === width && nextHeight === height && dpr === pixelRatio) return;
      const oldWidth = width;
      const oldHeight = height;
      width = nextWidth;
      height = nextHeight;
      pixelRatio = dpr;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.imageSmoothingEnabled = true;
      const count = profile.count;
      // Preserve trajectories through real resizes/rotation as well.
      for (const flake of flakes) {
        flake.x *= width / Math.max(1, oldWidth);
        flake.y *= height / Math.max(1, oldHeight);
      }
      flakes = flakes.slice(0, count);
      while (flakes.length < count) flakes.push(makeFlake(true));
      draw(window.performance.now(), 0);
    };

    const onResize = () => {
      if (document.hidden || resizeFrame !== 0) return;
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = 0;
        resize();
      });
    };

    const draw = (now: number, delta: number) => {
      context.clearRect(0, 0, width, height);
      surfaces.refresh(now, delta);
      if (surfaces.isPaused()) return;
      sceneAge += delta;
      const scrolling = profile.mobile && now - scrolledAt < 180;
      scrollOpacity += ((scrolling ? 0.8 : 1) - scrollOpacity) * (1 - Math.exp(-8 * delta));
      context.save();
      if (canvasGeometryDirty) { canvasBox = canvas.getBoundingClientRect?.(); canvasGeometryDirty = false; }
      context.translate(-(canvasBox?.left ?? 0), -(canvasBox?.top ?? 0));
      const fieldOpacity = reducedMotion ? 1 : Math.min(1, sceneAge / 1.2) * scrollOpacity;
      for (const flake of flakes) {
        if (delta > 0) {
          const previousY = advanceSnowflake(flake, delta, now, surfaces.wind(flake.x, flake.y, now));
          if (surfaces.land(flake.x, previousY, flake.y, flake.radius, now)) {
            Object.assign(flake, makeFlake(false));
            continue;
          }
          if (flake.y - flake.radius > height) {
            flake.y = random(-36, -4);
            flake.x = random(0, width);
          }
          if (flake.x < -flake.radius) flake.x = width + flake.radius;
          if (flake.x > width + flake.radius) flake.x = -flake.radius;
        }
        const size = flake.radius * (flake.sprite === 2 ? 5 : 6);
        context.save();
        context.translate(flake.x, flake.y);
        context.rotate(flake.rotation);
        context.globalAlpha = flake.alpha * fieldOpacity * Math.min(1, Math.max(0, flake.y / 30), Math.max(0, (height - flake.y) / 45));
        context.drawImage(sprites[flake.sprite], -size / 2, -size / 2, size, size);
        context.restore();
      }
      surfaces.drawPowder(context, delta, now);
      context.restore();
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      // Falling crystals do not need a full high-DPI canvas repaint at the
      // display's 60–144Hz refresh rate. Other UI animations remain independent.
      if (previous !== 0 && now + 0.1 < nextPaint) {
        frame = window.requestAnimationFrame(tick);
        return;
      }
      if (previous === 0) previous = now;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      // Preserve the paint cadence instead of rounding 24fps down to 20 on 60Hz.
      const late = nextPaint > 0 ? Math.max(0, now - nextPaint) % profile.frameInterval : 0;
      nextPaint = now + profile.frameInterval - late;
      draw(now, delta);
      frame = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(frame);
        window.cancelAnimationFrame(resizeFrame);
        frame = 0;
        resizeFrame = 0;
        return;
      }
      resize();
      if (!reducedMotion && frame === 0) {
        previous = 0;
        nextPaint = 0;
        frame = window.requestAnimationFrame(tick);
      }
    };

    const commands: SceneCommands = {
      clearVisible: () => surfaces.clearVisible(),
      setLocalEnabled() { /* Preference subscription in the wrapper owns mounting. */ },
      invalidateGeometry: () => surfaces.invalidateGeometry(),
      getDebugSnapshot: () => null, // v1 has no mass ledger; do not fabricate v2 evidence.
    };
    registerSnowScene(commands);
    resize();
    if (!reducedMotion && !document.hidden) frame = window.requestAnimationFrame(tick);
    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(resizeFrame);
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      unregisterSnowScene(commands);
      surfaces.destroy();
    };
  }, [pathname, hidden, level, reducedMotion, publicDecor]);

  if (hidden || level <= 0) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-snowfall=""
      className="pointer-events-none fixed inset-0 z-[45] h-full w-full [contain:strict]"
    />
  );
}
