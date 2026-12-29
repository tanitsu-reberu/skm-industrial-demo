import type { AdminService } from "@/lib/services-db";
import { services } from "@/lib/services";
import { serviceGuide } from "@/lib/service-guides";

// Only the reviewed catalogue is syndicated. Never publish drafts, raw database
// rows, user-supplied URLs or a guessed image for a changed service.
const reviewed = new Map(services.map(service => [service.slug, service.image]));
const site = "https://service-skm.ru";
const tags = "?utm_source=2gis&utm_medium=profile&utm_campaign=skm_moscow&utm_content=service";

function plain(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function field(value: string) {
  if (/^[=+\-@＝＋－＠]|[\p{Cc}\p{Cf}]/u.test(value) || /<[^>]*>/.test(value)) {
    throw new Error("Invalid catalogue field");
  }
  return /[;",]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
}

function row(service: AdminService) {
  const { price, slug, image } = service;
  const title = plain(service.title);
  const category = plain(service.category);
  const unit = plain(service.priceUnit);
  if (!title || title.length > 200 || !category || category.length > 250 ||
      !Number.isSafeInteger(price) || price <= 0 || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error("Invalid catalogue item");
  }

  const amount = new Intl.NumberFormat("ru-RU").format(price).replace(/\s/g, " ") + " ₽";
  const priceLabel = amount + (unit ? " (" + unit + ")" : "");
  const name = title + " — от " + priceLabel;
  const initial = "От " + priceLabel + ". " + plain(service.shortDescription);
  const prepare = serviceGuide(service).prepare;
  const tip = " Для расчёта подготовьте " + prepare.charAt(0).toLowerCase() + prepare.slice(1);
  const scope = " Москва и Московская область. Итоговая стоимость зависит от объёма работ.";
  const description = initial + (initial.length + tip.length + scope.length <= 500 ? tip : "") + scope;
  if (description.length > 500) throw new Error("Catalogue description too long");

  // 2GIS expects a direct JPEG/PNG. Next's image optimizer negotiates WebP/AVIF.
  const picture = image === reviewed.get(slug) && /^\/services\/[a-z0-9-]+-no-people\.webp$/.test(image)
    ? site + image.replace(/\.webp$/, ".jpg")
    : "";
  return [
    name.length <= 200 ? name : title, String(price), category, "RUB",
    site + "/services/" + slug + tags, picture, description,
  ].map(field).join(";");
}

export function twoGisCsv(items: AdminService[]) {
  const active = items.filter(item => item.isActive && reviewed.has(item.slug));
  if (!active.length || new Set(active.map(item => item.slug)).size !== active.length) {
    throw new Error("Empty or duplicate catalogue");
  }
  return ["name;price;category;currencyId;url;picture;description", ...active.map(row), ""].join("\r\n");
}
