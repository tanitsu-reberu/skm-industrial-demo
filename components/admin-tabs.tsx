"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Inbox, ShieldCheck, Snowflake, Wrench } from "lucide-react";

type TabKey = "requests" | "services" | "appearance" | "security";

type TabDefinition = {
  key: TabKey;
  label: string;
  icon: typeof Inbox;
  content: ReactNode;
  count?: number;
};

export function AdminTabs({
  requests,
  services,
  appearance,
  security,
  newCount,
  serviceCount,
}: {
  requests: ReactNode;
  services: ReactNode;
  appearance: ReactNode;
  security: ReactNode;
  newCount: number;
  serviceCount: number;
}) {
  const [active, setActive] = useState<TabKey>("requests");
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const id = useId().replaceAll(":", "");
  const tabs: TabDefinition[] = [
    { key: "requests", label: "Заявки", icon: Inbox, content: requests, count: newCount },
    { key: "services", label: "Услуги", icon: Wrench, content: services, count: serviceCount },
    { key: "appearance", label: "Новый год и режим работ", icon: Snowflake, content: appearance },
    { key: "security", label: "Безопасность", icon: ShieldCheck, content: security },
  ];

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    setActive(tabs[next].key);
    tabsRef.current[next]?.focus();
  };

  return (
    <div>
      <div
        role="tablist"
        aria-label="Разделы админ-панели"
        className="flex gap-1.5 overflow-x-auto rounded-lg border border-border bg-card p-1.5"
      >
        {tabs.map((tab, index) => {
          const selected = active === tab.key;
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              ref={(element) => { tabsRef.current[index] = element; }}
              type="button"
              role="tab"
              id={`${id}-tab-${tab.key}`}
              aria-selected={selected}
              aria-controls={`${id}-panel-${tab.key}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.key)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={
                selected
                  ? "focus-ring smooth-tab relative flex min-h-11 shrink-0 items-center gap-2 rounded-md bg-primary px-3.5 text-sm font-semibold text-white shadow-red"
                  : "focus-ring smooth-tab relative flex min-h-11 shrink-0 items-center gap-2 rounded-md px-3.5 text-sm font-semibold text-muted transition-[background-color,color,transform] duration-200 hover:bg-surface hover:text-white active:scale-[0.98]"
              }
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span className="whitespace-nowrap">{tab.label}</span>
              {tab.count !== undefined ? (
                <span className={selected ? "rounded bg-black/20 px-2 py-0.5 text-xs text-white" : "rounded bg-surface px-2 py-0.5 text-xs text-muted"}>
                  {tab.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {tabs.map((tab) => (
        <div
          key={tab.key}
          role="tabpanel"
          id={`${id}-panel-${tab.key}`}
          aria-labelledby={`${id}-tab-${tab.key}`}
          hidden={active !== tab.key}
          tabIndex={0}
          className={active === tab.key ? "admin-tab-panel mt-6 outline-none" : "mt-6 outline-none"}
        >
          {tab.content}
        </div>
      ))}
    </div>
  );
}
