import type { Metadata } from "next";
import Link from "next/link";
import { articles } from "@/lib/articles";
import { Breadcrumbs } from "@/components/breadcrumbs";

export const metadata: Metadata = {
  title: "Неисправности вентиляции, чиллеров и фанкойлов — материалы СКМ",
  description: "Что делать, если чиллер не охлаждает, течёт фанкойл или вентиляция слабо тянет. Полезные наблюдения для эксплуатации и подготовка к выезду инженера.",
  alternates: { canonical: "/polezno" },
  openGraph: { title: "Полезные материалы СКМ", description: "Вентиляция и холодоснабжение: признаки неисправностей и подготовка к диагностике.", url: "/polezno" },
};

export default function UsefulPage() {
  return <main className="skm-reading section-shell py-12 md:py-16">
    <Breadcrumbs items={[{label:"Главная",href:"/"},{label:"Полезные материалы"}]} />
    <h1 className="hero-stagger mt-5 max-w-4xl font-display text-3xl font-semibold leading-tight sm:text-5xl">Вентиляция и холодоснабжение: полезные материалы</h1>
    <p className="hero-stagger mt-5 max-w-3xl text-base leading-8 text-muted">Как описать неисправность и подготовиться к диагностике. Материалы для эксплуатации коммерческих и промышленных объектов; конкретный порядок обслуживания определяется документацией оборудования.</p>
    <div className="mt-8 grid gap-5 md:grid-cols-3">{articles.map((article,index) => <article key={article.slug} style={{animationDelay:`${150+index*55}ms`}} data-snow-surface="card" className="smooth-card rounded-lg border border-border bg-card p-6">
      <h2 className="font-display text-xl font-semibold leading-8"><a href={`/polezno/${article.slug}`} className="focus-ring block hover:underline">{article.title}</a></h2>
      <p className="mt-4 text-base leading-7 text-muted">{article.description}</p>
      <a href={`/polezno/${article.slug}`} className="focus-ring mt-4 inline-flex min-h-11 items-center underline underline-offset-4">Читать материал</a>
    </article>)}</div>
    <Link href="/services" className="focus-ring mt-8 inline-flex min-h-11 items-center underline underline-offset-4">Все услуги СКМ в Москве и Московской области</Link>
  </main>;
}
