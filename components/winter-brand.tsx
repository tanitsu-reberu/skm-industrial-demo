"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";

type WinterBrandProps = {
  children: ReactNode;
};

/**
 * Wraps the header brand link to drive smooth follow-through inertia on mouseleave
 * and spring release pop on pointerup without interfering with navigation or focus.
 */
export function WinterBrand({ children }: WinterBrandProps) {
  const [phase, setPhase] = useState<"idle" | "settling" | "popping">("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const trigger = (next: "settling" | "popping", durationMs: number) => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setPhase(next);
    timerRef.current = window.setTimeout(() => {
      setPhase("idle");
      timerRef.current = null;
    }, durationMs);
  };

  return (
    <Link
      href="/"
      onPointerLeave={() => trigger("settling", 550)}
      onPointerUp={() => trigger("popping", 360)}
      className={`winter-brand relative flex shrink-0 items-center transition-transform duration-200 ease-premium hover:scale-[1.07] active:scale-[0.95]${
        phase === "settling" ? " winter-brand-settling" : phase === "popping" ? " winter-brand-popping" : ""
      }`}
      aria-label="На главную"
    >
      {children}
    </Link>
  );
}
