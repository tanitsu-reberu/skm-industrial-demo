"use client";

import { Home, Menu, Phone, Wrench, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/components/use-reduced-motion";

const mobileNav = [
  { href: "/", label: "Главная", icon: Home },
  { href: "/services", label: "Услуги", icon: Wrench },
  { href: "/contacts", label: "Контакты", icon: Phone },
];

export function MobileMenu() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const reducedMotion = useReducedMotion();
  const panelRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      let enterFrame: number | undefined;
      const frame = window.requestAnimationFrame(() => {
        enterFrame = window.requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        window.cancelAnimationFrame(frame);
        if (enterFrame !== undefined) window.cancelAnimationFrame(enterFrame);
      };
    }

    setVisible(false);
    const timer = window.setTimeout(() => setMounted(false), reducedMotion ? 0 : 260);
    return () => window.clearTimeout(timer);
  }, [open, reducedMotion]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  useEffect(() => {
    if (!open || !mounted) return;
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.style.overflow = "hidden";
    const frameId = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;
      const focusable = Array.from(panelRef.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
      if (focusable.length === 0) return;
      if (event.shiftKey && (document.activeElement === focusable[0] || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && (document.activeElement === focusable[focusable.length - 1] || !panelRef.current.contains(document.activeElement))) {
        event.preventDefault();
        focusable[0].focus();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frameId);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [open, mounted]);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="shrink-0 md:hidden"
        aria-label="Открыть меню"
        aria-expanded={open}
        aria-controls="mobile-navigation"
        onClick={() => setOpen(true)}
      >
        <Menu className="h-5 w-5" />
      </Button>
      {mounted ? createPortal(
        <div inert={!open} aria-hidden={!open} className={cn("fixed inset-0 z-[70] md:hidden", !open && "pointer-events-none")}>
          <button
            type="button"
            className={cn(
              "absolute inset-0 cursor-default bg-black/75 backdrop-blur-sm transition-opacity duration-250 ease-premium",
              visible ? "opacity-100" : "opacity-0",
            )}
            aria-label="Закрыть меню"
            tabIndex={-1}
            onClick={() => setOpen(false)}
          />
          <aside
            ref={panelRef}
            id="mobile-navigation"
            role="dialog"
            aria-modal={open ? true : undefined}
            aria-labelledby="mobile-navigation-title"
            className={cn(
              "mobile-menu-panel absolute inset-y-0 right-0 flex w-[min(88vw,360px)] flex-col overflow-y-auto border-l border-border bg-[#0A0A0A] shadow-2xl transition-transform duration-250 ease-premium",
              visible ? "translate-x-0" : "translate-x-full",
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 id="mobile-navigation-title" className="font-display text-xl font-semibold text-white">Навигация</h2>
              <Button ref={closeButtonRef} type="button" variant="ghost" size="icon" aria-label="Закрыть меню" onClick={() => setOpen(false)}>
                <X className="h-5 w-5" />
              </Button>
            </div>
            <nav className="mt-8 grid gap-2">
              {mobileNav.map((item, index) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch
                    onClick={() => setOpen(false)}
                    style={{ transitionDelay: visible ? `${index * 35}ms` : "0ms" }}
                    className={cn(
                      "focus-ring smooth-button flex min-h-14 items-center gap-3 rounded-md border px-4 text-base font-semibold transition-[transform,opacity,background-color,border-color,color] duration-250 ease-premium",
                      visible ? "translate-x-0 opacity-100" : "translate-x-3 opacity-0",
                      active ? "border-primary bg-primary text-white shadow-red" : "border-border bg-card text-muted hover:border-primary/60 hover:text-white",
                    )}
                  >
                    <Icon className="h-5 w-5 shrink-0" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </aside>
        </div>,
        document.body,
      ) : null}
    </>
  );
}
