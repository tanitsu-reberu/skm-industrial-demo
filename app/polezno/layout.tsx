"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import "./reading.css";

export default function MaterialsLayout({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const path = usePathname();
  useEffect(() => {
    const host = root.current;
    if (!host || typeof IntersectionObserver === "undefined") return;
    const elements = host.querySelectorAll<HTMLElement>("h1.hero-stagger, p.hero-stagger, nav.hero-stagger");
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        entry.target.toggleAttribute("data-reading-away", !entry.isIntersecting);
      }
    });
    elements.forEach(el => observer.observe(el));
    return () => {
      observer.disconnect();
      elements.forEach(el => el.removeAttribute("data-reading-away"));
    };
  }, [path]);
  return <div ref={root} className="contents">{children}</div>;
}
