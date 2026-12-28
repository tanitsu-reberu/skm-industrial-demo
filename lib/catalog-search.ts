import type { CatalogCard } from "@/lib/service-cards";
import type { ServiceCategory } from "@/lib/services";

export type CatalogFilter = "Все" | ServiceCategory;

const connectors = new Set(["и", "в", "с", "на", "для", "по", "из", "или"]);

// A small normalization for Russian catalogue terms, not a general spellchecker.
// Keep numbers and model codes. Never use a visitor's input as a regular expression.
function words(text: string, keepInflections = false): string[] {
  const tokens = text.toLowerCase().replaceAll("ё", "е")
    .replace(/фан[\s-]*ко[ий]л/gu, "фанкойл")
    .match(/[\p{L}\p{N}]+/gu) ?? [];
  const result: string[] = [];
  for (const word of tokens) {
    if (connectors.has(word)) continue;
    const base = word.replace(/^чилер/u, "чиллер").replace(/^очистк/u, "чистк");
    const stem = base === "то" ? "обслуживан" : base.startsWith("вентиляционн") ? "вентиляц"
      : base.replace(/^([а-я]{4,}?)(?:ами|ями|ыми|ого|его|ому|ему|ия|ии|ию|ие|ий|ая|ой|ое|ую|ые|ых|ом|ов|ам|ах|ях|а|я|ы|и|у|е)$/u, "$1");
    result.push(stem);
    // Keep literal prefixes searchable while the last word is unfinished.
    if (keepInflections && stem !== base) result.push(base);
  }
  return result;
}

export function indexCatalog(services: readonly CatalogCard[]) {
  return services.map(service => {
    const title = words(service.title, true);
    const summary = [...title, ...words(service.category, true), ...words(service.shortDescription, true)];
    const terms = [...summary, ...words(service.included.join(" "), true)];
    return { service, title, summary, terms };
  });
}

function matches(terms: string[], query: string[]) {
  return query.every(word => terms.some(term =>
    term.startsWith(word) || (word === "наладк" && term === "пусконаладк")));
}

function searchTerms(query: string) {
  // Every card shows a starting price for the same service area. Strip only
  // these qualifiers, leaving other cities, numbers and model codes intact.
  const phrase = query.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const priceSuffix = / (?:цена|стоимость)$/u;
  const subject = phrase
    .replace(/^(?:цена|стоимость|сколько стоит) /u, "")
    .replace(priceSuffix, "")
    .replace(/ (?:в |по )?москв[ае](?: и (?:мо|область|области|московская область|московской области))?$/u, "")
    .replace(/ (?:в |по )?(?:мо|московская область|московской области)$/u, "")
    .replace(priceSuffix, "");
  // While typing "вентиляция" the leading "в" is a prefix, not a preposition.
  return connectors.has(phrase) ? [phrase] : words(subject);
}

export function searchCatalog(index: ReturnType<typeof indexCatalog>, active: CatalogFilter, query: string) {
  const tokens = searchTerms(query);
  const category = words(active);
  const hits = query.trim()
    ? index.filter(row => tokens.length && matches(row.terms, tokens))
    : index;
  const visible = active === "Все" ? hits : hits.filter(({ service, title }) =>
    service.category === active || category.every(word => title.includes(word)));

  // A match the visitor can see directly ranks above a match only in the
  // detailed scope of work. Ties preserve the order from the admin panel.
  const rank = (row: typeof index[number]) =>
    matches(row.title, tokens) ? 2 : matches(row.summary, tokens) ? 1 : 0;
  const cards = tokens.length
    ? [...visible].sort((a, b) => rank(b) - rank(a))
    : visible;
  return { cards: cards.map(row => row.service), totalMatches: hits.length };
}
