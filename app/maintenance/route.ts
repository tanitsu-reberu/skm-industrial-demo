import { NextResponse } from "next/server";
import { getSiteSettings } from "@/lib/site-settings";
import { siteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

export async function GET(request: Request) {
  const settings = await getSiteSettings();
  if (!settings.maintenanceEnabled) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  const title = escapeHtml(settings.maintenanceTitle);
  const message = escapeHtml(settings.maintenanceMessage);
  const until = settings.maintenanceUntil ? escapeHtml(settings.maintenanceUntil) : "";
  const phone = escapeHtml(siteConfig.phone);
  const phoneHref = siteConfig.phoneHref;
  const email = escapeHtml(siteConfig.email);
  const emailHref = siteConfig.emailHref;

  const html = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="robots" content="noindex, nofollow">
  <meta name="theme-color" content="#0A0A0A">
  <title>${title} | СКМ</title>
  <link rel="icon" href="/favicon.ico" sizes="any">
  <link rel="stylesheet" href="/maintenance.css">
</head>
<body>
  <div class="snow" aria-hidden="true"></div>
  <main class="shell">
    <section class="card" aria-labelledby="maintenance-title">
      <div class="brand">
        <picture>
          <source srcset="/logo.webp" type="image/webp">
          <img src="/logo.png" alt="СКМ" width="54" height="54">
        </picture>
        <span>СКМ · Сервис</span>
      </div>
      <p class="eyebrow">Технические работы</p>
      <h1 id="maintenance-title">${title}</h1>
      <p class="message">${message}</p>
      ${until ? `<p class="until">Планируем вернуться: ${until}</p>` : ""}
      <div class="actions">
        <a class="button button-primary" href="${phoneHref}">Позвонить ${phone}</a>
        <a class="button button-secondary" href="${emailHref}">Написать на почту</a>
      </div>
      <div class="footer">
        <span>${escapeHtml(siteConfig.companyName)} · ${escapeHtml(siteConfig.inn)} · <a href="${emailHref}">${email}</a></span>
        <span><a href="/admin">Вход для сотрудников</a></span>
      </div>
    </section>
  </main>
</body>
</html>`;

  return new NextResponse(html, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "Retry-After": "3600",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Security-Policy": "default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    },
  });
}
