"use client";

import { usePathname } from "next/navigation";
import { analyticsPath, analyticsSettingsEvent } from "@/lib/analytics-policy";
import { privacyPolicyPath } from "@/lib/privacy-policy";

export function CookieSettingsLink() {
  const pathname = usePathname();
  if (!analyticsPath(pathname)) return null;
  return (
    <a href={privacyPolicyPath} className="focus-ring inline-flex min-h-11 items-center text-left text-muted transition hover:text-white"
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        window.dispatchEvent(new Event(analyticsSettingsEvent));
      }}>
      Настройки cookie
    </a>
  );
}
