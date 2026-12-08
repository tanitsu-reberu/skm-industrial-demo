"use client";

import Image from "next/image";
import Link from "next/link";
import { SnowCap } from "@/components/winter-details";
import { ArrowRight, Search } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContactDialog } from "@/components/contact-dialog";
import { serviceCategories, services as staticServices, type Service } from "@/lib/services";
import { siteConfig } from "@/lib/site-config";
import { cn, formatMoney } from "@/lib/utils";

type TabPill = { left: number; top: number; width: number; height: number } | null;

export function ServiceFilter({ services = staticServices }: { services?: Service[] }) {
  const [active, setActive] = useState<(typeof serviceCategories)[number]>("Все");
  const [query, setQuery] = useState("");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<TabPill>(null);

  const measurePill = useCallback(() => {
    const button = buttonRefs.current[active];
    if (!button) return;
    setPill({
      left: button.offsetLeft,
      top: button.offsetTop,
      width: button.offsetWidth,
      height: button.offsetHeight,
    });
  }, [active]);

  useLayoutEffect(() => {
    measurePill();
  }, [measurePill]);

  useEffect(() => {
    window.addEventListener("resize", measurePill);
    return () => window.removeEventListener("resize", measurePill);
  }, [measurePill]);

  const filtered = useMemo(() => {
    const byCategory = active === "Все" ? services : services.filter((service) => service.category === active);
    const normalized = query.trim().toLowerCase();
    if (!normalized) return byCategory;

    return byCategory.filter((service) =>
      [service.title, service.shortDescription, service.category].some((field) =>
        field.toLowerCase().includes(normalized),
      ),
    );
  }, [active, query, services]);

  return (
    <div className="space-y-8">
      <div className="group relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted transition-colors duration-150 group-focus-within:text-primary" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Поиск по услугам: вентиляция, чиллеры, фанкойлы…"
          aria-label="Поиск по услугам"
          className="focus-ring smooth-input h-12 w-full rounded-md border border-border bg-card pl-12 pr-4 text-base text-white placeholder:text-muted hover:border-[#3f3f46] focus:border-primary/60"
        />
      </div>

      <div ref={tabsRef} className="relative grid gap-2 sm:flex sm:flex-wrap">
        {pill ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-0 hidden rounded-md border border-primary bg-primary shadow-red transition-[transform,width,height] duration-500 ease-glide sm:block"
            style={{
              width: `${pill.width}px`,
              height: `${pill.height}px`,
              transform: `translate3d(${pill.left}px, ${pill.top}px, 0)`,
            }}
          />
        ) : null}
        {serviceCategories.map((category) => {
          const isActive = active === category;
          return (
            <button
              key={category}
              ref={(node) => {
                buttonRefs.current[category] = node;
              }}
              type="button"
              onClick={() => setActive(category)}
              aria-pressed={isActive}
              className={cn(
                "focus-ring smooth-tab relative z-10 min-h-12 rounded-md border px-4 py-2.5 text-left text-sm font-medium leading-6 md:px-5 md:text-base",
                "sm:text-center",
                isActive
                  ? pill
                    ? "border-primary bg-primary text-white shadow-red sm:border-transparent sm:bg-transparent sm:shadow-none"
                    : "border-primary bg-primary text-white shadow-red"
                  : "border-border bg-card text-muted hover:border-primary/60 hover:text-white",
              )}
            >
              {category}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="catalog-stagger-item rounded-lg border border-border bg-card p-8 text-center">
          <p className="text-base text-muted">
            {"По запросу "}
            <span className="font-semibold text-white">{query}</span>
            {" ничего не найдено. Попробуйте другое слово или "}
            <a href={siteConfig.phoneHref} className="font-semibold text-primary underline-offset-4 hover:underline">
              позвоните нам
            </a>
            {" — подскажем."}
          </p>
        </div>
      ) : null}

      <div key={active} className="grid auto-rows-fr gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
          {filtered.map((service, index) => {
            const isSelected = selectedSlug === service.slug;
            return (
              <article
                key={service.slug}
                data-snow-surface="card"
                data-selected={isSelected ? "true" : "false"}
                style={{ animationDelay: `${Math.min(index, 5) * 65}ms` }}
                className="smooth-card catalog-stagger-item group relative flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card"
              >
                <SnowCap />
                <Link
                  href={`/services/${service.slug}`}
                  prefetch={false}
                  onClick={() => setSelectedSlug(service.slug)}
                  className="focus-ring relative block aspect-[16/10] shrink-0 overflow-hidden bg-surface"
                >
                  <Image
                    src={service.image}
                    alt={`${service.title} - услуга СКМ`}
                    fill
                    priority={index === 0}
                    fetchPriority={index === 0 ? "high" : undefined}
                    loading={index === 0 ? undefined : "lazy"}
                    className="smooth-media object-cover opacity-90 group-hover:opacity-100"
                    sizes="(max-width: 767px) 100vw, (max-width: 1279px) 50vw, 33vw"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
                  <Badge className="absolute left-4 top-4 max-w-[calc(100%-2rem)] truncate border-primary/40 bg-black/75 text-white transition-colors duration-250 group-hover:border-primary/70">
                    {service.category}
                  </Badge>
                </Link>

                <div className="flex flex-1 flex-col p-5 md:p-6">
                  <Link
                    href={`/services/${service.slug}`}
                    prefetch={false}
                    onClick={() => setSelectedSlug(service.slug)}
                    className="focus-ring rounded-sm"
                  >
                    <h2 className="catalog-card-title font-display text-lg font-semibold text-white transition-colors duration-250 group-hover:text-white md:text-xl">
                      {service.title}
                    </h2>
                  </Link>
                  <p className="catalog-card-description mt-3 flex-1 text-base text-muted">{service.shortDescription}</p>

                  <div className="mt-auto shrink-0 space-y-4 pt-4">
                    <div className="flex flex-col gap-1 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
                      <span className="text-sm leading-6 text-muted md:text-base">{service.estimatedDuration}</span>
                      <span className="font-display text-lg font-semibold text-white md:text-xl">
                        от {formatMoney(service.price)}
                      </span>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Button asChild variant="secondary" className="w-full">
                        <Link href={`/services/${service.slug}`} prefetch={false} onClick={() => setSelectedSlug(service.slug)}>
                          Подробнее
                          <ArrowRight className="btn-arrow h-4 w-4" aria-hidden="true" />
                        </Link>
                      </Button>
                      <ContactDialog serviceTitle={service.title}>
                        <Button className="w-full" onClick={() => setSelectedSlug(service.slug)}>Связаться</Button>
                      </ContactDialog>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
      </div>

    </div>
  );
}
