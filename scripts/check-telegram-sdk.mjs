import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

const SOURCE = "https://telegram.org/js/telegram-web-app.js";
const PIN = new URL("./telegram-sdk.sha256", import.meta.url);

const expected = (await readFile(PIN, "utf8")).trim().split(/\s+/)[0];
if (!/^[0-9a-f]{64}$/.test(expected)) {
  console.error("Telegram SDK pin file is malformed.");
  process.exitCode = 1;
} else {
  const response = await fetch(SOURCE, { redirect: "error", signal: AbortSignal.timeout(20000) });
  if (!response.ok) {
    console.error(`Telegram SDK check failed: HTTP ${response.status}.`);
    process.exitCode = 1;
  } else {
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 1000 || bytes.length > 524288) {
      console.error(`Telegram SDK check failed: unexpected size ${bytes.length}.`);
      process.exitCode = 1;
    } else {
      const actual = createHash("sha256").update(bytes).digest("hex");
      if (actual !== expected) {
        console.error("Pinned Telegram SDK changed; review before deploying.");
        console.error(`expected ${expected}`);
        console.error(`actual   ${actual}`);
        process.exitCode = 1;
      } else {
        const layout = await readFile(new URL("../app/telegram/layout.tsx", import.meta.url), "utf8");
        const integrity = "sha384-" + createHash("sha384").update(bytes).digest("base64");
        if (!layout.includes('integrity="' + integrity + '"') || response.headers.get("access-control-allow-origin") !== "*") {
          throw new Error("Telegram SDK integrity or CORS mismatch");
        }
        console.log(`Telegram SDK hash matches pin (${bytes.length} bytes).`);
      }
    }
  }
}
