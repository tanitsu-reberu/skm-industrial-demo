import { faqItems } from "@/lib/faq";
import { siteConfig } from "@/lib/site-config";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://service-skm.ru";

export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    "@id": `${siteUrl}/#organization`,
    name: siteConfig.companyName,
    legalName: siteConfig.legalName,
    taxID: siteConfig.inn,
    alternateName: siteConfig.shortName,
    url: siteUrl,
    logo: `${siteUrl}/logo.png`,
    image: `${siteUrl}/logo.png`,
    telephone: siteConfig.phone,
    email: siteConfig.email,
    description:
      "Монтаж, ремонт и обслуживание вентиляции, чиллеров и фанкойлов для коммерческих и промышленных объектов.",
    address: {
      "@type": "PostalAddress",
      postalCode: "129164",
      addressLocality: "Москва",
      streetAddress: "бульвар Ракетный, д. 16",
      addressCountry: "RU",
    },
    areaServed: ["Москва", "Московская область"],
    openingHoursSpecification: {
      "@type": "OpeningHoursSpecification",
      dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      opens: "00:00",
      closes: "23:59",
    },
  };
}

export function faqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqItems.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: {
        "@type": "Answer",
        text: item.answer,
      },
    })),
  };
}

export function serviceJsonLd(service: {
  slug: string;
  title: string;
  shortDescription: string;
  price: number;
  image: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "Service",
    name: service.title,
    description: service.shortDescription,
    serviceType: service.title,
    areaServed: ["Москва", "Московская область"],
    url: `${siteUrl}/services/${service.slug}`,
    image: new URL(service.image, siteUrl).href,
    provider: {
      "@id": `${siteUrl}/#organization`,
    },
    offers: {
      "@type": "Offer",
      price: service.price,
      priceCurrency: "RUB",
      url: `${siteUrl}/services/${service.slug}`,
      priceSpecification: {
        "@type": "PriceSpecification",
        minPrice: service.price,
        price: service.price,
        priceCurrency: "RUB",
      },
    },
  };
}

export function breadcrumbJsonLd(items: Array<{ label: string; href?: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.label,
      ...(item.href ? { item: `${siteUrl}${item.href}` } : {}),
    })),
  };
}
