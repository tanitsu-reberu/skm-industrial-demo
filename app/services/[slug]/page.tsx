import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { websitePreview } from "@/lib/social-preview";
import { notFound } from "next/navigation";
import { ArrowUpRight, CheckCircle2, Clock3 } from "lucide-react";
import { AnimatedSection } from "@/components/animated-section";
import { FaqSection } from "@/components/faq-section";
import { TypewriterText } from "@/components/typewriter-text";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { CheckoutLauncher } from "@/components/checkout-launcher";
import { JsonLd } from "@/components/json-ld";
import { PageTransition } from "@/components/page-transition";
import { Badge } from "@/components/ui/badge";
import { services } from "@/lib/services";
import { getPublicServices, getPublicServiceBySlug } from "@/lib/services-db";
import { breadcrumbJsonLd, serviceJsonLd } from "@/lib/structured-data";
import { formatMoney } from "@/lib/utils";
import { serviceSeo } from "@/lib/seo";
import { serviceGuide } from "@/lib/service-guides";
import { serviceContent } from "@/lib/service-content";
import { articles } from "@/lib/articles";

function ServiceHeading({ text }: { text: string }) {
  return (
    <h2 className="font-display text-2xl font-semibold leading-tight text-white sm:text-3xl">
      <TypewriterText text={text} delayMs={90} triggerOnView />
    </h2>
  );
}

export const dynamicParams = true;
export const revalidate = 300;

