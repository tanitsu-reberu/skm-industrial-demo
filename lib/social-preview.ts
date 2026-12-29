import type { Metadata } from "next";
import { siteConfig } from "@/lib/site-config";

// Next.js replaces a route's entire openGraph object when it overrides the layout.
export const websitePreview = {
  type: "website",
  locale: "ru_RU",
  siteName: siteConfig.shortName,
} as const;

export function documentMetadata(url: string, { title, description }: { title: string; description: string }): Metadata {
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      ...websitePreview,
      url,
      title,
      description,
      images: [{ url: siteConfig.logoPath, alt: siteConfig.companyName }],
    },
  };
}
