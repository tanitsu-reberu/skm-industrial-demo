import "server-only";

import { createHash, timingSafeEqual } from "node:crypto";

export function allowsAdminNetwork(headers: Pick<Headers, "get">) {
  const configuredToken = process.env.ADMIN_GEO_PROXY_TOKEN;
  if (configuredToken === undefined) return process.env.NODE_ENV !== "production";

  const proxyToken = headers.get("x-skm-geo-token");
  if (!/^[a-zA-Z0-9_-]{43,128}$/.test(configuredToken) ||
      !proxyToken) {
    return false;
  }

  const expected = Buffer.from(configuredToken);
  const received = Buffer.from(proxyToken);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return false;
  if (headers.get("x-skm-country") === "RU") return true;

  // One dedicated owner VPN exit on the canonical site. This only grants
  // network eligibility. The existing sign-in and session checks still apply.
  const ip = headers.get("x-skm-client-ip");
  if (!ip || headers.get("host") !== "service-skm.ru") return false;
  return createHash("sha256").update(ip).digest("hex") ===
    "ea9dbd1d6a6c5fa451976558713d75ca5983b3c779eb359a25b05471edfe19ad";
}
