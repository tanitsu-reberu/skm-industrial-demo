import type { NextConfig } from "next";
import { accessSync, constants, existsSync } from "node:fs";

// The production container may mount .next read-only. Check at startup,
// keeping Next's normal disk cache on hosts that can actually write to it.
function canCacheImagesOnDisk() {
  const parent = [".next/cache/images", ".next/cache", ".next"].find(existsSync);
  if (!parent) return true;
  try {
    accessSync(parent, constants.W_OK | constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

const nextConfig: NextConfig = {
  reactCompiler: true,
  poweredByHeader: false,
  images: {
    formats: ["image/avif", "image/webp"],
    ...(canCacheImagesOnDisk() ? {} : { maximumDiskCacheSize: 0 }),
    minimumCacheTTL: 31536000,
  },
  serverExternalPackages: ["@libsql/client", "pg", "ssh2"],
  experimental: {
    serverActions: {
      // Photos use /api/admin/services/uploads; ordinary actions stay small.
      bodySizeLimit: "1mb",
    },
  },
  async redirects() {
    return [{
      source: "/:path*",
      has: [{ type: "host", value: "www.service-skm.ru" }],
      destination: "https://service-skm.ru/:path*",
      permanent: true,
    }, {
      source: "/services/chistka-i-dezinfekciya-ventilyacii-fankoylov",
      destination: "/services/chistka-ventilyacii-i-fankoylov",
      permanent: true,
    }];
  },
  async headers() {
    // Dynamic HTML carries a per-request nonce and is always private/no-store in
    // proxy.ts. Do not add shared-cache headers for HTML here: a cached nonce
    // would not match the next request's CSP header.
    const publicMetadataCache = {
      key: "Cache-Control",
      value: "public, max-age=0, s-maxage=300, stale-while-revalidate=60",
    };
    const immutableAssetCache = {
      key: "Cache-Control",
      value: "public, max-age=31536000, immutable",
    };

    const privatePageCache = { key: "Cache-Control", value: "private, no-store, no-transform" };

    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        source: "/:path((?!telegram(?:/|$)).*)",
        headers: [{ key: "X-Frame-Options", value: "DENY" }],
      },
      {
        source: "/telegram/:path*",
        headers: [privatePageCache, { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cross-Origin-Opener-Policy", value: "unsafe-none" },
          { key: "Cross-Origin-Embedder-Policy", value: "unsafe-none" }],
      },
      {
        source: "/login",
        headers: [privatePageCache],
      },
      {
        source: "/admin/:path*",
        headers: [privatePageCache],
      },
      {
        source: "/api/session",
        headers: [privatePageCache],
      },
      {
        source: "/robots.txt",
        headers: [publicMetadataCache],
      },
      {
        source: "/sitemap.xml",
        headers: [publicMetadataCache],
      },
      {
        source: "/_next/static/css/:path*",
        headers: [immutableAssetCache],
      },
      {
        source: "/_next/static/chunks/:path*",
        headers: [immutableAssetCache],
      },
      {
        source: "/_next/static/:path*",
        headers: [immutableAssetCache],
      },
      {
        source: "/_next/image",
        headers: [immutableAssetCache],
      },
      {
        source: "/logo.png",
        headers: [immutableAssetCache],
      },
      {
        source: "/logo.webp",
        headers: [immutableAssetCache],
      },
      {
        source: "/logo.svg",
        headers: [immutableAssetCache],
      },
      {
        source: "/services/:asset.svg",
        headers: [immutableAssetCache],
      },
      {
        source: "/services/:asset.webp",
        headers: [immutableAssetCache],
      },
      {
        source: "/favicon.ico",
        headers: [immutableAssetCache],
      },
      {
        source: "/apple-touch-icon.png",
        headers: [immutableAssetCache],
      },
      {
        source: "/icon.png",
        headers: [immutableAssetCache],
      },
      {
        // Service worker всегда должен обновляться сразу — без долгого кэша.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
