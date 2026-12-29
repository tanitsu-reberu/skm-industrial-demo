import type { Metadata } from "next";
import { websitePreview } from "@/lib/social-preview";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { articles } from "@/lib/articles";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd } from "@/lib/structured-data";

const title = "Вентиляция и холодоснабжение — инструкции и шаблоны СКМ";
const description = "Как составить график ТО, сравнить сметы, описать неисправность чиллера или фанкойла. Материалы для эксплуатации зданий и бесплатные шаблоны Excel.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/polezno" },
  openGraph: {
    ...websitePreview,
    title, description, url: "/polezno",
    images: [{ url: "/services/air-handling-unit-no-people.jpg", alt: "Вентиляционная установка" }],
  },
};

const breadcrumbs = [{ label: "Главная", href: "/" }, { label: "Полезные материалы" }];

export default function UsefulPage() {
  return (
    <main className="skm-reading section-shell py-12 md:py-16">
      <JsonLd data={breadcrumbJsonLd(breadcrumbs)} />
      <Breadcrumbs items={breadcrumbs} />
      <h1 className="hero-stagger mt-5 max-w-4xl font-display text-3xl font-semibold leading-tight sm:text-5xl">
        Вентиляция и холодоснабжение: полезные материалы
      </h1>
      <p className="hero-stagger mt-5 max-w-3xl text-base leading-8 text-muted">
        Как спланировать обслуживание, сравнить предложения и подготовиться к выезду инженера.
        В статьях с пометкой Excel можно скачать рабочий файл с отдельным примером заполнения.
      </p>
      <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {articles.map((article, index) => (
          <article key={article.slug} style={{ animationDelay: `${150 + index * 55}ms` }} className="min-w-0">
            <a href={`/polezno/${article.slug}`} data-snow-surface="card"
              className="smooth-card focus-ring group flex h-full flex-col rounded-lg border border-border bg-card p-5 sm:p-6">
              <h2 className="font-display text-xl font-semibold leading-8 text-white">{article.title}</h2>
              <p className="mb-5 mt-3 text-base leading-7 text-muted">{article.description}</p>
              <span className="mt-auto flex min-h-11 items-center justify-between gap-3 border-t border-border pt-4 text-sm font-medium">
                {article.download ? "Читать и скачать шаблон Excel" : "Читать материал"}
                <ArrowRight className="h-4 w-4 shrink-0 text-muted transition-colors group-hover:text-white" aria-hidden="true" />
              </span>
            </a>
          </article>
        ))}
      </div>
      <Link href="/services" className="focus-ring mt-8 inline-flex min-h-11 items-center underline underline-offset-4">
        Все услуги СКМ в Москве и Московской области
      </Link>
    </main>
  );
}
