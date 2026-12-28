import type { Service } from "@/lib/services";

// Explicit public fields only. An AdminService has additional editorial data
// at runtime, even when TypeScript sees it as a Service.
export function popularCard({ slug, title, category, shortDescription, price }: Service) {
  return { slug, title, category, shortDescription, price };
}

export function catalogCard(service: Service) {
  const { image, estimatedDuration, included } = service;
  return { ...popularCard(service), image, estimatedDuration, included };
}

export type PopularCard = ReturnType<typeof popularCard>;
export type CatalogCard = ReturnType<typeof catalogCard>;
