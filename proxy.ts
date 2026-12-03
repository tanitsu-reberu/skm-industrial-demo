import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { stat } from "node:fs/promises";
import path from "node:path";
import { allowsAdminNetwork } from "@/lib/admin-network";
import { analyticsPath } from "@/lib/analytics-policy";
import { getSiteSettings } from "@/lib/site-settings";

const SESSION_COOKIE_NAME = "skm_session";

type SessionPayload = {
  userId: number;
  exp: number;
};

function authSecret() {
  const value = process.env.AUTH_SECRET;
  if (!value && process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is required in production");
  }

  return value ?? "skm-local-dev-secret-change-me";
}

function base64UrlToBytes(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(base64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function bytesToBase64Url(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sign(value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(authSecret()),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`authenticator-session:${value}`));
  return bytesToBase64Url(new Uint8Array(signature));
}

async function readSession(raw: string | undefined) {
  if (!raw) return null;

  const [body, signature] = raw.split(".");
  if (!body || !signature) return null;
  const expected = Buffer.from(await sign(body));
  const supplied = Buffer.from(signature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;

  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(body))) as SessionPayload;
    if (!payload.userId || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const miniShell = /^\/telegram(?:\/|$)/.test(pathname) && !pathname.startsWith("/telegram/assets/");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-skm-shell", miniShell ? "telegram" : "website");
  // Only these two capability-only operator routes bypass browser geo/cookie gates.
  // Their handlers still enforce canonical TLS and the short-lived owner grant.
  const provisionCapability = !request.headers.has("Origin") && !request.headers.has("Cookie")
    && /^Bearer [A-Za-z0-9_-]{43}$/.test(request.headers.get("Authorization") ?? "")
    && ((pathname === "/api/admin/telegram/provision" && request.method === "POST")
      || (pathname === "/api/admin/telegram/provision/receipt" && request.method === "GET"));
  const protectedPath = /^\/(login|admin|api\/session|api\/admin\/telegram)(\/|$)/.test(pathname) && !provisionCapability;
  if (protectedPath && !allowsAdminNetwork(request.headers)) {
    return new NextResponse(
      '<!doctype html><html lang="ru"><meta charset="utf-8"><title>Вход недоступен</title><p>Вход доступен с подключений из России.</p></html>', {
      status: 403,
      headers: { "Cache-Control": "private, no-store, no-transform", "Content-Type": "text/html; charset=utf-8" },
    });
  }

  // Maintenance keeps operator surfaces (admin, login, APIs, Telegram and
  // static assets) available while public pages return a clear 503 page.
  const maintenanceBypass = /^\/(?:admin|login|api|telegram|maintenance|maintenance\.css|_next|logo\.(?:png|webp|svg)|icon\.png|apple-touch-icon\.png|favicon\.ico|manifest\.webmanifest|robots\.txt|sitemap\.xml|sw\.js|services\/[^/]+\.(?:webp|svg|png|jpe?g|avif|ico)|documents\/[^/]+\.docx)(?:\/|$)/.test(pathname);
  const documentRequest = (request.method === "GET" || request.method === "HEAD")
    && (request.headers.get("accept")?.includes("text/html") || request.headers.get("rsc") === "1");
  if (!maintenanceBypass && (documentRequest || request.method === "POST")) {
    const settings = await getSiteSettings();
    if (settings.maintenanceEnabled) {
      if (request.method === "POST") {
        return new NextResponse("Сайт на техническом обслуживании. Позвоните или напишите нам.", {
          status: 503,
          headers: {
            "Cache-Control": "private, no-store, no-transform",
            "Content-Type": "text/plain; charset=utf-8",
            "Retry-After": "3600",
            "X-Robots-Tag": "noindex, nofollow",
          },
        });
      }
      const destination = request.nextUrl.clone();
      destination.pathname = "/maintenance";
      destination.search = "";
      return NextResponse.rewrite(destination);
    }
  }

  // Server Actions enforce their own factors/geo; an HTTP redirect here breaks their POST transport.
  if (request.nextUrl.pathname.startsWith("/admin") && request.method !== "POST") {
    const session = await readSession(request.cookies.get(SESSION_COOKIE_NAME)?.value);
    if (!session) return NextResponse.redirect(new URL("/login", request.url));
  }

  const publicAsset = /^(?:\/api\/uploads\/services\/[^/]+\.(?:png|jpe?g|webp|avif)|\/logo\.(?:png|webp|svg)|\/icon\.png|\/apple-touch-icon\.png|\/sw\.js|\/robots\.txt|\/sitemap\.xml|\/manifest\.webmanifest|\/\.well-known\/security\.txt|\/documents\/[^/]+\.docx|\/services\/[^/]+\.(?:webp|svg|png|jpe?g|avif|ico))$/.test(pathname);
  if (publicAsset) {
    const publicRoute = ["/robots.txt", "/sitemap.xml", "/manifest.webmanifest"].includes(pathname)
      || pathname.startsWith("/api/uploads/services/");
    const publicFile = publicRoute ? undefined : await stat(path.join(process.cwd(), "public", pathname)).catch(() => undefined);
    if (publicRoute || publicFile?.isFile()) return NextResponse.next({ request: { headers: requestHeaders } });
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const analyticsConnections = analyticsPath(pathname) !== null ? " https://mc.yandex.ru https://mc.yandex.com" : "";
  const policy = `default-src 'self'; script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${miniShell ? ' https://telegram.org' : ''}; style-src 'self' 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:${analyticsConnections}; font-src 'self'; connect-src 'self'${analyticsConnections}; worker-src 'self'; manifest-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors ${miniShell ? "'self' https://web.telegram.org" : "'none'"}; form-action 'self'; upgrade-insecure-requests`;
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", policy);
  response.headers.set("Cache-Control", "private, no-store, no-transform");
  if (miniShell || /^\/api\/(?:telegram|admin\/telegram)(?:\/|$)/.test(pathname)) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
