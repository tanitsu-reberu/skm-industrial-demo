import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Clock3 } from "lucide-react";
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
  const related = (await getPublicServices()).filter(item => item.slug !== slug)
    .sort((a, b) => Number(b.category === service.category) - Number(a.category === service.category)).slice(0, 3);

  const breadcrumbItems = [
    { label: "Главная", href: "/" },
    { label: "Услуги", href: "/services" },
    { label: service.title },
  ];

  return (
    <PageTransition>
      <JsonLd data={serviceJsonLd(service)} />
      <JsonLd data={breadcrumbJsonLd(breadcrumbItems)} />
      <main className="section-shell py-10 md:py-14 lg:py-16">
        <div className="skm-stagger-block" style={{ animationDelay: "0ms" }}>
          <Breadcrumbs items={breadcrumbItems} />
        </div>

        <div className="grid gap-8 lg:grid-cols-[1.1fr_0.9fr] lg:items-start">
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

          <aside className="skm-stagger-block rounded-lg border border-border bg-card p-5 sm:p-6" style={{ animationDelay: "135ms" }}>
            <h1 className="font-display text-3xl font-semibold leading-tight text-white sm:text-5xl">
              {service.title}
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
              <CheckoutLauncher service={service} />
            </div>
          </aside>
        </div>

        {service.gallery.length > 0 ? (
          <section className="skm-stagger-block mt-10" style={{ animationDelay: "390ms" }} aria-label="Фотографии работ">
            <h2 className="font-display text-2xl font-semibold text-white">Фотографии работ</h2>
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
          </section>
        ) : null}

        <section className="skm-stagger-block mt-10 rounded-lg border border-border bg-card p-5 sm:p-6 md:p-7" style={{ animationDelay: "430ms" }}>
          <h2 className="font-display text-2xl font-semibold text-white">Что входит</h2>
          <div className="mt-5 grid gap-3 md:grid-cols-2">
            {service.included.map((item) => (
              <div key={item} className="group flex items-center gap-3 rounded-md border border-border bg-surface p-4 transition-[border-color,background-color,transform] duration-200 ease-premium hover:-translate-y-0.5 hover:border-primary/45 hover:bg-surface/90">
                <CheckCircle2 className="h-5 w-5 shrink-0 text-primary transition-transform duration-200 ease-premium group-hover:scale-110" />
                <span className="text-sm text-white">{item}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="mt-10 grid gap-5 md:grid-cols-2" aria-label="Планирование работ">
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold">Когда нужна эта услуга</h2>
            <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-7 text-muted">
              {guide.situations.map(item => <li key={item}>{item}</li>)}
            </ul>
          </div>
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold">От чего зависит стоимость</h2>
            <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-7 text-muted">
              {guide.costFactors.map(item => <li key={item}>{item}</li>)}
            </ul>
          </div>
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6 md:col-span-2">
            <h2 className="font-display text-2xl font-semibold">Что подготовить перед обращением</h2>
            <p className="mt-4 text-base leading-8 text-muted">{guide.prepare}</p>
            <p className="mt-3 text-base leading-8 text-muted">Необязательно знать все технические параметры: укажите, что известно, и опишите задачу. <Link href="/contacts" className="focus-ring text-white underline underline-offset-4">Контакты и реквизиты СКМ</Link>.</p>
          </div>
        </section>
        <section className="mt-10 grid gap-5 md:grid-cols-2" aria-label="Выполнение и приёмка работ">
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6 md:col-span-2">
            <h2 className="font-display text-2xl font-semibold">Границы работ и согласование сметы</h2>
            <p className="mt-4 text-base leading-8 text-muted">{content.boundaries}</p>
          </div>
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold">Порядок выполнения</h2>
            <ol className="mt-4 list-decimal space-y-3 pl-5 text-base leading-7 text-muted">
              {content.sequence.map(item => <li key={item}>{item}</li>)}
            </ol>
          </div>
          <div className="rounded-lg border border-border bg-card p-5 sm:p-6">
            <h2 className="font-display text-2xl font-semibold">Что проверить при приёмке</h2>
            <ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-7 text-muted">
              {content.acceptance.map(item => <li key={item}>{item}</li>)}
            </ul>
          </div>
        </section>
        <section className="mt-10" aria-labelledby="service-questions">
          <h2 id="service-questions" className="font-display text-2xl font-semibold">Вопросы об услуге</h2>
          <div className="mt-5 space-y-3">
            {guide.faq.map(item => <details key={item.question} className="rounded-lg border border-border bg-card p-5">
              <summary className="focus-ring cursor-pointer font-semibold leading-7">{item.question}</summary>
              <p className="mt-3 text-base leading-8 text-muted">{item.answer}</p>
            </details>)}
          </div>
        </section>
        {related.length > 0 && <section className="mt-10" aria-label="Другие услуги">
          <h2 className="font-display text-2xl font-semibold">Другие услуги СКМ</h2>
          <ul className="mt-4 grid gap-3 md:grid-cols-3">{related.map(item =>
            <li key={item.slug}><Link className="block rounded-lg border border-border p-4 hover:border-primary" href={`/services/${item.slug}`}>{item.title}</Link></li>
          )}</ul>
        </section>}
        {articles.some(article=>article.serviceSlugs.includes(slug))&&<section className="mt-10" aria-label="Полезное по этой услуге">
          <h2 className="font-display text-2xl font-semibold">Полезное по этой услуге</h2>
          <ul className="mt-4 space-y-3">{articles.filter(article=>article.serviceSlugs.includes(slug)).map(article=><li key={article.slug}><Link href={`/polezno/${article.slug}`} prefetch={false} className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{article.title}</Link></li>)}</ul>
        </section>}
      </main>
    </PageTransition>
  );
}
