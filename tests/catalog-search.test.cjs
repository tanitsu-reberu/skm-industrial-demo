/* eslint-disable @typescript-eslint/no-require-imports */
const { strict: assert } = require("node:assert");
const test = require("node:test");
const { load } = require("./module-loader.cjs");
const { services, serviceCategories } = load("lib/services.ts");
const { catalogCard } = load("lib/service-cards.ts");
const { indexCatalog, searchCatalog } = load("lib/catalog-search.ts");

const cards = services.map(catalogCard);
const index = indexCatalog(cards);
const find = (query, category = "Все") => searchCatalog(index, category, query);
const slugs = result => result.cards.map(service => service.slug);
const slug = id => services.find(service => service.id === id).slug;

test("no query preserves the supplied order, including a reordered subset and an empty CMS", () => {
  const active = [cards[6], cards[0], cards[2]];
  assert.deepEqual(searchCatalog(indexCatalog(active), "Все", "   ").cards, active);
  assert.deepEqual(searchCatalog(indexCatalog([]), "Все", ""), { cards: [], totalMatches: 0 });
  assert.equal(searchCatalog(indexCatalog(active), "Все", "ремонт").totalMatches, 0);
});

test("Russian inflections, common equipment variants and word order find the right card first", () => {
  for (const [query, id] of [
    ["ремонт чиллера", 6], ["ЧИЛЛЕР  —  ремонт", 6], ["ремонт фанкойла", 6],
    ["монтаж вентиляции", 1], ["приточная вентиляция", 1], ["чистка фан-койла", 8],
    ["обслуживание вентиляции", 4], ["наладка вентиляции", 9], ["наладка чиллера", 2],
    ["заправка чиллера", 10], ["диагностика холодоснабжения", 7], ["чистые помещения", 12],
    ["промывка  дренажа", 8], ["ОТЧЁТ", 4], ["воздуховоды", 1], ["чилер", 2], ["фанкоил", 3],
    ["вентиляция и холодоснабжение", 11], ["ТО фанкойлов", 5],
    ["настройка автоматики", 9], ["монтаж вентиляционной системы", 1],
    ["ремонт чиллера в Москве", 6], ["ТО чиллеров по Москве и МО", 5],
    ["ремонт фанкойлов в Московской области", 6],
  ]) assert.equal(slugs(find(query))[0], slug(id), query);
});

test("local and pricing qualifiers keep the intended work and reject unsupported areas or models", () => {
  for (const [query, id] of [
    ["ремонт фанкойлов Москва", 6], ["монтаж вентиляции в Москве.", 1],
    ["ремонт чиллеров в Москве и области", 6], ["монтаж фанкойла, Москва и Московская область", 3],
    ["стоимость монтажа вентиляции", 1], ["Сколько стоит ремонт чиллера в Москве?", 6],
    ["чистка фанкойла цена МО", 8], ["обслуживание чиллеров в МО — цена", 5],
    ["цена на монтаж фанкойла", 3],
  ]) assert.equal(slugs(find(query))[0], slug(id), query);
  for (const [prefix, id] of [["в", 1], ["ве", 1], ["с", 5], ["се", 5]]) {
    assert(slugs(find(prefix)).includes(slug(id)), prefix);
  }
  for (const q of ["ремонт чиллера в Туле", "цена монтажа вентиляции в Самаре", "ремонт чиллера ZX-378 Москва"]) {
    assert.equal(find(q).totalMatches, 0, q);
  }
});

test("typing a card title character by character never loses that card", () => {
  for (const card of cards) {
    for (let end = 1; end <= card.title.length; end++) {
      const partial = card.title.slice(0, end);
      assert(slugs(find(partial)).includes(card.slug), partial);
    }
  }
});

test("all words refer to one service and empty matches can be widened without changing the query", () => {
  for (const query of ["автомобили", "монтаж автомобиля", "балансировка фанкойла", "ремонт в Самаре", "***", ".*", "я".repeat(8192)]) {
    assert.equal(find(query).totalMatches, 0, query.slice(0, 40));
  }
  assert.deepEqual(find("ремонт", "Вентиляция"), { cards: [], totalMatches: 1 });
  assert.deepEqual(slugs(find("ремонт", "Все")), [slug(6)]);
  assert.deepEqual(slugs(find("монтаж", "Вентиляция")), [slug(1), slug(11)]);
});

test("shared equipment categories are derived from current titles, never slug, editorial data or unrelated copy", () => {
  const custom = catalogCard({ ...services[0], title: "Сервис фанкойлов и чиллеров", slug: "custom",
    category: "Холодоснабжение", shortDescription: "Вентиляция соседнего помещения.",
    included: ["Настройка клапана"], seoKeywords: "компрессоры" });
  const one = indexCatalog([custom]);
  for (const category of ["Фанкойлы", "Чиллеры", "Холодоснабжение"]) {
    assert.deepEqual(searchCatalog(one, category, "").cards, [custom]);
  }
  assert.equal(searchCatalog(one, "Вентиляция", "").cards.length, 0);
  assert.equal(searchCatalog(one, "Все", "компрессоры").cards.length, 0);
  assert.equal(searchCatalog(one, "Все", "настройка клапана").cards.length, 1);
});

test("each category intersects the search results, with no duplicate cards or mutation", () => {
  const expected = [[1,2,3,4,5,6,7,8,9,10,11,12], [7], [1,4,8,9,11], [2,5,6,10], [3,5,6,8], [5,6,7,11], [12]];
  for (const [i, category] of serviceCategories.entries()) {
    const group = expected[i].map(slug);
    assert.deepEqual(slugs(find("", category)), group, category);
    for (const query of ["", "ремонт", "монтаж", "чиллер", "чистка", "балансировка", "чистые помещения", "автомобили"]) {
      const result = find(query, category);
      const all = slugs(find(query));
      assert.deepEqual(slugs(result), all.filter(s => group.includes(s)), category + "/" + query);
      assert.equal(result.totalMatches, all.length);
      assert.equal(new Set(slugs(result)).size, result.cards.length);
    }
  }
  assert.deepEqual(slugs(find("")), services.map(service => service.slug));
});
