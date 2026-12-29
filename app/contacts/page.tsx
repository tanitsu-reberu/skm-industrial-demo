import type { Metadata } from "next";
import { websitePreview } from "@/lib/social-preview";
import { Mail, MapPin, Phone } from "lucide-react";
import { PageTransition } from "@/components/page-transition";
import { ContactDialog } from "@/components/contact-dialog";
import { TypewriterText } from "@/components/typewriter-text";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { siteConfig } from "@/lib/site-config";

// The root layout needs the current request's CSP nonce for its inline tags.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Контакты и реквизиты ООО «СКМ»",
  description: "Телефон, электронная почта, адрес и реквизиты ООО «Сервис Компрессорных Машин». Вентиляция и холодоснабжение в Москве и Московской области.",
  alternates: { canonical: "/contacts" },
  openGraph: {
    ...websitePreview,
    title: "Контакты и реквизиты ООО «СКМ»", url: "/contacts",
    description: "Контакты СКМ: вентиляция и холодоснабжение в Москве и Московской области. Телефон, почта, адрес и реквизиты компании.",
    images: [{ url: "/logo.png", alt: "ООО СКМ" }],
  },
};

const details = [
  ["Полное наименование", siteConfig.legalName],
  ["Сокращённое наименование", siteConfig.companyName],
  ["ИНН / КПП", `${siteConfig.inn} / ${siteConfig.kpp}`],
  ["ОГРН", siteConfig.ogrn],
  ["Юридический и почтовый адрес", siteConfig.legalAddress],
  ["Генеральный директор", `${siteConfig.director}, действует на основании Устава`],
  ["Получатель платежа", siteConfig.bankDetails.recipient],
  ["Расчётный счёт", siteConfig.bankDetails.account],
  ["Банк", siteConfig.bankDetails.bank],
  ["Корреспондентский счёт", siteConfig.bankDetails.correspondentAccount],
  ["БИК", siteConfig.bankDetails.bik],
];

export default function ContactsPage() {
  return (
    <PageTransition>
      <main className="section-shell py-12 sm:py-16">
        <div className="mx-auto max-w-4xl">
          <div className="skm-stagger-block" style={{ animationDelay: "0ms" }}>
            <Badge>ООО «СКМ»</Badge>
          </div>
          <h1 className="skm-stagger-block mt-4 font-display text-3xl font-semibold leading-tight text-white sm:text-5xl" style={{ animationDelay: "70ms" }}>
            <TypewriterText text="Контакты и реквизиты" delayMs={100} />
          </h1>
          <p className="skm-stagger-block mt-4 text-base leading-8 text-muted" style={{ animationDelay: "140ms" }}>Монтаж, ремонт и обслуживание вентиляции и холодоснабжения в Москве и Московской области. Позвоните или напишите — обсудим оборудование, объём работ и выезд на объект.</p>
          <div className="skm-stagger-block mt-8 grid gap-4 sm:grid-cols-2" style={{ animationDelay: "210ms" }}>
            <a href={siteConfig.phoneHref} data-snow-surface="card" className="focus-ring smooth-card group flex min-h-24 items-center gap-4 rounded-lg border border-border bg-card p-5">
              <Phone className="h-6 w-6 shrink-0 text-primary transition-transform duration-200 ease-premium group-hover:scale-110" aria-hidden="true" />
              <span><span className="block text-sm text-muted">Телефон</span><span className="mt-1 block text-lg font-semibold text-white">{siteConfig.phone}</span></span>
            </a>
            <a href={siteConfig.emailHref} data-snow-surface="card" className="focus-ring smooth-card group flex min-h-24 min-w-0 items-center gap-4 rounded-lg border border-border bg-card p-5">
              <Mail className="h-6 w-6 shrink-0 text-primary transition-transform duration-200 ease-premium group-hover:scale-110" aria-hidden="true" />
              <span className="min-w-0"><span className="block text-sm text-muted">Электронная почта</span><span className="mt-1 block break-all text-lg font-semibold text-white">{siteConfig.email}</span></span>
            </a>
          </div>
          <section aria-labelledby="office" data-no-snow="" className="skm-stagger-block mt-4 rounded-lg border border-border bg-card p-5 sm:flex sm:items-center sm:justify-between sm:gap-6" style={{ animationDelay: "270ms" }}>
            <div>
              <h2 id="office" className="font-semibold text-white">Офис СКМ в Москве</h2>
              <p className="mt-1 leading-7">Москва, {siteConfig.office.address}</p>
              <p className="mt-1 text-sm leading-6 text-muted">Пн–пт с {siteConfig.office.opens} до {siteConfig.office.closes}. Встречу согласуйте заранее.</p>
            </div>
            <a href={siteConfig.office.mapUrl} target="_blank" rel="noopener noreferrer" className="focus-ring mt-2 inline-flex min-h-11 shrink-0 items-center gap-2 text-sm font-medium underline underline-offset-4 hover:text-white sm:mt-0">
              <MapPin aria-hidden="true" className="h-5 w-5" />
              Открыть в Яндекс Картах
            </a>
          </section>
          <p className="skm-stagger-block mt-4 text-sm leading-7 text-muted" style={{ animationDelay: "300ms" }}>Выездные работы проводим круглосуточно по предварительному согласованию. Время консультации и выезда уточните при обращении.</p>
          <div className="skm-stagger-block" style={{ animationDelay: "325ms" }}>
            <ContactDialog><Button className="mt-5">Связаться</Button></ContactDialog>
          </div>
          <section data-no-snow="" className="skm-stagger-block mt-10 rounded-lg border border-border bg-card p-5 sm:p-7" style={{ animationDelay: "380ms" }} aria-labelledby="company-details">
            <h2 id="company-details" className="font-display text-2xl font-semibold text-white">
              <TypewriterText text="Реквизиты компании" delayMs={90} triggerOnView />
            </h2>
            <dl className="mt-6 divide-y divide-border">
              {details.map(([label, value]) => (
                <div key={label} className="-mx-2 grid gap-2 rounded-md px-2 py-4 transition-colors duration-150 hover:bg-surface/50 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] sm:gap-6">
                  <dt className="text-sm leading-7 text-muted">{label}</dt>
                  <dd className="min-w-0 break-words text-sm leading-7 text-white">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
          <p className="mt-6 text-sm leading-7 text-muted">Стоимость в каталоге ориентировочная. Состав работ, материалы, выезд, налоги и итоговая цена согласуются в смете и договоре. Оплату проводите после получения согласованного счёта компании.</p>
        </div>
      </main>
    </PageTransition>
  );
}
