import type { MetadataRoute } from "next";
import { getPublicServices } from "@/lib/services-db";

export const dynamic = "force-dynamic";

function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://service-skm.ru";
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = siteUrl();

  // Услуги берём из БД; при сбое не подставляем статический каталог,
  // чтобы скрытые или удалённые услуги не попадали в sitemap.
  let services: Array<{ slug: string; updatedAt: string }> = [];
  try {
    services = await getPublicServices();
  } catch {
    services = [];
  }

  return [
    {
      url: baseUrl,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/services`,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/contacts`,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${baseUrl}/politika`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    ...services.map((service) => ({
      url: `${baseUrl}/services/${service.slug}`,
      ...(service.updatedAt && Number.isFinite(Date.parse(service.updatedAt)) ? { lastModified: new Date(service.updatedAt) } : {}),
      changeFrequency: "monthly" as const,
      priority: 0.75,
    })),
  ];
}
