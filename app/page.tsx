import Link from "next/link";
import type { Metadata } from "next";
import { websitePreview } from "@/lib/social-preview";
import { ArrowRight } from "lucide-react";
import { AnimatedSection } from "@/components/animated-section";
import { ContactDialog } from "@/components/contact-dialog";
import { FaqSection } from "@/components/faq-section";
import { JsonLd } from "@/components/json-ld";
import { PageTransition } from "@/components/page-transition";
import { ParticleBackground } from "@/components/particle-background";
import { PopularServicesGrid } from "@/components/popular-services-grid";
import { TypewriterText } from "@/components/typewriter-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { advantageCards } from "@/lib/services";
import { popularCard } from "@/lib/service-cards";
import { getPublicServices } from "@/lib/services-db";
import { faqJsonLd, websiteJsonLd } from "@/lib/structured-data";
import { articles } from "@/lib/articles";


const stats = [
  ["24/7", "выезд на объект"],
  ["12", "направлений работ"],
  ["до 72 ч", "диагностика и план работ"],
];

export const revalidate = 300;

export const metadata: Metadata = {
  title: "Монтаж вентиляции и ремонт чиллеров в Москве | СКМ",
  description:
    "Монтаж и обслуживание вентиляции, ремонт чиллеров и фанкойлов в Москве и Московской области. Диагностика и сервис холодоснабжения для бизнеса. ООО «СКМ».",
  alternates: {
    canonical: "/",
  },
  openGraph: {
    ...websitePreview,
    title: "Монтаж вентиляции и ремонт чиллеров в Москве | СКМ",
    description:
      "Монтаж и обслуживание вентиляции, чиллеров, фанкойлов и систем холодоснабжения в Москве и Московской области.",
    url: "/",
    images: [
      {
        url: "/logo.png",
        alt: "СКМ - монтаж вентиляции, чиллеры и фанкойлы",
      },
    ],
  },
};

