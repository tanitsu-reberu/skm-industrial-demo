export const analyticsGoalEvent = "skm:analytics-goal";
export const analyticsGoals = ["contact_request_success", "contact_phone_click", "contact_email_click"] as const;
export type AnalyticsGoal = typeof analyticsGoals[number];

export function isAnalyticsGoal(value: unknown): value is AnalyticsGoal {
  return typeof value === "string" && (analyticsGoals as readonly string[]).includes(value);
}

// No contact values, form contents, request IDs, or URLs are accepted here.
export function announceAnalyticsGoal(goal: AnalyticsGoal) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(analyticsGoalEvent, { detail: goal }));
}

export function contactLinkGoal(href: string): AnalyticsGoal | null {
  if (/^tel:/i.test(href)) return "contact_phone_click";
  if (/^mailto:/i.test(href)) return "contact_email_click";
  return null;
}
