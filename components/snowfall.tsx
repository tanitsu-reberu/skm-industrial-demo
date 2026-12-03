"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/components/use-reduced-motion";

type Flake = {
  x: number;
  y: number;
  radius: number;
  speed: number;
  drift: number;
  sway: number;
  phase: number;
  alpha: number;
};

const MIN_FLAKES = 24;
const MAX_FLAKES = 180;

function random(min: number, max: number) {
  return min + Math.random() * (max - min);
}

export function Snowfall({ intensity }: { intensity: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const level = Math.max(0, Math.min(100, Math.round(intensity)));
  const hidden = /^\/(?:admin|login|telegram|maintenance)(?:\/|$)/.test(pathname);

  useEffect(() => {
    if (hidden || level <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    let width = 0;
    let height = 0;
    let frame = 0;
    let previous = 0;
    let flakes: Flake[] = [];

    const makeFlake = (initial: boolean): Flake => ({
      x: random(0, width),
      y: initial ? random(0, height) : random(-32, -4),
      radius: random(0.7, 2.5),
      speed: random(14, 52),
      drift: random(-7, 7),
      sway: random(3, 13),
      phase: random(0, Math.PI * 2),
      alpha: random(0.24, 0.72),
    });

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(MAX_FLAKES, Math.max(MIN_FLAKES, (width * height / 24000) * (level / 50))));
      flakes = Array.from({ length: count }, () => makeFlake(true));
      draw(0, 0);
    };

    const draw = (now: number, delta: number) => {
      context.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        if (delta > 0) {
          flake.y += flake.speed * delta;
          flake.x += (flake.drift + Math.sin(now * 0.0007 + flake.phase) * flake.sway) * delta;
          if (flake.y - flake.radius > height) {
            flake.y = random(-32, -4);
            flake.x = random(0, width);
          }
          if (flake.x < -flake.radius) flake.x = width + flake.radius;
          if (flake.x > width + flake.radius) flake.x = -flake.radius;
        }
        context.beginPath();
        context.fillStyle = `rgba(255,255,255,${flake.alpha})`;
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
    };

    const tick = (now: number) => {
      if (previous === 0) previous = now;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      draw(now, delta);
      frame = window.requestAnimationFrame(tick);
    };

    const onVisibility = () => {
      if (document.hidden) {
        window.cancelAnimationFrame(frame);
        frame = 0;
        return;
      }
      if (!reducedMotion && frame === 0) {
        previous = 0;
        frame = window.requestAnimationFrame(tick);
      }
    };

    resize();
    if (!reducedMotion) frame = window.requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [hidden, level, reducedMotion]);

  if (hidden || level <= 0) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-snowfall=""
      className="pointer-events-none fixed inset-0 z-[1] h-full w-full"
    />
  );
}
