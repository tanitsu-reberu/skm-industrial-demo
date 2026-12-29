import { AnimatedSection } from "@/components/animated-section";
import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { Download } from "lucide-react";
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
    openGraph: {
      type: "article", title: article.title, description: article.description,
      url: `/polezno/${article.slug}`, siteName: siteConfig.shortName, locale: "ru_RU",
      publishedTime: article.published, modifiedTime: article.modified,
      images: [{ ...article.image, width: 1024, height: 1024 }],
    },
  };
}

export default async function UsefulArticle({params}:{params:Promise<{slug:string}>}) {
  const article=getArticle((await params).slug);
  if(!article) notFound();
  const services=(await getPublicServices()).filter(service=>article.serviceSlugs.includes(service.slug));
  const date = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  const breadcrumbs=[{label:"Главная",href:"/"},{label:"Полезные материалы",href:"/polezno"},{label:article.title}];
  const siteUrl=process.env.NEXT_PUBLIC_SITE_URL??"https://service-skm.ru";
  return <main className="skm-reading section-shell py-10 md:py-14">
    <JsonLd data={breadcrumbJsonLd(breadcrumbs)}/>
    <JsonLd data={{"@context":"https://schema.org","@type":"Article",headline:article.title,description:article.description,
      datePublished:article.published,dateModified:article.modified??article.published,inLanguage:"ru-RU",mainEntityOfPage:`${siteUrl}/polezno/${article.slug}`,
      image: new URL(article.image.url, siteUrl).href,
      author:{"@type":"Organization",name:siteConfig.companyName,url:siteUrl},publisher:{"@id":`${siteUrl}/#organization`}}}/>
    <Breadcrumbs items={breadcrumbs}/>
    <article className="mx-auto mt-6 max-w-4xl">
      <h1 className="hero-stagger font-display text-3xl font-semibold leading-tight sm:text-5xl">{article.title}</h1>
      <p className="hero-stagger mt-5 text-lg leading-8 text-muted">{article.description}</p>
      <p className="hero-stagger mt-3 text-sm text-muted">Материал СКМ · <time dateTime={article.published}>{date.format(new Date(article.published))}</time>
        {article.modified && <> · Обновлено <time dateTime={article.modified}>{date.format(new Date(article.modified))}</time></>}
      </p>
      {article.download && (
        <a href={`/documents/${article.slug}.xlsx`} download data-no-snow=""
          className="hero-stagger focus-ring group mt-6 flex min-h-14 items-center gap-4 rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary">
          <Download aria-hidden="true" className="h-5 w-5 shrink-0 text-muted transition-colors group-hover:text-white" />
          <span>
            <span className="block font-semibold leading-6">{article.download}</span>
            <span className="mt-1 block text-sm leading-6 text-muted">Скачать Excel с примером заполнения (.xlsx)</span>
          </span>
        </a>
      )}
      <nav data-no-snow="" aria-label="Содержание материала" className="hero-stagger mt-7 rounded-lg border border-border bg-card p-5">
        <p className="font-semibold">В этом материале</p>
        <ul className="mt-2 space-y-1">{article.sections.map((section,index)=><li key={section.title}><a href={`#part-${index+1}`} className="focus-ring inline-flex min-h-11 items-center text-muted underline underline-offset-4">{section.title}</a></li>)}</ul>
      </nav>
      {article.sections.map((section,index)=><div key={section.title} id={`part-${index+1}`} className="reading-part mt-9 scroll-mt-24"><AnimatedSection className="!py-0">
        <h2 className="font-display text-2xl font-semibold leading-9">{section.title}</h2>
        {section.paragraphs.map(paragraph=><p key={paragraph} className="mt-4 text-base leading-8 text-muted">{paragraph}</p>)}
        {section.readings && (
          <table className="mt-5 w-full table-fixed text-left text-xs leading-5 tabular-nums sm:text-base">
            <caption className="pb-3 text-left text-base font-semibold">Пример ведомости притока, м³/ч. Данные условные.</caption>
            <thead className="border-b border-border text-muted">
              <tr><th scope="col" className="w-[30%] pb-2">Зона</th><th scope="col" className="pb-2 text-right">Проект</th><th scope="col" className="pb-2 text-right">Замер</th><th scope="col" className="pb-2 text-right">Разница</th></tr>
            </thead>
            <tbody>{section.readings.map(({ area, design, measured }) => (
              <tr key={area} className="border-b border-border">
                <th scope="row" className="py-3 font-medium">{area}</th>
                <td className="text-right">{design}</td>
                <td className="text-right">{measured}</td>
                <td className="text-right">{measured > design ? "+" : ""}{measured - design}</td>
              </tr>
            ))}</tbody>
          </table>
        )}
        {section.items&&<ul className="mt-4 list-disc space-y-3 pl-5 text-base leading-8 text-muted">{section.items.map(item=><li key={item}>{item}</li>)}</ul>}
      </AnimatedSection></div>)}
      {services.length>0&&<AnimatedSection className="!py-0 mt-9 rounded-lg border border-border bg-card p-5" ariaLabel="Помощь по этой теме">
        <div className="flex items-center gap-4">
          <Image src={article.image.url} alt={article.image.alt} width={68} height={68} loading="lazy"
            className="h-16 w-16 shrink-0 rounded-md object-cover" />
          <h2 className="font-display text-2xl font-semibold">Помощь по этой теме</h2>
        </div>
        <ul className="mt-3 space-y-2">{services.map(service=><li key={service.slug}><Link href={`/services/${service.slug}`} prefetch={false} className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{service.title}</Link></li>)}</ul>
        <Link href="/contacts" className="focus-ring mt-3 inline-flex min-h-11 items-center underline underline-offset-4">Контакты для обращения в СКМ</Link>
      </AnimatedSection>}
      <AnimatedSection className="!py-0 mt-9 text-sm leading-7 text-muted" ariaLabel="Источники">
        <h2 className="font-display text-xl font-semibold text-white">Источники</h2>
        <p className="mt-3">Для работ на объекте сверяйтесь с проектом и документацией на конкретную модель и комплектацию.</p>
        <ul className="mt-2">{article.sources.map(source=><li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer" className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{source.title}</a></li>)}</ul>
      </AnimatedSection>
      <AnimatedSection className="!py-0 mt-9" ariaLabel="Ещё материалы"><h2 className="font-display text-2xl font-semibold">Ещё материалы</h2>
        <ul className="mt-3 space-y-2">{articles.filter(item=>item.slug!==article.slug).map(item=><li key={item.slug}><a href={`/polezno/${item.slug}`} className="focus-ring inline-flex min-h-11 items-center underline underline-offset-4">{item.title}</a></li>)}</ul>
      </AnimatedSection>
    </article>
  </main>;
}
