"use client";

import { useEffect, useRef, useState } from "react";
import { SnowfallV1 } from "@/components/snowfall-v1";
import { usePathname } from "next/navigation";
import { useReducedMotion } from "@/components/use-reduced-motion";
import { createSnowSurfaces } from "@/components/snow-surfaces";
import {
  advanceAmbient,
  advanceParticleV2,
  breezeAt,
  createRng,
  ledgerDiscrepancy,
  ledgerRecordCleared,
  sampleAmbientSpec,
  sampleParticleSpec,
  snowProfileV2,
  stepSimulationClock,
  tumbleScale,
  type ParticleV2,
} from "@/lib/snow-physics";
import { getWinterFeatureFlags, isWinterDebugEnabled, registerWinterSceneClear, resolveWinterMode } from "@/lib/winter-config";
import {
  getLocalWinterPreference,
  registerSnowScene,
  subscribeLocalWinterPreference,
  unregisterSnowScene,
  recordClosedSnowLedger,
  type SceneCommands,
  type WinterDebugSnapshot,
} from "@/lib/winter-scene-bus";

const ATLAS_CELL = 64;
const VARIANT_COUNT = 5;
const DEFAULT_SEED = 20261208;

/**
 * SNOW-01: 5 six-armed crystal variants + a soft dot, baked at three resolutions
 * (16/32/64 px cells, ~25 K pixels in total). The renderer picks the smallest cell that is
 * not smaller than the on-screen size, so tiny flakes are no longer 12-20x
 * downsampled from a 64 px bitmap (that aliasing is what made far flakes shimmer).
 */
const LOD_CELLS = [16, 32, 64] as const;
type CrystalAtlas = Array<{ cell: number; canvas: HTMLCanvasElement }>;

