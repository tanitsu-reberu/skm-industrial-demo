"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const nav = [
  { href: "/", label: "Главная" },
  { href: "/services", label: "Услуги" },
  { href: "/contacts", label: "Контакты" },
];

type NavIndicator = { left: number; width: number } | null;

export function HeaderNav() {
  const pathname = usePathname();
  const linkRefs = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [indicator, setIndicator] = useState<NavIndicator>(null);

  const activeHref =
    nav.find((item) => (item.href === "/" ? pathname === "/" : pathname === item.href || pathname.startsWith(`${item.href}/`)))?.href ?? null;

  const measure = useCallback(() => {
    if (!activeHref) {
      setIndicator(null);
      return;
    }
    const el = linkRefs.current[activeHref];
    if (!el) return;
    setIndicator({ left: el.offsetLeft, width: el.offsetWidth });
  }, [activeHref]);

  useLayoutEffect(() => {
    measure();
  }, [measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  return (
    <nav aria-label="Основная навигация" className="relative hidden min-w-0 flex-1 items-center justify-center md:flex">
      <div className="relative flex items-center gap-1 rounded-lg border border-transparent p-1">
        {indicator ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-1 left-0 rounded-md bg-card/90 transition-[transform,width] duration-500 ease-glide"
            style={{
              width: `${indicator.width}px`,
              transform: `translate3d(${indicator.left}px, 0, 0)`,
            }}
          >
            <span className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-primary" />
          </span>
        ) : null}
        {nav.map((item) => {
          const active = activeHref === item.href;
          return (
            <Link
              key={item.href}
              ref={(node) => {
                linkRefs.current[item.href] = node;
              }}
              href={item.href}
              data-no-snow
              prefetch
              aria-current={active ? "page" : undefined}
              className={cn(
                "focus-ring skm-nav-link relative z-10 inline-flex h-10 shrink-0 items-center justify-center rounded-md px-4 text-sm font-semibold transition-colors duration-250 ease-premium active:scale-[0.97] xl:px-5",
                active ? "text-white" : "text-muted hover:text-white",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
