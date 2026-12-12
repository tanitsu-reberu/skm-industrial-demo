"use client";

import { useId, useState } from "react";
import { TypewriterText } from "@/components/typewriter-text";
import { Badge } from "@/components/ui/badge";
import { faqItems } from "@/lib/faq";
import { cn } from "@/lib/utils";

type FaqSectionProps = {
  items?: readonly { question: string; answer: string }[];
  title?: string;
  embedded?: boolean;
  headingId?: string;
};

export function FaqSection({
  items = faqItems,
  title = "Отвечаем на вопросы клиентов",
  embedded = false,
  headingId,
}: FaqSectionProps = {}) {
  const baseId = useId();
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <div id={embedded ? undefined : "faq"} className={embedded ? undefined : "section-shell scroll-mt-24"}>
      <div className={embedded ? undefined : "mx-auto max-w-3xl"}>
        <div className={embedded ? undefined : "text-center"}>
          <Badge>Частые вопросы</Badge>
          <h2 id={headingId} className="mt-4 font-display text-3xl font-semibold text-white sm:text-4xl">
            <TypewriterText text={title} delayMs={90} triggerOnView />
          </h2>
        </div>
        <div className="skm-accordion-list mt-8 grid gap-3">
          {items.map((item, index) => {
            const isOpen = openIndex === index;
            const panelId = `${baseId}-panel-${index}`;
            const triggerId = `${baseId}-trigger-${index}`;

            return (
              <div
                key={item.question}
                data-open={isOpen ? "true" : "false"}
                className={cn(
                  "skm-accordion rounded-lg border bg-card transition-[border-color,background-color] duration-250 ease-premium",
                  isOpen ? "border-primary/60 bg-card" : "border-border hover:border-border/80",
                )}
              >
                <button
                  id={triggerId}
                  type="button"
                  data-snow-surface="faq"
                  aria-expanded={isOpen}
                  aria-controls={panelId}
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  className="focus-ring relative flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 rounded-lg px-5 py-4 text-left text-base font-semibold text-white transition-colors duration-150 hover:bg-surface/40"
                >
                  <span>{item.question}</span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "grid h-8 w-8 shrink-0 place-items-center rounded-md border transition-[transform,border-color,color,background-color] duration-200 ease-premium",
                      isOpen
                        ? "rotate-45 border-primary/60 bg-primary/10 text-primary"
                        : "border-border text-muted",
                    )}
                  >
                    +
                  </span>
                </button>
                <div
                  id={panelId}
                  role="region"
                  aria-labelledby={triggerId}
                  aria-hidden={!isOpen}
                  inert={!isOpen}
                  className="skm-accordion-content"
                >
                  <div className="overflow-hidden">
                    <p className="px-5 pb-5 text-base leading-7 text-muted">{item.answer}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <noscript>
          <div className="mt-8 grid gap-3">
            {items.map((item) => (
              <details key={item.question} className="rounded-lg border border-border bg-card open:border-primary/60">
                <summary className="focus-ring min-h-14 cursor-pointer rounded-lg px-5 py-4 text-base font-semibold text-white">{item.question}</summary>
                <p className="px-5 pb-5 text-base leading-7 text-muted">{item.answer}</p>
              </details>
            ))}
          </div>
        </noscript>
      </div>
    </div>
  );
}
