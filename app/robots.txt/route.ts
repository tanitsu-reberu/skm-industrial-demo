// MetadataRoute.Robots has no Clean-param field. Keep the existing rules for
// all crawlers. Only the cache recovery timestamp is irrelevant to indexing.
export const dynamic = "force-static";

export function GET() {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://service-skm.ru").replace(/\/+$/, "");
  const lines = [
    "User-Agent: *",
    "Allow: /",
    "Allow: /services",
    "Allow: /services/",
    "Disallow: /admin",
    "Disallow: /account",
    "Disallow: /login",
    "Disallow: /checkout",
    "Disallow: /telegram",
    "Disallow: /api/",
    "",
    "Clean-param: __skm_assets /",
    `Host: ${base}`,
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ];

  return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