export function generateStaticParams() {
  return services.map((service) => ({ slug: service.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const service = await getPublicServiceBySlug(slug);
  if (!service) {
    return {
      title: "Услуга вентиляции и холодоснабжения | СКМ",
      description: "Монтаж, обслуживание и ремонт систем вентиляции, чиллеров, фанкойлов и холодоснабжения.",
      robots: {
        index: false,
        follow: false,
      },
    };
  }

  const { title, description, keywords, canonical } = serviceSeo(service);

  return {
    title,
    description,
    keywords,
    alternates: {
      canonical,
    },
    openGraph: {
      ...websitePreview,
      title,
      description,
      url: `/services/${service.slug}`,
      images: [
        {
          url: service.image,
          alt: `${service.title} - СКМ`,
        },
      ],
    },
  };
}

export default async function ServiceDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const service = await getPublicServiceBySlug(slug);
  if (!service) notFound();
  const guide = serviceGuide(service);
  const content = serviceContent(service.slug);
  const usefulArticles = articles.filter(article => article.serviceSlugs.includes(slug));
  const preferred = guide.brief?.related ?? [];
  const rank = (item: { slug: string; category: string }) => {
    const index = preferred.indexOf(item.slug);
    return index >= 0 ? index : preferred.length + Number(item.category !== service.category);
  };
  const related = (await getPublicServices()).filter(item => item.slug !== slug)
    .sort((a, b) => rank(a) - rank(b)).slice(0, 3);

  const breadcrumbItems = [
    { label: "Главная", href: "/" },
    { label: "Услуги", href: "/services" },
    { label: service.title },
  ];

  return (
    <PageTransition>
      <JsonLd data={serviceJsonLd(service)} />
      <JsonLd data={breadcrumbJsonLd(breadcrumbItems)} />
      <main className="section-shell py-10 [overflow-wrap:anywhere] md:py-14 lg:py-16">
        <div className="skm-stagger-block" style={{ animationDelay: "0ms" }}>
          <Breadcrumbs items={breadcrumbItems} />
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
          <div className="skm-stagger-block group relative aspect-[16/11] overflow-hidden rounded-lg border border-border bg-card transition-colors duration-200 hover:border-primary/40" style={{ animationDelay: "70ms" }}>
            <Image
              src={service.image}
              alt={`${service.title} - услуга СКМ`}
              fill
              priority
              fetchPriority="high"
              className="smooth-media object-cover"
              sizes="(max-width: 1023px) calc(100vw - 3rem), (max-width: 1280px) 52vw, 650px"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent" />
            <Badge className="absolute left-5 top-5 border-primary/40 bg-black/55 text-white backdrop-blur">{service.category}</Badge>
          </div>

          <aside className="skm-stagger-block [container-type:inline-size] min-w-0 rounded-lg border border-border bg-card p-5 sm:p-6" style={{ animationDelay: "135ms" }}>
            <h1 className="font-display text-[clamp(1.375rem,10cqi,1.875rem)] font-semibold leading-tight text-white [overflow-wrap:anywhere] sm:text-[clamp(1.875rem,10cqi,3rem)]">
              <TypewriterText text={service.title} delayMs={40} />
            </h1>
            <p className="skm-stagger-block mt-5 text-base leading-8 text-muted" style={{ animationDelay: "195ms" }}>{service.description}</p>
            <p className="skm-stagger-block mt-3 text-sm leading-7 text-muted" style={{ animationDelay: "245ms" }}>Работаем в Москве и Московской области. Состав работ и окончательную стоимость согласуем после уточнения задачи и состояния оборудования.</p>
            <div className="skm-stagger-block mt-6 grid gap-3 sm:grid-cols-2" style={{ animationDelay: "295ms" }}>
              <div className="smooth-card rounded-md border border-border bg-surface p-4">
                <p className="text-sm text-muted">Стоимость</p>
                <p className="mt-1 font-display text-2xl font-semibold text-white">от {formatMoney(service.price)}</p>
                {service.priceUnit && <p className="mt-1 text-sm text-muted">{service.priceUnit}</p>}
              </div>
              <div className="smooth-card rounded-md border border-border bg-surface p-4">
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Clock3 className="h-4 w-4 text-primary" />
                  Срок
                </p>
                <p className="mt-1 font-display text-2xl font-semibold text-white">{service.estimatedDuration}</p>
              </div>
            </div>
            <div className="skm-stagger-block mt-6" style={{ animationDelay: "345ms" }}>
              <CheckoutLauncher service={{ title: service.title }} action={guide.brief?.cta} />
            </div>
          </aside>
        </div>

        {service.gallery.length > 0 ? (
          <AnimatedSection className="mt-10 !py-0" ariaLabel="Фотографии работ">
            <ServiceHeading text="Фотографии работ" />
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {service.gallery.map((photo, index) => (
                <div key={photo} className="smooth-card group relative aspect-[16/11] overflow-hidden rounded-lg border border-border bg-card">
                  <Image
                    src={photo}
                    alt={`${service.title} — фото работы ${index + 1}`}
                    fill
                    loading="lazy"
                    className="smooth-media object-cover"
                    sizes="(max-width: 639px) 100vw, (max-width: 1023px) 50vw, 33vw"
                  />
                </div>
              ))}
            </div>
          </AnimatedSection>
        ) : null}

        <AnimatedSection className="mt-10 !py-0">
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6 md:p-7">
            <ServiceHeading text="Что входит" />
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {service.included.map((item) => (
                <div key={item} className="group flex items-center gap-3 rounded-md border border-border bg-surface p-4 transition-[border-color,background-color,transform] duration-200 ease-premium hover:-translate-y-0.5 hover:border-primary/45 hover:bg-surface/90">
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-primary transition-transform duration-200 ease-premium group-hover:scale-110" />
                  <span className="text-sm text-white">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </AnimatedSection>
        <AnimatedSection className="mt-10 !py-0" ariaLabel="Планирование работ">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
              <ServiceHeading text="Когда нужна эта услуга" />
              <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-7 text-muted">
                {guide.situations.map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
              <ServiceHeading text="От чего зависит стоимость" />
              <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-7 text-muted">
                {guide.costFactors.map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-card p-5 sm:p-6 md:col-span-2">
              <ServiceHeading text="Что подготовить перед обращением" />
              <p className="mt-4 text-base leading-8 text-muted">{guide.prepare}</p>
              <p className="mt-3 text-base leading-8 text-muted">Необязательно знать все технические параметры: укажите, что известно, и опишите задачу. <Link href="/contacts" className="focus-ring text-white underline underline-offset-4">Контакты и реквизиты СКМ</Link>.</p>
            </div>
          </div>
        </AnimatedSection>
        {guide.brief && (
          <AnimatedSection className="mt-10 !py-0" ariaLabel={guide.brief.heading}>
            <ServiceHeading text={guide.brief.heading} />
            <dl className="mt-5 grid gap-4 md:grid-cols-3">
              {guide.brief.rows.map(([label, explanation]) => (
                <div key={label} className="min-w-0 rounded-lg border border-border bg-card p-5 sm:p-6">
                  <dt className="font-display text-lg font-semibold leading-7 text-white">{label}</dt>
                  <dd className="mt-2 text-base leading-7 text-muted">{explanation}</dd>
                </div>
              ))}
            </dl>
          </AnimatedSection>
        )}
        <AnimatedSection className="mt-10 !py-0" ariaLabel="Выполнение и приёмка работ">
          <div className="grid gap-5 md:grid-cols-2">
            <div className="rounded-lg border border-border bg-card p-5 sm:p-6 md:col-span-2">
              <ServiceHeading text="Границы работ и согласование сметы" />
              <p className="mt-4 text-base leading-8 text-muted">{content.boundaries}</p>
            </div>
            <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
              <ServiceHeading text="Порядок выполнения" />
              <ol className="mt-4 list-decimal space-y-3 pl-5 text-base leading-7 text-muted">
                {content.sequence.map(item => <li key={item}>{item}</li>)}
              </ol>
            </div>
            <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
              <ServiceHeading text="Что проверить при приёмке" />
              <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-7 text-muted">
                {content.acceptance.map(item => <li key={item}>{item}</li>)}
              </ul>
            </div>
          </div>
        </AnimatedSection>
        <AnimatedSection className="mt-10 !py-0" ariaLabel="Вопросы об услуге">
          <FaqSection key={service.slug} items={guide.faq} title="Вопросы об услуге" headingId="service-questions" embedded />
        </AnimatedSection>
        {guide.brief && (
          <div className="mt-6">
            <CheckoutLauncher service={{ title: service.title }} action={guide.brief.cta} />
          </div>
        )}
        {related.length > 0 && (
          <AnimatedSection className="mt-10 !py-0" ariaLabel="Другие услуги">
            <ServiceHeading text="Другие услуги СКМ" />
            <ul className="mt-5 grid auto-rows-fr gap-4 md:grid-cols-3">
              {related.map(item => (
                <li key={item.slug} className="min-w-0">
                  <Link
                    className="focus-ring smooth-card group relative flex h-full flex-col rounded-lg border border-border bg-card p-5 sm:p-6"
                    href={`/services/${item.slug}`}
                  >
                    <span className="text-sm text-muted">{item.category}</span>
                    <h3 className="mt-3 font-display text-lg font-semibold leading-7 text-white">{item.title}</h3>
                    <span className="mt-auto flex items-center justify-between gap-3 pt-6 text-sm font-medium text-white">
                      Об услуге
                      <ArrowUpRight aria-hidden="true" className="h-5 w-5 shrink-0 text-primary transition-transform duration-200 ease-premium motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </AnimatedSection>
        )}
        {usefulArticles.length > 0 && (
          <AnimatedSection className="mt-10 !py-0" ariaLabel="Полезное по этой услуге">
            <ServiceHeading text="Полезное по этой услуге" />
            <ul className="mt-5 grid auto-rows-fr gap-4 md:grid-cols-2">
              {usefulArticles.map(article => (
                <li key={article.slug} className="min-w-0">
                  <a href={`/polezno/${article.slug}`}
                    className="focus-ring smooth-card group relative flex h-full flex-col rounded-lg border border-border bg-card p-5 sm:p-6">
                    <span className="text-sm text-muted">Практический материал</span>
                    <h3 className="mt-3 font-display text-lg font-semibold leading-7 text-white">{article.title}</h3>
                    <p className="mt-3 text-base leading-7 text-muted">{article.description}</p>
                    <span className="mt-auto flex items-center justify-between gap-3 pt-6 text-sm font-medium text-white">
                      Читать материал
                      <ArrowUpRight aria-hidden="true" className="h-5 w-5 shrink-0 text-primary transition-transform duration-200 ease-premium motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:translate-x-0.5" />
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </AnimatedSection>
        )}
      </main>
    </PageTransition>
  );
}
