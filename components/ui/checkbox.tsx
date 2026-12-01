"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export type CheckboxProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">;

export const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, ...props }, ref) => {
    return (
      <span className={cn("relative inline-flex h-5 w-5 shrink-0 items-center justify-center", className)}>
        <input
          ref={ref}
          type="checkbox"
          className="peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          {...props}
        />
        <span
          aria-hidden="true"
          className="skm-checkbox-ripple pointer-events-none absolute inset-0 rounded-[5px] border-2 border-primary/80 opacity-0"
        />
        <span
          aria-hidden="true"
          className={cn(
            "skm-checkbox-box pointer-events-none grid h-5 w-5 place-items-center rounded-[4px] border border-border bg-background",
            "peer-hover:border-primary/70",
            "peer-active:scale-90",
            "peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-background",
            "peer-checked:border-primary peer-checked:bg-primary peer-checked:shadow-[0_0_16px_rgba(227,6,19,0.42)]",
            "peer-disabled:opacity-50",
          )}
        >
          <svg
            viewBox="0 0 16 16"
            fill="none"
            className="h-3.5 w-3.5 text-white"
            aria-hidden="true"
          >
            <path
              d="M3.5 8.5L6.5 11.5L12.5 4.5"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="skm-checkbox-check"
            />
          </svg>
        </span>
      </span>
    );
  },
);
Checkbox.displayName = "Checkbox";
