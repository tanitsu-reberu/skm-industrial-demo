"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/components/use-reduced-motion";

type TypewriterTextProps = {
  text: string;
  delayMs?: number;
  triggerOnView?: boolean;
  showCursor?: boolean;
  className?: string;
};

/** TEXT-01: Segment into user-perceived grapheme clusters without breaking surrogate pairs or combining marks. */
export function segmentGraphemes(text: string): string[] {
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter("ru", { granularity: "grapheme" });
    return Array.from(segmenter.segment(text), (part) => part.segment);
  }
  return Array.from(text);
}

export function TypewriterText({
  text,
  delayMs = 110,
  triggerOnView = false,
  showCursor = true,
  className,
}: TypewriterTextProps) {
  // Timer renders only reveal another prefix; segment again only when text changes.
  const graphemes = useMemo(() => segmentGraphemes(text), [text]);
  const total = graphemes.length;
  const containerRef = useRef<HTMLSpanElement>(null);
  const reducedMotion = useReducedMotion();
  const [playKey, setPlayKey] = useState(0);
  const [active, setActive] = useState(!triggerOnView);
  const [count, setCount] = useState(total);
  const [done, setDone] = useState(true);
  const wasOutRef = useRef(true);

  useEffect(() => {
    if (reducedMotion) {
      setActive(true);
      setCount(total);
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
  }, [text, total, triggerOnView, reducedMotion]);

  useEffect(() => {
    if (reducedMotion) {
      setCount(total);
      setDone(true);
      return;
    }
    if (!active || playKey === 0) return;

    setCount(0);
    setDone(false);

    // One cadence across public pages, dialogs and admin tabs: 26 ms per grapheme.
    const stepMs = 26;
    let intervalId: number | null = null;
    const startTimer = window.setTimeout(() => {
      const startedAt = window.performance.now();
      intervalId = window.setInterval(() => {
        const current = Math.min(total, Math.floor((window.performance.now() - startedAt) / stepMs));
        setCount(current);
        if (current >= total) {
          if (intervalId) window.clearInterval(intervalId);
          setDone(true);
        }
      }, Math.max(stepMs, 32));
    }, delayMs);

    return () => {
      window.clearTimeout(startTimer);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [active, playKey, text, total, delayMs, reducedMotion]);

  const visibleText = count >= total ? text : graphemes.slice(0, count).join("");

  return (
    <span ref={containerRef} className={cn("inline-grid align-baseline", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" data-nosnippet="" className="skm-typewriter-ghost invisible col-start-1 row-start-1 select-none">
        {text}
      </span>
      <span aria-hidden="true" data-nosnippet="" className="skm-typewriter-live col-start-1 row-start-1">
        {visibleText}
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
