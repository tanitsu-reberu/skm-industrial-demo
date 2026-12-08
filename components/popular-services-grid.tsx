"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Service } from "@/lib/services";
import { formatMoney } from "@/lib/utils";
import { SnowCap } from "@/components/winter-details";

export function PopularServicesGrid({ services }: { services: Service[] }) {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  return (
    <div className="grid auto-rows-fr gap-4 md:grid-cols-2 md:gap-5 lg:grid-cols-3">
      {services.map((service) => {
        const isSelected = selectedSlug === service.slug;

        return (
          <Link
            key={service.slug}
            href={`/services/${service.slug}`}
            prefetch={false}
            data-selected={isSelected ? "true" : "false"}
            data-snow-surface="card"
            onClick={() => setSelectedSlug(service.slug)}
            className="focus-ring smooth-card group relative flex h-full flex-col overflow-hidden rounded-lg border border-border bg-card"
          >
            <SnowCap />
            <CardHeader className="flex-1">
              <Badge className="transition-colors duration-250 group-hover:border-primary/50">
                {service.category}
              </Badge>
              <CardTitle className="mt-4 line-clamp-2">{service.title}</CardTitle>
              <CardDescription className="line-clamp-3">{service.shortDescription}</CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex shrink-0 flex-col gap-3 border-t border-border py-4 sm:flex-row sm:items-center sm:justify-between md:py-5">
              <span className="font-display text-lg font-semibold text-white md:text-xl">
                от {formatMoney(service.price)}
              </span>
              <span className={buttonVariants({ variant: "secondary", className: "w-full shrink-0 sm:w-auto" })}>
                  Подробнее
                  <ArrowRight className="btn-arrow h-4 w-4" aria-hidden="true" />
              </span>
            </CardContent>
          </Link>
        );
      })}
    </div>
  );
}