function bakeCrystalLod(cell: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = cell * (VARIANT_COUNT + 1);
  canvas.height = cell;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const k = cell / ATLAS_CELL;
  const rng = createRng(20261208); // same sequence per LOD: identical crystals at every size
  const branchSets = [
    [0.42, 0.66, 0.82],
    [0.48, 0.72],
    [0.38, 0.6, 0.78],
    [0.5, 0.76],
    [0.44, 0.68, 0.84],
  ];
  const keepBranches = cell <= 16 ? 1 : cell <= 32 ? 2 : 3;

  for (let v = 0; v < VARIANT_COUNT; v++) {
    const cx = v * cell + cell / 2;
    const cy = cell / 2;
    const baseArm = cell * 0.36;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = "rgba(246, 244, 240, 0.94)";
    ctx.fillStyle = "rgba(246, 244, 240, 0.96)";
    ctx.shadowColor = "rgba(246, 244, 240, 0.5)";
    ctx.shadowBlur = cell * 0.045;
    ctx.lineWidth = Math.max(cell <= 16 ? 1.15 : 1, 2.6 * k);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    for (let armIdx = 0; armIdx < 6; armIdx++) {
      const arm = baseArm * (0.94 + rng() * 0.08); // asymmetry <= 8% per SNOW-01
      ctx.save();
      ctx.rotate(armIdx * (Math.PI / 3));
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -arm);
      ctx.stroke();

      for (const pos of branchSets[v].slice(0, keepBranches)) {
        const y = -arm * pos;
        const len = arm * (1 - pos) * (v % 2 === 0 ? 0.56 : 0.46);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(len * 0.58, y - len * 0.82);
        ctx.moveTo(0, y);
        ctx.lineTo(-len * 0.58, y - len * 0.82);
        ctx.stroke();
      }
      if (v % 2 === 0) {
        ctx.beginPath();
        ctx.arc(0, -arm, Math.max(0.8, 1.8 * k), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.beginPath();
    for (let j = 0; j < 6; j++) {
      const ang = j * (Math.PI / 3);
      const px = Math.cos(ang) * Math.max(1.2, 4.4 * k);
      const py = Math.sin(ang) * Math.max(1.2, 4.4 * k);
      if (j === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Soft dot in slot VARIANT_COUNT: degraded tiers and defocused far flakes.
  const sx = VARIANT_COUNT * cell + cell / 2;
  const sy = cell / 2;
  for (const [r, a] of [[18, 0.14], [11, 0.35], [6, 0.92]]) {
    ctx.beginPath();
    ctx.arc(sx, sy, r * k, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(246, 244, 240, ${a})`;
    ctx.fill();
  }
  return canvas;
}

function makeCrystalAtlas(): CrystalAtlas {
  return LOD_CELLS.map((cell) => ({ cell, canvas: bakeCrystalLod(cell) }));
}

export function SnowfallV2({ intensity }: { intensity: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pathname = usePathname();
  const reducedMotion = useReducedMotion();
  const initialLevel = Math.max(0, Math.min(100, Math.round(intensity)));
  const active = initialLevel > 0;
  // Intensity is applied live through this handle, so moving the slider no longer
  // tears the scene down and wipes every pile. The main effect below is keyed on
  // `active` (level > 0), not on the level itself, and reads the level of the render
  // that created it; later changes arrive here.
  const liveScene = useRef<{ setLevel(next: number): void } | null>(null);
  useEffect(() => {
    liveScene.current?.setLevel(initialLevel);
  }, [initialLevel]);
  const excludedRoute = /^\/(?:admin|login|telegram|maintenance|soglasie-administratora)(?:\/|$)/.test(pathname);
  const publicDecor = !excludedRoute;

  useEffect(() => {
    if (excludedRoute || !active) return;
    let level = initialLevel;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const atlas = makeCrystalAtlas();
    const rng = createRng(DEFAULT_SEED);
    const backgroundRng = createRng(DEFAULT_SEED ^ 0x51f15e);
    const ambientRng = createRng(DEFAULT_SEED ^ 0x7a3c91);
    const ambient: ParticleV2[] = [];
    let localEnabled = getLocalWinterPreference();
    let mode = resolveWinterMode({
      routeExcluded: excludedRoute,
      globalEnabled: level > 0,
      localEnabled,
      reducedMotion,
    });

    let surfaces = createSnowSurfaces(mode !== "off", mode !== "normal");
    let width = 0;
    let height = 0;
    let frame = 0;
    let resizeFrame = 0;
    let pixelRatio = 0;
    let previous = 0;
    let nextPaint = 0;
    let degradeTier = 0;
    let profile = snowProfileV2(1, 1, 1, level, false, degradeTier);

    const bgFlakes: ParticleV2[] = [];
    const fgFlakes: ParticleV2[] = [];
    let simAcc = 0;
    let simClock = 0;
    let discardedTime = 0;
    let entryBudget = 0;
    let contactContext = false;
    let scrolledAt = -1000;
    let scrollOpacity = 1;
    let canvasGeometryDirty = true;
    let canvasBox: DOMRect | undefined;
    let debugEl: HTMLDivElement | null = null;
    let lastDebugPaint = 0;

    // PERF-02 adaptive CPU window tracking (2 s windows)
    const cpuSamples: number[] = [];
    let windowStart = 0;
    let overBudgetWindows = 0;
    let calmWindows = 0;

    const onScroll = () => { canvasGeometryDirty = true;
      scrolledAt = window.performance.now();
    };

    const makeBgFlake = (initial: boolean): ParticleV2 => {
      const spec = sampleParticleSpec(backgroundRng, profile.mobile);
      const drift = -6 + backgroundRng() * 12;
      return {
        x: backgroundRng() * Math.max(1, width),
        y: initial ? backgroundRng() * Math.max(1, height) : -spec.size - backgroundRng() * 24,
        vx: drift,
        vy: spec.vTerminal,
        vTerminal: spec.vTerminal,
        drift,
        swayAmp: 2 + backgroundRng() * 5,
        swayPeriod: 6 + backgroundRng() * 6,
        phase: backgroundRng() * Math.PI * 2,
        rotation: backgroundRng() * Math.PI * 2,
        spin: -0.35 + backgroundRng() * 0.7,
        size: spec.size,
        radius: spec.size * 0.5,
        alpha: spec.alpha,
        sprite: spec.sprite,
        kind: spec.kind,
        foreground: false,
        depth: "blocks",
        mass: 0,
      };
    };

    /** Decorative layer: no mass, no landing. Fades in so top-ups never pop. */
    const makeAmbientFlake = (settled: boolean): ParticleV2 => {
      const r = ambientRng;
      const spec = sampleAmbientSpec(r, profile.mobile);
      const drift = -5 + r() * 10;
      const sign = r() < 0.5 ? -1 : 1;
      return {
        x: r() * (Math.max(1, width) + 60) - 30,
        y: r() * Math.max(1, height),
        vx: drift,
        vy: spec.vTerminal,
        vTerminal: spec.vTerminal,
        drift,
        swayAmp: 3 + r() * 6,
        swayPeriod: 4 + r() * 5,
        swayAmp2: 0.8 + r() * 1.6,
        phase: r() * Math.PI * 2,
        phase2: r() * Math.PI * 2,
        rotation: r() * Math.PI * 2,
        spin: -0.5 + r() * 1,
        tilt: r() * Math.PI * 2,
        tiltSpeed: sign * (0.5 + r() * 1.5) * (spec.kind === "far" ? 0.6 : 1),
        age: settled ? 99 : 0,
        size: spec.size,
        radius: spec.size * 0.5,
        alpha: spec.alpha,
        sprite: spec.sprite,
        kind: spec.kind,
        foreground: false,
        depth: "blocks",
        mass: 0,
      };
    };
    const fillAmbient = (settled: boolean) => {
      while (ambient.length < profile.ambientCount) ambient.push(makeAmbientFlake(settled));
    };
    const advanceAmbientLayer = (dt: number, wallNow: number) => {
      for (const f of ambient) {
        const gust = surfaces.wind(f.x, f.y, wallNow);
        const air = surfaces.breeze?.(f.x, f.y) ?? breezeAt(f.x, f.y, simClock);
        advanceAmbient(f, dt, simClock, { x: gust.x + air.x, y: gust.y + air.y });
        if (f.y - f.size > height) {
          f.y = -f.size - ambientRng() * 20;
          f.x = ambientRng() * (width + 60) - 30;
          f.age = 0;
        }
        if (f.x < -30 - f.size) f.x = width + 30;
        else if (f.x > width + 30 + f.size) f.x = -30;
      }
    };

    /** PHY-02: foreground particles enter strictly from top (70%) or side (30%, >= 80 px visible trajectory). */
    const spawnForegroundBoundary = (): ParticleV2 | null => {
      const bounds = surfaces.getEmissionBounds() ?? {left: 0, top: 0, width, height};
      if (bounds.width <= 80 || bounds.height <= 80) return null;
      const spec = sampleParticleSpec(rng, profile.mobile);
      const fromSide = rng() < 0.3;
      let x = 0;
      let y = 0;
      let drift = -10 + rng() * 20;
      let faqStream = false;
      if (fromSide) {
        const leftSide = rng() < 0.5;
        x = leftSide ? bounds.left - spec.size * 0.5 : bounds.left + bounds.width + spec.size * 0.5;
        // Upper 65% of viewport guarantees >= 80 px travel path
        y = bounds.top + 8 + rng() * Math.max(40, bounds.height * 0.65);
        drift = leftSide ? 18 + rng() * 22 : -(18 + rng() * 22);
        // Keep the existing side-entry share, but let a crosswind reach
        // stacked FAQ roofs instead of every crystal hitting the upper row.
        // Birth stays outside the viewport; only swept collisions add mass.
        const target = surfaces.nextBoundaryTarget();
        if (target && target.width >= 180 && target.top > bounds.top + 32 && target.top < bounds.top + bounds.height - 8) {
          const inset = Math.min(24, target.width / 4);
          const landingX = leftSide
            ? Math.min(target.left + target.width - inset, Math.max(target.left + inset, bounds.left + 120))
            : Math.max(target.left + inset, Math.min(target.left + target.width - inset, bounds.left + bounds.width - 120));
          const travel = Math.abs(landingX - x);
          if (travel >= 80 && travel <= 400) {
            // Intermediate-width centered columns can be too far from the
            // side for the short lane, yet too close for a top-entry slant.
            // A longer downward approach crosses that gap without increasing
            // the particle budget or changing its terminal fall speed.
            const drop = Math.max(25, Math.min(64, (target.top - Math.max(bounds.top, target.previousTop)) * 0.6));
            y = target.top - drop;
            drift = (leftSide ? 1 : -1) * travel * spec.vTerminal / drop;
            faqStream = true;
          }
        }
      } else {
        x = bounds.left + rng() * bounds.width;
        y = bounds.top - spec.size;
        // Centered narrow columns can be hundreds of pixels from a side edge.
        // Use the existing top-entry stream there: approach just outside the
        // higher FAQ roofs, reaching the selected rounded edge from above.
        const target = surfaces.nextBoundaryTarget();
        if (target && target.width >= 180 && target.top > bounds.top + 80 && target.top < bounds.top + bounds.height - 8) {
          const radius = spec.size * 0.5;
          // Integrated sway (amplitude <= 7) plus horizontal relaxation can
          // displace the straight approach by almost 16 px. Leave clearance
          // on both sides of the previous roof, rather than grazing its edge.
          const swayMargin = 18;
          const inset = radius + swayMargin + 12;
          const clearance = radius + swayMargin + 4;
          const gap = Math.max(1, target.top - Math.max(bounds.top, target.previousTop));
          const offset = (inset + clearance) * Math.max(0, target.previousTop - y) / gap + clearance;
          const fromLeft = x < bounds.left + bounds.width / 2;
          const startX = fromLeft ? target.left - offset : target.left + target.width + offset;
          const landingX = fromLeft ? target.left + inset : target.left + target.width - inset;
          if (startX >= bounds.left + radius && startX <= bounds.left + bounds.width - radius) {
            x = startX;
            drift = (landingX - x) * spec.vTerminal / Math.max(1, target.top - y);
            faqStream = true;
          }
        }
      }
      return {
        x,
        y,
        vx: drift,
        vy: spec.vTerminal,
        vTerminal: spec.vTerminal,
        drift,
        swayAmp: 2 + rng() * 5,
        swayPeriod: 6 + rng() * 6,
        phase: rng() * Math.PI * 2,
        rotation: rng() * Math.PI * 2,
        spin: -0.35 + rng() * 0.7,
        size: spec.size,
        radius: spec.size * 0.5,
        alpha: spec.alpha,
        sprite: spec.sprite,
        kind: spec.kind,
        foreground: true,
        depth: contactContext || faqStream ? "controls" : rng() < 0.5 ? "blocks" : "controls",
        // A visible crystal carries a small cluster. Only a real swept contact
        // transfers this mass; intensity affects flux, never gravity or spawn position.
        mass: spec.mass * 7.5 * Math.min(2.2, Math.max(0.45, (level / 40) ** 0.8)),
      };
    };

    const spawnAggregate = (x: number, y: number, mass: number, dir: -1 | 1, excludeKey: string) => {
      if (fgFlakes.length >= profile.fgCount) {
        const ledger = surfaces.getLedger?.();
        if (ledger) {
          ledger.airborne = Math.max(0, ledger.airborne - mass);
          ledger.physicalOut += mass;
        }
        return;
      }
      fgFlakes.push({
        x,
        y: y + 1,
        vx: dir * (16 + rng() * 14),
        vy: 18,
        vTerminal: 32,
        drift: dir * 8,
        swayAmp: 1.5,
        swayPeriod: 8,
        phase: rng() * Math.PI * 2,
        rotation: rng() * Math.PI * 2,
        spin: dir * 0.5,
        size: Math.min(8, Math.max(3, 2.5 + mass * 0.35)),
        radius: Math.min(4, Math.max(1.5, 1.2 + mass * 0.18)),
        alpha: 0.76,
        sprite: VARIANT_COUNT,
        kind: "near",
        foreground: true,
        depth: "blocks",
        mass,
        excludeKey,
        excludeUntilY: y + 12,
        isAggregate: true,
      });
    };

    const stepPhysics = (dt: number, wallNow: number) => {
      if (mode !== "normal" || surfaces.isModalOpen?.()) return;
      simClock += dt;

      const ledger = surfaces.getLedger?.();
      // Spawn foreground particles strictly from boundaries
      entryBudget += profile.entryRate * dt;
      while (entryBudget >= 1) {
        entryBudget -= 1;
        if (fgFlakes.length < profile.fgCount) {
          const p = spawnForegroundBoundary();
          if (p) {
            fgFlakes.push(p);
            if (ledger) {
              ledger.in += p.mass;
              ledger.airborne += p.mass;
            }
          }
        }
      }

      // Release pending overflow round-robin if slots exist
      const freeSlots = Math.max(0, profile.fgCount - fgFlakes.length);
      if (freeSlots > 0 && surfaces.releasePending) {
        const released = surfaces.releasePending(freeSlots);
        for (const item of released) {
          spawnAggregate(item.x, item.y, item.mass, item.dir, item.surfaceKey);
        }
      }

      // Advance background decorative stream (no mass, no landing)
      for (const f of bgFlakes) {
        advanceParticleV2(f, dt, simClock, surfaces.wind(f.x, f.y, wallNow));
        if (f.y - f.radius > height) {
          f.y = -f.size;
          f.x = backgroundRng() * width;
        }
        if (f.x < -f.size) f.x = width + f.size;
        if (f.x > width + f.size) f.x = -f.size;
      }

      // Advance foreground mass stream with swept first-hit collision
      for (let i = fgFlakes.length - 1; i >= 0; i--) {
        const p = fgFlakes[i];
        const gustP = surfaces.wind(p.x, p.y, wallNow);
        const airP = surfaces.breeze?.(p.x, p.y) ?? { x: 0, y: 0 };
        // The shared breeze touches mass-carrying flakes only lightly, so aimed streams still land.
        const { x0, y0 } = advanceParticleV2(p, dt, simClock, { x: gustP.x + airP.x * 0.3, y: gustP.y });
        if (p.excludeKey && p.excludeUntilY !== undefined && p.y > p.excludeUntilY) {
          p.excludeKey = undefined;
          p.excludeUntilY = undefined;
        }
        const remainingSlots = Math.max(0, profile.fgCount - fgFlakes.length);
        if (surfaces.landV2) {
          const hit = surfaces.landV2(x0, y0, p.x, p.y, p.radius, p.depth, p.mass, remainingSlots, wallNow, p.excludeKey);
          if (hit.landed) {
            fgFlakes.splice(i, 1);
            if (hit.overflowMass > 0 && hit.surfaceKey) {
              spawnAggregate(hit.edgeX, hit.edgeY, hit.overflowMass, hit.edgeDir, hit.surfaceKey);
            }
            continue;
          }
        } else if (surfaces.land(p.x, y0, p.y, p.radius, wallNow)) {
          fgFlakes.splice(i, 1);
          continue;
        }

        if (p.y - p.radius > height || p.x < -48 || p.x > width + 48) {
          fgFlakes.splice(i, 1);
          if (ledger) {
            ledger.airborne = Math.max(0, ledger.airborne - p.mass);
            ledger.physicalOut += p.mass;
          }
        }
      }
    };

    const pickLod = (size: number) => {
      const need = size * profile.pixelRatio;
      return atlas.find((lod) => lod.cell >= need) ?? atlas[atlas.length - 1];
    };
    const drawParticles = (list: readonly ParticleV2[], fieldOpacity: number, softSmall = false) => {
      // One setTransform per flake instead of save/translate/rotate/restore.
      // Falls back to the classic path where getTransform is unavailable.
      const base = typeof context.getTransform === "function" ? context.getTransform() : null;
      for (const p of list) {
        const edgeFade = Math.min(1, Math.max(0, (p.y + p.size) / 28), Math.max(0, (height - p.y) / 40));
        let finalAlpha = p.alpha * fieldOpacity * edgeFade;
        if (p.age !== undefined && p.age < 1.2) finalAlpha *= p.age / 1.2;
        if (finalAlpha < 0.05) continue;
        const soft = profile.simpleSprites || (softSmall && p.size < 4.2);
        const slot = soft ? VARIANT_COUNT : p.sprite;
        const size = p.size;
        const lod = pickLod(size);
        const squash = p.tilt === undefined || soft ? 1 : tumbleScale(p.tilt);
        if (base) {
          const cos = Math.cos(p.rotation), sin = Math.sin(p.rotation);
          context.setTransform(base.a * cos, base.d * sin, -base.a * sin * squash, base.d * cos * squash,
            base.a * p.x + base.e, base.d * p.y + base.f);
          context.globalAlpha = finalAlpha;
          context.drawImage(lod.canvas, slot * lod.cell, 0, lod.cell, lod.cell, -size / 2, -size / 2, size, size);
        } else {
          context.save();
          context.translate(p.x, p.y);
          context.rotate(p.rotation);
          if (squash !== 1) context.scale(1, squash);
          context.globalAlpha = finalAlpha;
          context.drawImage(lod.canvas, slot * lod.cell, 0, lod.cell, lod.cell, -size / 2, -size / 2, size, size);
          context.restore();
        }
      }
      if (base) context.setTransform(base);
    };

    const p95 = (arr: number[]): number => {
      if (arr.length === 0) return 0;
      const sorted = [...arr].sort((a, b) => a - b);
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    };

    const getSnapshot = (): WinterDebugSnapshot => {
      const stats = surfaces.getStats?.() ?? {
        trackedSurfaces: 0, eligibleSurfaces: 0, frozenSurfaces: 0, budgetExcludedSurfaces: 0,
        evictions: 0, geometryReads: 0, dustCount: 0, ledgerError: 0,
      };
      const ledger = surfaces.getLedger?.() ?? {
        initial: 0, in: 0, stored: 0, pending: 0, airborne: 0, physicalOut: 0, budgetOut: 0, melt: 0, cleared: 0,
        clearedByReason: { clear: 0, eviction: 0, removal: 0, route: 0, reset: 0 },
      };
      return {
        seed: DEFAULT_SEED,
        intensity: level,
        simClock,
        tSteady: null,
        profileTier: degradeTier,
        fps: profile.fps,
        rasterPixels: canvas.width * canvas.height,
        bgCount: bgFlakes.length,
        ambientCount: ambient.length,
        fgCount: fgFlakes.length,
        dustCount: stats.dustCount,
        trackedSurfaces: stats.trackedSurfaces,
        eligibleSurfaces: stats.eligibleSurfaces,
        frozenSurfaces: stats.frozenSurfaces,
        budgetExcludedSurfaces: stats.budgetExcludedSurfaces,
        evictions: stats.evictions,
        geometryReads: stats.geometryReads,
        cpuP95Ms: p95(cpuSamples),
        discardedTime,
        ledger,
        ledgerError: ledgerDiscrepancy(ledger),
      };
    };

    const draw = (now: number, delta: number) => {
      const cpuStart = window.performance.now();
      context.clearRect(0, 0, width, height);
      if (mode === "off") return;

      surfaces.refresh(now, delta);
      const nextContact = surfaces.hasContactDialog();
      canvas.style.zIndex = nextContact ? "51" : "";
      if (nextContact !== contactContext) {
        // Context boundaries never transfer free flakes onto another scene.
        const ledger = surfaces.getLedger();
        for (const particle of fgFlakes) {
          ledger.airborne = Math.max(0, ledger.airborne - particle.mass);
          ledger.budgetOut += particle.mass;
        }
        fgFlakes.length = 0; entryBudget = 0;
        contactContext = nextContact;
      }
      if (delta > 0 && mode === "normal") {
        const res = stepSimulationClock(simAcc, delta, (dt) => stepPhysics(dt, now));
        simAcc = res.accumulator;
        discardedTime += res.discardedTime;
        if (res.simDelta > 0 && !surfaces.isModalOpen?.()) advanceAmbientLayer(res.simDelta, now);
      }
      if (width > 0 && ambient.length < profile.ambientCount) fillAmbient(false);

      if (surfaces.isModalOpen?.()) {
        context.globalAlpha = 1;
        return;
      }

      const scrolling = profile.mobile && now - scrolledAt < 180;
      scrollOpacity += ((scrolling ? 0.8 : 1) - scrollOpacity) * (1 - Math.exp(-8 * Math.max(0, delta)));
      const fieldOpacity = mode === "reduced" ? 0.85 : Math.min(1, Math.max(0.35, simClock / 0.8)) * scrollOpacity;

      context.save();
      // DOM rects and particles use layout-viewport CSS px. Compensate the
      // actual fixed canvas origin (visual viewport / browser toolbar motion).
      if (canvasGeometryDirty) { canvasBox = canvas.getBoundingClientRect?.(); canvasGeometryDirty = false; }
      context.translate(-(canvasBox?.left ?? 0), -(canvasBox?.top ?? 0));
      surfaces.clipProtected?.(context, width, height);
      drawParticles(ambient, fieldOpacity, true);
      drawParticles(bgFlakes, fieldOpacity);
      drawParticles(fgFlakes, fieldOpacity);
      context.restore();
      context.save();
      context.translate(-(canvasBox?.left ?? 0), -(canvasBox?.top ?? 0));
      surfaces.drawPowder(context, delta, now);
      context.restore();
      context.globalAlpha = 1;

      const cpuMs = window.performance.now() - cpuStart;
      if (delta > 0) {
        cpuSamples.push(cpuMs);
        if (cpuSamples.length > 90) cpuSamples.shift();
        if (windowStart === 0) windowStart = now;
        if (now - windowStart >= 2000) {
          windowStart = now;
          const budget = profile.mobile ? 4 : 3;
          const measuredP95 = p95(cpuSamples);
          if (measuredP95 > budget) {
            overBudgetWindows += 1;
            calmWindows = 0;
            if (overBudgetWindows >= 2 && degradeTier < 3) {
              degradeTier += 1;
              overBudgetWindows = 0;
              profile = snowProfileV2(width, height, window.devicePixelRatio || 1, level, profile.mobile, degradeTier);
              enforceProfile();
            }
          } else {
            overBudgetWindows = 0;
            calmWindows += 1;
            if (calmWindows >= 5 && degradeTier > 0) {
              degradeTier -= 1;
              calmWindows = 0;
              profile = snowProfileV2(width, height, window.devicePixelRatio || 1, level, profile.mobile, degradeTier);
            }
          }
        }
      }

      if (debugEl && now - lastDebugPaint >= 250) {
        lastDebugPaint = now;
        const s = getSnapshot();
        debugEl.textContent =
          `SKM Winter v2 | seed=${s.seed} int=${s.intensity} t=${s.simClock.toFixed(1)}s tier=${s.profileTier} (${s.fps}fps)\n` +
          `raster=${s.rasterPixels} bg=${s.bgCount} fg=${s.fgCount} dust=${s.dustCount} cpuP95=${s.cpuP95Ms.toFixed(2)}ms disc=${s.discardedTime.toFixed(2)}s\n` +
          `surf: tracked=${s.trackedSurfaces} elig=${s.eligibleSurfaces} froz=${s.frozenSurfaces} excl=${s.budgetExcludedSurfaces} evict=${s.evictions} reads=${s.geometryReads}\n` +
          `ledger: in=${s.ledger.in.toFixed(1)} stored=${s.ledger.stored.toFixed(1)} pend=${s.ledger.pending.toFixed(1)} air=${s.ledger.airborne.toFixed(1)} out=${s.ledger.physicalOut.toFixed(1)} budg=${s.ledger.budgetOut.toFixed(1)} clr=${s.ledger.cleared.toFixed(1)} err=${s.ledgerError.toFixed(4)}`;
        debugEl.setAttribute("data-snow-surfaces", JSON.stringify(surfaces.getSurfaceDiagnostics()));
        debugEl.setAttribute("data-snow-modal-policy", contactContext ? "contact-controls-only" : "pause-other-dialogs");
      }
    };

    const enforceProfile = () => {
      bgFlakes.length = Math.min(bgFlakes.length, profile.bgCount);
      ambient.length = Math.min(ambient.length, profile.ambientCount);
      const removed = fgFlakes.splice(profile.fgCount);
      const ledger = surfaces.getLedger?.();
      if (ledger) for (const p of removed) {
        ledger.airborne = Math.max(0, ledger.airborne - p.mass);
        ledger.budgetOut += p.mass;
      }
      surfaces.trimPowder?.(profile.mobile);
    };

    const resize = () => {
      canvasGeometryDirty = true;
      const nextWidth = window.innerWidth;
      const mobile = nextWidth < 768 || window.matchMedia?.("(pointer: coarse)")?.matches === true;
      const nextHeight = mobile ? Math.max(window.innerHeight, window.screen?.height || 0) : window.innerHeight;
      profile = snowProfileV2(nextWidth, nextHeight, window.devicePixelRatio || 1, level, mobile, degradeTier);
      enforceProfile();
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

      for (const f of bgFlakes) {
        f.x *= width / Math.max(1, oldWidth);
        f.y *= height / Math.max(1, oldHeight);
      }
      for (const f of fgFlakes) {
        f.x *= width / Math.max(1, oldWidth);
        f.y *= height / Math.max(1, oldHeight);
      }
      for (const f of ambient) {
        f.x *= width / Math.max(1, oldWidth);
        f.y *= height / Math.max(1, oldHeight);
      }
      // Only background stream receives initial uniform seeding (SNOW-02); foreground starts empty at cold start
      bgFlakes.length = Math.min(bgFlakes.length, profile.bgCount);
      while (bgFlakes.length < profile.bgCount) bgFlakes.push(makeBgFlake(true));
      fillAmbient(true);
      draw(window.performance.now(), 0);
    };

    const onResize = () => {
      if (document.hidden || resizeFrame !== 0) return;
      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = 0;
        resize();
      });
    };

    const tick = (now: number) => {
      if (previous !== 0 && now + 0.1 < nextPaint) {
        frame = window.requestAnimationFrame(tick);
        return;
      }
      if (previous === 0) previous = now;
      const delta = Math.min((now - previous) / 1000, 0.05);
      previous = now;
      const late = nextPaint > 0 ? Math.max(0, now - nextPaint) % profile.frameInterval : 0;
      nextPaint = now + profile.frameInterval - late;
      draw(now, delta);
      frame = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    const startLoopIfAllowed = () => {
      if (mode === "normal" && !document.hidden && frame === 0) {
        previous = 0;
        nextPaint = 0;
        frame = window.requestAnimationFrame(tick);
      }
    };

    const applyMode = (nextLocal: boolean) => {
      if (nextLocal === localEnabled) return;
      localEnabled = nextLocal;
      mode = resolveWinterMode({
        routeExcluded: excludedRoute,
        globalEnabled: level > 0,
        localEnabled,
        reducedMotion,
      });
      if (mode === "off") {
        stopLoop();
        const ledger = surfaces.getLedger?.();
        if (ledger) {
          for (const p of fgFlakes) {
            ledger.airborne = Math.max(0, ledger.airborne - p.mass);
            ledgerRecordCleared(ledger, p.mass, "reset");
          }
        }
        fgFlakes.length = 0;
        surfaces.closeLedger?.("reset");
        if (ledger) recordClosedSnowLedger(ledger);
        surfaces.destroy();
        surfaces = createSnowSurfaces(false, true);
        context.clearRect(0, 0, width, height);
        canvas.style.display = "none";
      } else {
        canvas.style.display = "";
        surfaces.destroy();
        surfaces = createSnowSurfaces(true, mode !== "normal");
        simClock = 0; simAcc = 0; entryBudget = 0; discardedTime = 0;
        resize();
        draw(window.performance.now(), 0);
        startLoopIfAllowed();
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        stopLoop();
        if (resizeFrame !== 0) {
          window.cancelAnimationFrame(resizeFrame);
          resizeFrame = 0;
        }
        return;
      }
      resize();
      startLoopIfAllowed();
    };

    const commands: SceneCommands = {
      clearVisible() {
        surfaces.clearVisible?.(window.performance.now(), mode !== "normal");
      },
      setLocalEnabled(value: boolean) {
        applyMode(value);
      },
      invalidateGeometry(reason) {
        surfaces.invalidateGeometry?.(reason);
      },
      getDebugSnapshot: getSnapshot,
    };
    liveScene.current = {
      setLevel(value: number) {
        const next = Math.max(0, Math.min(100, Math.round(value)));
        if (next <= 0 || next === level) return; // 0 unmounts the scene instead
        level = next;
        profile = snowProfileV2(width || 1, height || 1, window.devicePixelRatio || 1, level, profile.mobile, degradeTier);
        enforceProfile();
        while (bgFlakes.length < profile.bgCount) bgFlakes.push(makeBgFlake(true));
        fillAmbient(false);
      },
    };
    registerSnowScene(commands);
    const unregisterSceneClear = registerWinterSceneClear(() => {
      if (mode === "off" || !surfaces.clearScene(window.performance.now(), mode !== "normal")) return false;
      // Old overflow aggregates and incoming tracked particles cannot put the
      // removed pile back after a footer clear. New arrivals start naturally.
      if (contactContext === surfaces.hasContactDialog()) {
        const ledger = surfaces.getLedger();
        for (const particle of fgFlakes) {
          ledger.airborne = Math.max(0, ledger.airborne - particle.mass);
          ledgerRecordCleared(ledger, particle.mass, "clear");
        }
        fgFlakes.length = 0; entryBudget = 0;
      }
      return true;
    });
    const unsubscribeLocal = subscribeLocalWinterPreference((nextValue) => {
      if (nextValue !== localEnabled) applyMode(nextValue);
    });

    // Optional OBS-01 dev/staging overlay (?snowDebug=1)
    if (isWinterDebugEnabled() && typeof document.body?.appendChild === "function") {
      debugEl = document.createElement("div");
      debugEl.setAttribute("data-snow-debug", "");
      debugEl.style.cssText =
        "position:fixed;left:8px;bottom:8px;z-index:9999;pointer-events:none;background:rgba(10,10,10,.88);" +
        "color:#e5e7eb;font:11px/1.35 monospace;padding:6px 8px;border:1px solid #27272a;border-radius:6px;white-space:pre;";
      document.body.appendChild(debugEl);
    }

    if (mode === "off") {
      canvas.style.display = "none";
    } else {
      resize();
      startLoopIfAllowed();
    }

    window.addEventListener("resize", onResize);
    window.visualViewport?.addEventListener("resize", onResize, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.visualViewport?.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      stopLoop();
      if (resizeFrame !== 0) window.cancelAnimationFrame(resizeFrame);
      window.removeEventListener("resize", onResize);
      window.visualViewport?.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      window.visualViewport?.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribeLocal();
      unregisterSceneClear();
      unregisterSnowScene(commands);
      liveScene.current = null;
      debugEl?.remove();
      const ledger = surfaces.getLedger?.();
      if (ledger) {
        for (const p of fgFlakes) {
          ledger.airborne = Math.max(0, ledger.airborne - p.mass);
          ledgerRecordCleared(ledger, p.mass, "route");
        }
      }
      surfaces.closeLedger?.("route");
      if (ledger) recordClosedSnowLedger(ledger);
      surfaces.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the level is applied live via liveScene
  }, [pathname, excludedRoute, active, reducedMotion, publicDecor]);

  if (excludedRoute || !active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-snowfall=""
      className="pointer-events-none fixed inset-0 z-[45] h-full w-full [contain:strict]"
    />
  );
}

/** Flags select complete independent implementations; global intensity remains authoritative. */
export function Snowfall({ intensity = 40 }: { intensity?: number }) {
  return getWinterFeatureFlags().winterPhysicsV2 ? <SnowfallV2 intensity={intensity} /> : <LegacySnowfall intensity={intensity} />;
}

function LegacySnowfall({ intensity }: { intensity: number }) {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => {
    setEnabled(getLocalWinterPreference());
    return subscribeLocalWinterPreference(setEnabled);
  }, []);
  return enabled ? <SnowfallV1 intensity={intensity} /> : null;
}
