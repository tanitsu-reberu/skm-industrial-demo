"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/components/use-reduced-motion";

type TypewriterTextProps = {
  text: string;
  speedMs?: number;
  maxDurationMs?: number;
  delayMs?: number;
  triggerOnView?: boolean;
  showCursor?: boolean;
  className?: string;
};

export function TypewriterText({
  text,
  speedMs = 26,
  maxDurationMs = 1050,
  delayMs = 110,
  triggerOnView = false,
  showCursor = true,
  className,
}: TypewriterTextProps) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();
  const [playKey, setPlayKey] = useState(0);
  const [active, setActive] = useState(!triggerOnView);
  const [count, setCount] = useState(text.length);
  const [done, setDone] = useState(true);
  const wasOutRef = useRef(true);

  useEffect(() => {
    if (reducedMotion) {
      setActive(true);
      setCount(text.length);
      setDone(true);
      return;
    }

    if (!triggerOnView) {
      setActive(true);
      setPlayKey((prev) => prev + 1);
      return;
    }

    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setActive(true);
      setPlayKey((prev) => prev + 1);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            if (wasOutRef.current) {
              wasOutRef.current = false;
              setActive(true);
              setPlayKey((prev) => prev + 1);
            }
          } else {
            wasOutRef.current = true;
            setActive(false);
            setCount(0);
            setDone(false);
          }
        }
      },
      { threshold: 0.08, rootMargin: "40px 0px 40px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [text, triggerOnView, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      setCount(text.length);
      setDone(true);
      return;
    }
    if (!active || playKey === 0) return;

    setCount(0);
    setDone(false);

    const stepMs = Math.max(9, Math.min(speedMs, Math.floor(maxDurationMs / Math.max(text.length, 1))));
    let intervalId: number | null = null;
    const startTimer = window.setTimeout(() => {
      const startedAt = window.performance.now();
      intervalId = window.setInterval(() => {
        // Keep typing speed, but batch characters into at most ~30 React
        // updates/second instead of updating every 9ms on long headings.
        const current = Math.min(text.length, Math.floor((window.performance.now() - startedAt) / stepMs));
        setCount(current);
        if (current >= text.length) {
          if (intervalId) window.clearInterval(intervalId);
          setDone(true);
        }
      }, Math.max(stepMs, 32));
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [active, playKey, text, speedMs, maxDurationMs, delayMs, reducedMotion]);

  return (
    <span ref={containerRef} className={cn("inline-grid align-baseline", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="skm-typewriter-ghost invisible col-start-1 row-start-1 select-none">
        {text}
      </span>
      <span aria-hidden="true" className="skm-typewriter-live col-start-1 row-start-1">
        {text.slice(0, count)}
        {showCursor ? (
          <span className="relative inline-block w-0 align-baseline">
            <span
              className={cn(
                "absolute bottom-[0.08em] left-[2px] inline-block h-[0.84em] w-[2px] rounded-full bg-primary transition-opacity duration-300",
                done ? "opacity-0" : "skm-caret opacity-100",
              )}
            />
          </span>
        ) : null}
      </span>
    </span>
  );
}
