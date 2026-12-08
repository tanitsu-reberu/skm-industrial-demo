"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/components/use-reduced-motion";
import { createSnowSurfaces } from "@/components/snow-surfaces";
import { advanceSnowflake } from "@/lib/snow-physics";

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

const MIN_FLAKES = 28;
const MAX_FLAKES = 100;
const SPRITE_SIZE = 96;
const FRAME_INTERVAL = 1000 / 30;
const MAX_CANVAS_PIXELS = 4_000_000;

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

    const sprites = [makeFlakeSprite(0), makeFlakeSprite(1), makeFlakeSprite(2)];
    const surfaces = createSnowSurfaces(publicDecor, reducedMotion);
    let width = 0;
    let height = 0;
    let frame = 0;
    let resizeFrame = 0;
    let pixelRatio = 0;
    let previous = 0;
    let flakes: Flake[] = [];

    const makeFlake = (initial: boolean): Flake => ({
      x: random(0, width),
      y: initial ? random(0, height) : random(-36, -4),
      radius: random(0.8, 2.5),
      speed: random(18, 33),
      drift: random(-4, 4),
      sway: random(2, 7),
      phase: random(0, Math.PI * 2),
      alpha: random(0.3, 0.7),
      rotation: random(0, Math.PI * 2),
      spin: random(-0.36, 0.36),
      sprite: Math.random() < 0.75 ? 2 : Math.floor(random(0, 2)),
    });

    const resize = () => {
      const nextWidth = window.innerWidth;
      // Mobile browser chrome changes innerHeight during a scroll. Keep a
      // screen-sized canvas so those events neither reset flakes nor allocate
      // a new backing store at every step of the address-bar animation.
      const mobile = window.matchMedia?.("(pointer: coarse)")?.matches === true;
      const nextHeight = mobile ? Math.max(window.innerHeight, window.screen?.height || 0) : window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2,
        Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, nextWidth * nextHeight)));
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
      const density = Math.max(MIN_FLAKES, width * height / 26000);
      const count = Math.max(3, Math.round(Math.min(mobile ? 36 : MAX_FLAKES, density * (level / 50))));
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
        context.globalAlpha = flake.alpha;
        context.drawImage(sprites[flake.sprite], -size / 2, -size / 2, size, size);
        context.restore();
      }
      surfaces.drawPowder(context, delta, now);
      context.globalAlpha = 1;
    };

    const tick = (now: number) => {
      // Falling crystals do not need a full high-DPI canvas repaint at the
      // display's 60–144Hz refresh rate. Other UI animations remain independent.
      if (previous !== 0 && now - previous + 0.1 < FRAME_INTERVAL) {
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
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.cancelAnimationFrame(frame);
      window.cancelAnimationFrame(resizeFrame);
      window.removeEventListener("resize", onResize);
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
      className="pointer-events-none fixed inset-0 z-[45] h-full w-full"
    />
  );
}
