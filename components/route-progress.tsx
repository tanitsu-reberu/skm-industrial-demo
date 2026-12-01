"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

export function RouteProgress() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<"idle" | "loading" | "finishing">("idle");
  const phaseRef = useRef<"idle" | "loading" | "finishing">("idle");
  const showTimerRef = useRef<number | null>(null);
  const doneTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);

  const updatePhase = (next: "idle" | "loading" | "finishing") => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => {
    if (showTimerRef.current) window.clearTimeout(showTimerRef.current);
    if (safetyTimerRef.current) window.clearTimeout(safetyTimerRef.current);

    if (phaseRef.current === "loading") {
      updatePhase("finishing");
      doneTimerRef.current = window.setTimeout(() => updatePhase("idle"), 240);
    } else if (phaseRef.current !== "idle") {
      updatePhase("idle");
    }

    return () => {
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
    };
  }, [pathname]);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;

      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//")) return;
      const url = new URL(href, window.location.origin);
      if (url.pathname === window.location.pathname) return;

      if (showTimerRef.current) window.clearTimeout(showTimerRef.current);
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
      if (safetyTimerRef.current) window.clearTimeout(safetyTimerRef.current);

      showTimerRef.current = window.setTimeout(() => updatePhase("loading"), 70);
      safetyTimerRef.current = window.setTimeout(() => updatePhase("idle"), 6000);
    }

    // Capture before Next Link prevents the native click to start client navigation.
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      if (showTimerRef.current) window.clearTimeout(showTimerRef.current);
      if (doneTimerRef.current) window.clearTimeout(doneTimerRef.current);
      if (safetyTimerRef.current) window.clearTimeout(safetyTimerRef.current);
    };
  }, []);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left bg-gradient-to-r from-primary via-[#ff3b47] to-primary transition-[transform,opacity] duration-300 ease-premium",
        phase === "idle" && "scale-x-0 opacity-0",
        phase === "loading" && "scale-x-[0.72] opacity-100",
        phase === "finishing" && "scale-x-100 opacity-0 duration-200",
      )}
    />
  );
}
