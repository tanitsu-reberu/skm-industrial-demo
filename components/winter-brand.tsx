"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { createHatMotion } from "./winter-hat/hat-motion";

type WinterBrandProps = {
  children: ReactNode;
};

/**
 * Wraps the header brand link and gives the hat its physics.
 *
 * v1 used two timers and two CSS classes (settling / popping) that restarted keyframes from a
 * fixed pose. v2 attaches one controller that feeds hover, leave, press, release, focus, touch,
 * scroll and wind into the same springs, so every transition continues from the current pose.
 * Navigation and focus handling stay untouched: only pointer listeners are added, none prevent default.
 */
export function WinterBrand({ children }: WinterBrandProps) {
  const ref = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !el.querySelector(".winter-hat-cap")) return;
    const motion = createHatMotion(el);
    return () => motion.destroy();
  }, [children]);

  return (
    <Link
      ref={ref}
      href="/"
      className="winter-brand relative flex shrink-0 items-center"
      aria-label="На главную"
    >
      {children}
    </Link>
  );
}
