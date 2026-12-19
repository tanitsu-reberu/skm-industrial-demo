export const serviceSearchPhrases: Record<string, string[]> = {
  "montazh-pritochno-vytyazhnoy-ventilyacii": ["монтаж вентиляции Москва", "монтаж приточной вентиляции", "монтаж приточно-вытяжной вентиляции", "монтаж воздуховодов"],
  "montazh-i-puskonaladka-chillerov": ["монтаж чиллеров Москва", "пусконаладка чиллеров", "установка чиллера"],
  "montazh-fankoylov": ["монтаж фанкойлов Москва", "установка фанкойлов", "подключение фанкойлов"],
  "tehnicheskoe-obsluzhivanie-ventilyacii": ["обслуживание вентиляции Москва", "техническое обслуживание вентиляции", "сервис вентиляционных систем"],
  "servis-chillerov-i-fankoylov": ["обслуживание чиллеров Москва", "обслуживание фанкойлов", "сервис систем холодоснабжения"],
  "remont-chillerov-i-fankoylov": ["ремонт чиллеров Москва", "ремонт фанкойлов", "ремонт систем холодоснабжения"],
  "diagnostika-holodosnabzheniya": ["диагностика холодоснабжения Москва", "диагностика чиллера", "выезд инженера по холодоснабжению"],
  "chistka-ventilyacii-i-fankoylov": ["чистка вентиляции Москва", "чистка фанкойлов", "очистка теплообменников", "промывка дренажа фанкойла"],
  "balansirovka-i-naladka-ventilyacii": ["наладка вентиляции Москва", "балансировка вентиляции", "замеры расхода воздуха"],
  "zapravka-i-obsluzhivanie-chillerov": ["заправка чиллера Москва", "обслуживание холодильного контура", "проверка герметичности чиллера"],
  "modernizaciya-ventilyacii-i-holodosnabzheniya": ["модернизация вентиляции Москва", "модернизация холодоснабжения", "обновление систем вентиляции"],
  "mikroklimat-v-chistyh-pomeshcheniyah": ["микроклимат чистых помещений", "вентиляция чистых помещений Москва", "обслуживание фильтрации воздуха"],
};

export const siteSearchPhrases = [
  "СКМ", "Сервис Компрессорных Машин", "вентиляция Москва", "вентиляция Московская область",
  "монтаж вентиляции", "обслуживание вентиляции", "ремонт вентиляции", "ремонт чиллеров",
  "обслуживание чиллеров", "монтаж фанкойлов", "обслуживание фанкойлов", "холодоснабжение",
];


// A single rendering policy covers existing records and newly created services.
// Explicit editorial values remain authoritative; empty fields use current content.
export function serviceSeo(service: {
  title: string; shortDescription: string; category?: string; slug: string;
  seoTitle?: string; seoDescription?: string; seoKeywords?: string;
}) {
  const clean = (value: string) => value.replace(/\s+/g, " ").trim();
  const limit = (value: string, maximum: number) => {
    const text = clean(value);
    if (text.length <= maximum) return text;
    const prefix = text.slice(0, maximum - 1);
    const space = prefix.lastIndexOf(" ");
    return prefix.slice(0, space > maximum * 0.6 ? space : prefix.length).trimEnd() + "…";
  };
  const title = limit(service.seoTitle || `${service.title} в Москве | СКМ`, 70);
  const description = limit(service.seoDescription ||
    `${service.shortDescription} Москва и Московская область. Состав работ, сроки и стоимость уточняем по заявке.`, 160);
  return {
    title, description,
    keywords: service.seoKeywords || serviceSearchPhrases[service.slug] ||
      [service.title, `${service.title} Москва`, service.category || "СКМ"],
    canonical: `/services/${service.slug}`,
  };
}

// Form values and server saves share the same public metadata policy.
export function serviceSeoFields(service: Parameters<typeof serviceSeo>[0]) {
  const seo = serviceSeo({ ...service,
    seoTitle: service.seoTitle?.trim(), seoDescription: service.seoDescription?.trim(),
    seoKeywords: service.seoKeywords?.trim(),
  });
  return { seoTitle: service.seoTitle?.trim() || seo.title,
    seoDescription: service.seoDescription?.trim() || seo.description,
    seoKeywords: service.seoKeywords?.trim() || (Array.isArray(seo.keywords) ? seo.keywords.join(", ") : seo.keywords) };
}
