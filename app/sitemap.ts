import type { MetadataRoute } from "next";
import { getPublicServices } from "@/lib/services-db";
import { articles } from "@/lib/articles";
import { latestValidModifiedAt, serviceContentModifiedAt } from "@/lib/service-content";

export const dynamic = "force-dynamic";

function siteUrl() {
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://service-skm.ru";
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = siteUrl();

  // A database outage must be an HTTP failure, never a successful truncated map.
  // An intentionally empty catalogue still returns the base public pages.
  const services = await getPublicServices();
  // Editorial dates, never the request time. The index lists all articles,
  // while the home page features only guides with a downloadable template.
  const issueDates = articles.map((article) => article.modified ?? article.published);
  const templateDates = articles.filter((article) => article.download).map((article) => article.published);
  const officeUpdate = "2026-12-29";

  return [
    {
      url: baseUrl,
      lastModified: latestValidModifiedAt("2026-12-29", ...templateDates),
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
      lastModified: new Date(officeUpdate),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    { url: `${baseUrl}/polezno`, lastModified: latestValidModifiedAt(...issueDates), changeFrequency: "monthly", priority: 0.6 },
    ...articles.map(article => ({ url: `${baseUrl}/polezno/${article.slug}`, lastModified: new Date(article.modified ?? article.published), changeFrequency: "monthly" as const, priority: 0.6 })),
    {
      url: `${baseUrl}/politika`,
      changeFrequency: "yearly",
      priority: 0.3,
    },
    ...services.map((service) => {
      const lastModified = latestValidModifiedAt(service.updatedAt, serviceContentModifiedAt(service.slug));
      return {
        url: `${baseUrl}/services/${service.slug}`,
        ...(lastModified ? { lastModified } : {}),
        changeFrequency: "monthly" as const,
        priority: 0.75,
      };
    }),
  ];
}
