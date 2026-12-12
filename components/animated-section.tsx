"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/components/use-reduced-motion";

export function AnimatedSection({
  children,
  className,
  delay = 0,
  ariaLabel,
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  ariaLabel?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  const reducedMotion = useReducedMotion();
  const [reveal, setReveal] = useState<"visible" | "hidden">("visible");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reducedMotion) {
      setReveal("visible");
      return;
    }
    if (typeof IntersectionObserver === "undefined") return;

    const rect = el.getBoundingClientRect();
    if (rect.top > window.innerHeight * 0.94) {
      setReveal("hidden");
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting || el.contains(document.activeElement)) {
            setReveal("visible");
          } else {
            setReveal("hidden");
          }
        }
      },
      { threshold: 0.05, rootMargin: "48px 0px 48px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [reducedMotion]);

  return (
    <section
      ref={ref}
      aria-label={ariaLabel}
      data-reveal={reveal}
      onFocusCapture={() => setReveal("visible")}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
      className={cn("reveal-section tablet-section py-12 md:py-16 lg:py-20", className)}
    >
      {children}
    </section>
  );
}