export default async function HomePage() {
  const services = await getPublicServices();

  return (
    <PageTransition>
      <main>
        <JsonLd data={websiteJsonLd()} />
        <JsonLd data={faqJsonLd()} />
        <section className="relative overflow-hidden border-b border-border">
          <ParticleBackground />
          <div className="home-hero-shell section-shell relative z-10 flex items-center py-10 sm:py-16">
            <div className="w-full min-w-0 max-w-4xl">
              <Badge className="hero-stagger mb-6 border-primary/40 bg-primary/10 text-white" style={{ animationDelay: "0ms" }}>
                Вентиляция · Чиллеры · Чистые помещения
              </Badge>
              <h1
                className="hero-stagger tablet-hero-title font-display text-[clamp(1.875rem,9.4vw,2.35rem)] font-semibold leading-[1.05] text-white [overflow-wrap:anywhere] sm:text-5xl md:text-[2.75rem] lg:text-7xl"
                style={{ animationDelay: "75ms" }}
              >
                <TypewriterText
                  text="Монтаж и обслуживание вентиляции и холодоснабжения в Москве."
                  delayMs={40}
                />
              </h1>
              <p
                className="hero-stagger mt-5 max-w-2xl text-[1.02rem] leading-8 text-muted sm:mt-6 sm:text-lg"
                style={{ animationDelay: "150ms" }}
              >
                Команда «СКМ» выполняет монтаж, ремонт, диагностику и техническое обслуживание вентиляции, чиллеров,
                фанкойлов и систем холодоснабжения для коммерческих и промышленных объектов в Москве и Московской области.
              </p>
              <div className="hero-stagger mt-7 flex flex-col gap-3 sm:mt-8 sm:flex-row" style={{ animationDelay: "225ms" }}>
                <Button asChild size="xl" className="w-full sm:w-auto">
                  <Link href="/services" prefetch>
                    Смотреть услуги
                    <ArrowRight className="btn-arrow h-5 w-5" />
                  </Link>
                </Button>
                <ContactDialog>
                  <Button variant="secondary" size="xl" className="w-full sm:w-auto">Связаться с нами</Button>
                </ContactDialog>
              </div>
              <div className="mt-8 grid gap-3 sm:mt-12 md:grid-cols-3">
                {stats.map(([value, label], index) => (
                  <div
                    key={value}
                    data-snow-surface="card"
                    style={{ animationDelay: `${290 + index * 75}ms` }}
                    className="hero-stagger hero-stat-card smooth-card rounded-lg border border-border bg-card/70 p-4"
                  >
                    <p className="font-display text-2xl font-semibold text-white">{value}</p>
                    <p className="mt-1 text-sm text-muted">{label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <AnimatedSection>
          <div className="section-shell">
            <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
              <div>
                <Badge>О компании</Badge>
                <h2 className="mt-4 font-display text-3xl font-semibold text-white sm:text-5xl">
                  <TypewriterText text="Комплексный подход к микроклимату объекта." delayMs={90} triggerOnView />
                </h2>
                <p className="mt-5 text-base leading-8 text-muted">
                  Команда «СКМ» занимается профессиональным монтажом, ремонтом и техническим обслуживанием систем
                  вентиляции и холодоснабжения. Мы работаем с приточными и вытяжными системами вентиляции,
                  чиллерами и фанкойлами различных типов на объектах разной сложности.
                </p>
                <p className="mt-4 text-base leading-8 text-muted">
                  Также обеспечиваем микроклимат в чистых помещениях: поддерживаем заданные классы чистоты,
                  контролируем параметры воздуха, обслуживаем фильтрацию, воздухораспределение и системы
                  кондиционирования для производственных и технологических зон.
                </p>
                <p className="mt-4 text-base leading-8 text-muted">
                  Наши специалисты выезжают на объект, проводят диагностику, оценивают состояние оборудования,
                  автоматики, гидравлических контуров и воздухораспределения. После обследования заказчик получает
                  понятный план работ: от точечного ремонта до комплексной модернизации системы под новые нагрузки.
                </p>
              </div>
              <div className="grid auto-rows-fr gap-4 md:grid-cols-2 md:gap-5">
                {advantageCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <Card key={card.title} data-snow-surface="card" className="group flex h-full flex-col">
                      <CardHeader>
                        <div className="mb-4 grid h-11 w-11 place-items-center rounded-md border border-primary/40 bg-primary/10 text-primary transition-transform duration-200 ease-premium group-hover:scale-105 group-hover:border-primary/70">
                          <Icon className="h-5 w-5" />
                        </div>
                        <CardTitle>{card.title}</CardTitle>
                        <CardDescription>{card.text}</CardDescription>
                      </CardHeader>
                    </Card>
                  );
                })}
              </div>
            </div>
          </div>
        </AnimatedSection>

        <AnimatedSection className="border-y border-border bg-surface">
          <div className="section-shell">
            <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <Badge>Популярные услуги</Badge>
                <h2 className="mt-4 font-display text-3xl font-semibold text-white sm:text-4xl">
                  <TypewriterText text="Работы для вентиляции и холодоснабжения" delayMs={90} triggerOnView />
                </h2>
              </div>
              <Button asChild variant="secondary" className="w-full sm:w-auto">
                <Link href="/services" prefetch>
                  Весь каталог
                  <ArrowRight className="btn-arrow h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
            <PopularServicesGrid services={services.slice(0, 3).map(popularCard)} />
            {/* SEO: every service is one click from the home page (previously only three were linked). */}
            <nav data-no-snow aria-label="Все услуги" className="mt-8 border-t border-border pt-6">
              <p className="text-sm font-medium text-white">Все направления работ</p>
              <ul className="mt-2 grid gap-x-6 text-sm sm:grid-cols-2 lg:grid-cols-3">
                {services.map((service) => (
                  <li key={service.slug}>
                    <Link href={`/services/${service.slug}`} className="flex min-h-11 items-center text-muted underline-offset-4 transition-colors hover:text-white hover:underline">
                      {service.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <nav aria-label="Практические материалы" data-no-snow="" className="mt-5 border-t border-border pt-5">
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <h2 className="text-base font-semibold text-white">Материалы с шаблонами Excel</h2>
                <Link className="focus-ring inline-flex min-h-11 items-center gap-2 text-sm text-muted hover:text-white" href="/polezno" prefetch={false}>
                  Все материалы <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
              <ul className="mt-2 grid gap-3 md:grid-cols-3">
                {articles.filter((item) => item.download).map((article) => (
                  <li key={article.slug}>
                    <a href={`/polezno/${article.slug}`} className="focus-ring smooth-card group flex h-full min-h-14 items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-sm leading-6 text-white">
                      {article.download}
                      <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-white" />
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
        </AnimatedSection>

        <AnimatedSection>
          <FaqSection />
        </AnimatedSection>

        <AnimatedSection>
          <div className="section-shell">
            <div data-snow-surface="card" className="smooth-card rounded-lg border border-border bg-card p-4 sm:p-6 md:p-8">
              <div className="max-w-2xl">
                <Badge>Связаться с нами</Badge>
                <h2 className="mt-4 font-display text-3xl font-semibold text-white">
                  <TypewriterText text="Обсудить ваш объект" delayMs={90} triggerOnView />
                </h2>
                <p className="mt-4 leading-7 text-muted">
                  Расскажите о задаче по вентиляции, чиллеру, фанкойлам, чистым помещениям или холодоснабжению.
                  Инженер уточнит детали и предложит следующий шаг. Стоимость на сайте ориентировочная.
                </p>
                <div className="mt-6">
                  <ContactDialog>
                    <Button size="lg" className="w-full sm:w-auto">Оставить заявку</Button>
                  </ContactDialog>
                </div>
              </div>
            </div>
          </div>
        </AnimatedSection>
      </main>
    </PageTransition>
  );
}
