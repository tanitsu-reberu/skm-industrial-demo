"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Phone, RotateCcw, Search, SearchX, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContactDialog } from "@/components/contact-dialog";
import { indexCatalog, searchCatalog, type CatalogFilter } from "@/lib/catalog-search";
import type { CatalogCard } from "@/lib/service-cards";
import { siteConfig } from "@/lib/site-config";
import { cn, formatMoney } from "@/lib/utils";

type Props = {
  services: CatalogCard[];
  categories: readonly CatalogFilter[];
};

type Filters = { active: CatalogFilter; query: string };
const initial: Filters = { active: "Все", query: "" };

// Next can replace the entry object while retaining the same history key.
// Keep only the last few filtered visits in memory, never in URLs or storage.
const visits = new Map<string, Filters>();
function visitKey() {
  if (typeof window === "undefined") return;
  const { navigation } = window as Window & { navigation?: { currentEntry: NavigationHistoryEntry | null } };
  return navigation?.currentEntry?.key;
}

export function ServiceFilter({ services, categories }: Props) {
  const [{ active, query }, setFilters] = useState<Filters>(() => {
    const key = visitKey();
    return key ? visits.get(key) ?? initial : initial;
  });
  const inputRef = useRef<HTMLInputElement>(null);
  const allRef = useRef<HTMLButtonElement>(null);
  const firstResult = useRef<HTMLAnchorElement>(null);
  const recovery = useRef<HTMLButtonElement>(null);
  const index = useMemo(() => indexCatalog(services), [services]);
  const { cards, totalMatches } = searchCatalog(index, active, query);
  const isFiltered = active !== "Все" || query.length > 0;
  const outsideCategory = cards.length === 0 && totalMatches > 0;

  function update(filters: Filters) {
    const key = visitKey();
    if (key) {
      visits.delete(key);
      if (filters.query || filters.active !== "Все") visits.set(key, filters);
      if (visits.size > 8) visits.delete(visits.keys().next().value!);
    }
    setFilters(filters);
  }

  function clearSearch() {
    update({ active, query: "" });
    inputRef.current?.focus();
  }

  function showAll(keepQuery = false) {
    update(keepQuery ? { active: "Все", query } : initial);
    allRef.current?.focus();
  }

  return (
    <div>
      <div role="search" aria-label="Каталог услуг" className="catalog-tools">
        <div data-snow-surface="control" className="catalog-search group relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted transition-colors duration-150 group-focus-within:text-red-400" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(event) => update({ active, query: event.target.value })}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape" && query) {
                event.preventDefault();
                clearSearch();
              } else if (event.key === "Enter") {
                event.preventDefault();
                const target = firstResult.current ?? recovery.current;
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: firstResult.current ? "start" : "center", behavior: "instant" });
              }
            }}
            placeholder="Найти услугу"
            aria-label="Поиск по услугам"
            className="focus-ring smooth-input h-12 w-full scroll-mt-28 rounded-md border border-border bg-card px-12 text-base text-white placeholder:text-muted hover:border-[#3f3f46] focus:border-primary/60"
          />
          {query && (
            <button type="button" data-no-snow aria-label="Очистить поиск" onClick={clearSearch}
              className="focus-ring absolute right-0.5 top-0.5 grid h-11 w-11 place-items-center rounded-md text-muted transition-colors hover:bg-white/5 hover:text-white">
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div role="group" aria-label="Направления работ" className="mt-4 flex flex-wrap gap-2 sm:mt-5">
          {categories.map(category => (
            <button
              key={category}
              ref={category === "Все" ? allRef : undefined}
              type="button"
              onClick={() => update({ active: category, query })}
              aria-pressed={active === category}
              className={cn(
                "focus-ring smooth-tab min-h-11 min-w-11 flex-auto scroll-mt-28 rounded-md border px-3 py-2 text-sm font-medium leading-6 sm:min-h-12 sm:flex-none sm:px-4 md:text-base",
                active === category
                  ? "border-primary bg-primary text-white shadow-red"
                  : "border-border bg-card text-muted hover:border-primary/60 hover:text-white",
              )}
            >
              {category}
            </button>
          ))}
        </div>

        <div className="my-1 flex min-h-11 items-center justify-between gap-2 text-sm text-muted sm:my-2">
          <span role="status" aria-atomic="true" className="tabular-nums">
            Показано <strong className="font-semibold text-white">{cards.length}</strong> из {services.length}
            {outsideCategory && <span className="sr-only">. В других разделах есть совпадения.</span>}
          </span>
          {isFiltered && (
            <button type="button" data-no-snow onClick={() => showAll()} aria-label="Сбросить фильтры"
              className="focus-ring group inline-flex min-h-11 items-center gap-2 rounded-md px-2 font-medium text-white transition-colors hover:text-red-300">
              <RotateCcw className="h-4 w-4 transition-transform motion-safe:group-hover:-rotate-45" aria-hidden="true" />
              Сбросить
            </button>
          )}
        </div>
      </div>

      {cards.length === 0 && (
        <div className="catalog-stagger-item flex flex-col items-center rounded-lg border border-border bg-card px-4 py-8 text-center sm:py-12">
          <SearchX className="mb-3 h-7 w-7 text-muted" aria-hidden="true" />
          <h2 className="font-display text-xl font-semibold text-white">
            {outsideCategory ? "Есть совпадения в других разделах" : "Услуга не найдена"}
          </h2>
          <p className="mt-2 max-w-md text-sm leading-6 text-muted sm:text-base">
            {outsideCategory
              ? "Покажем подходящие услуги во всём каталоге."
              : "Попробуйте другое название или позвоните нам. Поможем подобрать услугу."}
          </p>
          <div className="mt-5 flex w-full flex-col items-stretch justify-center gap-3 sm:flex-row">
            {isFiltered && (
              <Button ref={recovery} type="button" onClick={() => showAll(outsideCategory)}>
                {outsideCategory ? "Искать во всех разделах" : "Показать все услуги"}
              </Button>
            )}
            <Button asChild variant="outline">
              <a href={siteConfig.phoneHref}><Phone className="h-4 w-4" aria-hidden="true" />{siteConfig.phone}</a>
            </Button>
          </div>
        </div>
      )}

      <div className="grid gap-5 md:grid-cols-2 md:gap-6 xl:grid-cols-3">
        {cards.map((service, index) => (
          <article
            key={service.slug}
            data-snow-surface="card"
            style={{ animationDelay: `${Math.min(index, 4) * 40}ms` }}
            className="smooth-card catalog-stagger-item group relative flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card"
          >
            <Link
              ref={index === 0 ? firstResult : undefined}
              href={`/services/${service.slug}`}
              prefetch={false}
              className="group/image focus-ring relative block aspect-[16/10] shrink-0 overflow-hidden bg-surface"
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
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent group-focus-visible/image:ring-2 group-focus-visible/image:ring-inset group-focus-visible/image:ring-primary" />
              <Badge className="absolute left-4 top-4 max-w-[calc(100%-2rem)] truncate border-primary/40 bg-black/75 text-white transition-colors duration-250 group-hover:border-primary/70">
                {service.category}
              </Badge>
            </Link>

            <div className="flex flex-1 flex-col p-5 md:p-6">
              <Link
                href={`/services/${service.slug}`}
                prefetch={false}
                className="focus-ring rounded-sm"
              >
                <h2 className="catalog-card-title catalog-full-title font-display text-lg font-semibold text-white transition-colors duration-250 group-hover:text-white md:text-xl">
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
                    <Link href={`/services/${service.slug}`} prefetch={false} aria-label={`Подробнее об услуге «${service.title}»`}>
                      Подробнее
                      <ArrowRight className="btn-arrow h-4 w-4" aria-hidden="true" />
                    </Link>
                  </Button>
                  <ContactDialog serviceTitle={service.title}>
                    <Button className="w-full" aria-label={`Связаться по услуге «${service.title}»`}>Связаться</Button>
                  </ContactDialog>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
