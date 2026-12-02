import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { articles, getArticle } from "@/lib/articles";
import { getPublicServices } from "@/lib/services-db";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { JsonLd } from "@/components/json-ld";
import { breadcrumbJsonLd } from "@/lib/structured-data";
import { siteConfig } from "@/lib/site-config";

export async function generateMetadata({params}:{params:Promise<{slug:string}>}):Promise<Metadata> {
  const article=getArticle((await params).slug);
  if(!article) return {title:"Материал не найден",robots:{index:false,follow:false}};
  return {title:article.title,description:article.description,alternates:{canonical:`/polezno/${article.slug}`},
    openGraph:{type:"article",title:article.title,description:article.description,url:`/polezno/${article.slug}`,publishedTime:article.published},};
}

export default async function UsefulArticle({params}:{params:Promise<{slug:string}>}) {
  const article=getArticle((await params).slug);
  if(!article) notFound();
  const services=(await getPublicServices()).filter(service=>article.serviceSlugs.includes(service.slug));
  const breadcrumbs=[{label:"Главная",href:"/"},{label:"Полезные материалы",href:"/polezno"},{label:article.title}];
  const siteUrl=process.env.NEXT_PUBLIC_SITE_URL??"https://service-skm.ru";
  return <main className="section-shell py-10 md:py-14">
    <JsonLd data={breadcrumbJsonLd(breadcrumbs)}/>
    <JsonLd data={{"@context":"https://schema.org","@type":"Article",headline:article.title,description:article.description,
      datePublished:article.published,dateModified:article.published,inLanguage:"ru-RU",mainEntityOfPage:`${siteUrl}/polezno/${article.slug}`,
      author:{"@type":"Organization",name:siteConfig.companyName,url:siteUrl},publisher:{"@id":`${siteUrl}/#organization`}}}/>
    <Breadcrumbs items={breadcrumbs}/>
    <article className="mx-auto mt-6 max-w-4xl">
      <h1 className="font-display text-3xl font-semibold leading-tight sm:text-5xl">{article.title}</h1>
      <p className="mt-5 text-lg leading-8 text-muted">{article.description}</p>
      <p className="mt-3 text-sm text-muted">Материал СКМ · <time dateTime={article.published}>2 декабря 2026</time></p>
      <nav aria-label="Содержание материала" className="mt-7 rounded-lg border border-border bg-card p-5">
        <p className="font-semibold">В этом материале</p>
        <ul className="mt-2 space-y-1">{article.sections.map((section,index)=><li key={section.title}><a href={`#part-${index+1}`} className="focus-ring inline-flex min-h-11 items-center text-muted underline underline-offset-4">{section.title}</a></li>)}</ul>
      </nav>
      {article.sections.map((section,index)=><section key={section.title} id={`part-${index+1}`} className="mt-9 scroll-mt-24">
        <h2 className="font-display text-2xl font-semibold leading-9">{section.title}</h2>
        {section.paragraphs.map(paragraph=><p key={paragraph} className="mt-4 text-base leading-8 text-muted">{paragraph}</p>)}
        {section.items&&<ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-8 text-muted">{section.items.map(item=><li key={item}>{item}</li>)}</ul>}
      </section>)}
      {services.length>0&&<section className="mt-9 rounded-lg border border-border bg-card p-5" aria-label="Помощь по этой теме">
        <h2 className="font-display text-2xl font-semibold">Помощь по этой теме</h2>
        <ul className="mt-3 space-y-2">{services.map(service=><li key={service.slug}><Link href={`/services/${service.slug}`} prefetch={false} className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{service.title}</Link></li>)}</ul>
        <Link href="/contacts" className="focus-ring mt-3 inline-flex min-h-11 items-center underline underline-offset-4">Контакты для обращения в СКМ</Link>
      </section>}
      <section className="mt-9 text-sm leading-7 text-muted" aria-label="Документация изготовителя">
        <h2 className="font-display text-xl font-semibold text-white">Документация изготовителя</h2>
        <p className="mt-3">Ниже — пример руководства для конкретной серии. Для своего оборудования используйте документ, соответствующий модели и комплектации; указания разных моделей не взаимозаменяемы.</p>
        <ul className="mt-2">{article.sources.map(source=><li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{source.title}</a></li>)}</ul>
      </section>
      <section className="mt-9" aria-label="Ещё материалы"><h2 className="font-display text-2xl font-semibold">Ещё материалы</h2>
        <ul className="mt-3 space-y-2">{articles.filter(item=>item.slug!==article.slug).map(item=><li key={item.slug}><Link href={`/polezno/${item.slug}`} prefetch={false} className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{item.title}</Link></li>)}</ul>
      </section>
    </article>
  </main>;
}
