import type { Metadata } from "next";
import { websitePreview } from "@/lib/social-preview";
import { ServiceFilter } from "@/components/service-filter";
import { PageTransition } from "@/components/page-transition";
import { TypewriterText } from "@/components/typewriter-text";
import { Badge } from "@/components/ui/badge";
import { catalogCard } from "@/lib/service-cards";
import { serviceCategories } from "@/lib/services";
import { getPublicServices } from "@/lib/services-db";

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Вентиляция, чиллеры и фанкойлы в Москве — услуги СКМ",
  description:
    "Услуги СКМ в Москве и Московской области: монтаж и обслуживание вентиляции, ремонт чиллеров и фанкойлов, чистка, диагностика и наладка холодоснабжения.",
  alternates: {
    canonical: "/services",
  },
  openGraph: {
    ...websitePreview,
    title: "Вентиляция, чиллеры и фанкойлы в Москве — услуги СКМ",
    description:
      "Монтаж вентиляции, ремонт и обслуживание чиллеров и фанкойлов в Москве и Московской области для коммерческих объектов.",
    url: "/services",
    images: [
      {
        url: "/logo.png",
        alt: "Каталог услуг СКМ по вентиляции и холодоснабжению",
      },
    ],
  },
};

export default async function ServicesPage() {
  // Keep the catalogue outside a streaming fallback so its HTML and native
  // links are available even when JavaScript is disabled.
  const services = await getPublicServices();

  return <ServicesCatalog services={services} />;
}

function ServicesCatalog({ services }: { services: Awaited<ReturnType<typeof getPublicServices>> }) {
  return (
    <PageTransition>
      <main className="section-shell py-8 md:py-16 lg:py-20">
        <div className="mb-6 max-w-3xl md:mb-10">
          <div className="skm-stagger-block" style={{ animationDelay: "0ms" }}>
            <Badge>Каталог услуг</Badge>
          </div>
          <h1
            className="skm-stagger-block mt-4 font-display text-3xl font-semibold leading-tight text-white sm:text-4xl md:text-5xl lg:text-6xl"
            style={{ animationDelay: "70ms" }}
          >
            <TypewriterText text="Вентиляция, чиллеры и фанкойлы" delayMs={100} />
          </h1>
          <p className="skm-stagger-block mt-4 text-base leading-7 text-muted md:mt-5 md:text-lg md:leading-8" style={{ animationDelay: "140ms" }}>
            Монтаж и обслуживание вентиляции, ремонт чиллеров и фанкойлов в Москве и Московской области. Выберите услугу: диагностика, чистка, наладка или модернизация инженерных систем.
          </p>
        </div>
        <div className="skm-stagger-block" style={{ animationDelay: "210ms" }}>
          <ServiceFilter services={services.map(catalogCard)} categories={serviceCategories} />
        </div>
      </main>
    </PageTransition>
  );
}
