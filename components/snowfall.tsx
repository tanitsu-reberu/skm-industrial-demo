"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/components/use-reduced-motion";
import { createSnowSurfaces } from "@/components/snow-surfaces";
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

/** One cached soft sprite: no hard rings or flashing crystal arms on phones. */
function makeFlakeSprite() {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_SIZE; canvas.height = SPRITE_SIZE;
  const context = canvas.getContext("2d");
  if (!context) return canvas;
  const light = context.createRadialGradient(48, 48, 0, 48, 48, 34);
  light.addColorStop(0, "rgba(246,250,255,.95)");
  light.addColorStop(.28, "rgba(246,250,255,.8)");
  light.addColorStop(.6, "rgba(246,250,255,.25)");
  light.addColorStop(1, "rgba(246,250,255,0)");
  context.fillStyle = light; context.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
  return canvas;
}

export function Snowfall({ intensity }: { intensity: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const level = Math.max(0, Math.min(100, Math.round(intensity)));
  const hidden = /^\/(?:telegram|maintenance)(?:\/|$)/.test(pathname);
  const publicDecor = !/^\/(?:admin|login|telegram|maintenance)(?:\/|$)/.test(pathname);

  useEffect(() => {
    if (hidden || level <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const sprite = makeFlakeSprite();
    const surfaces = createSnowSurfaces(publicDecor, reducedMotion);
    let width = 0;
    let height = 0;
    let frame = 0;
    let resizeFrame = 0;
    let pixelRatio = 0;
    let previous = 0;
    let flakes: Flake[] = [];
    let profile = snowProfile(1, 1, 1, level, false);
    let scrolledAt = -1000;
    let sceneAge = 0;
    let scrollOpacity = 1;
    const onScroll = () => { scrolledAt = window.performance.now(); };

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
      sprite: 0,
    });

    const resize = () => {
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
      draw(0, 0);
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
      sceneAge += delta;
      const scrolling = profile.mobile && now - scrolledAt < 180;
      scrollOpacity += ((scrolling ? 0.25 : 1) - scrollOpacity) * (1 - Math.exp(-8 * delta));
      const fieldOpacity = reducedMotion ? 1 : Math.min(1, sceneAge / 1.2) * scrollOpacity;
      for (const flake of flakes) {
        if (delta > 0) {
          const previousY = advanceSnowflake(flake, delta * (profile.mobile ? 0.5 + scrollOpacity * 0.5 : 1), now, surfaces.wind(flake.x, flake.y, now));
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
        const size = flake.radius * 5;
        context.save();
        context.translate(flake.x, flake.y);
        context.rotate(flake.rotation);
        context.globalAlpha = flake.alpha * fieldOpacity * Math.min(1, Math.max(0, flake.y / 30), Math.max(0, (height - flake.y) / 45));
        context.drawImage(sprite, -size / 2, -size / 2, size, size);
        context.restore();
      }
      surfaces.drawPowder(context, delta, now);
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      // Falling crystals do not need a full high-DPI canvas repaint at the
      // display's 60–144Hz refresh rate. Other UI animations remain independent.
      if (previous !== 0 && now - previous + 0.1 < profile.frameInterval) {
        frame = window.requestAnimationFrame(tick);
        return;
      }
      if (previous === 0) previous = now;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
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
        frame = window.requestAnimationFrame(tick);
      }
    };

    resize();
    if (!reducedMotion && !document.hidden) frame = window.requestAnimationFrame(tick);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(resizeFrame);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      surfaces.destroy();
    };
  }, [hidden, level, reducedMotion, publicDecor]);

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
