# Telegram WebApp SDK: pinning decision and update runbook

## Current state

`app/telegram/layout.tsx` loads:

```text
https://telegram.org/js/telegram-web-app.js
```

The script is 127770 bytes, served with `Access-Control-Allow-Origin: *`,
`ETag`, and `Cache-Control: max-age=345600`; there is no versioned URL.

## Why not SRI on the remote URL

SRI would pin today's bytes, but Telegram updates the same URL. The next update
would be blocked by the browser and break the Mini App. A remote SRI pin is
therefore not a durable production control; it shifts the failure to a future
deploy.

## Why local vendoring is not enabled by default

A local copy is technically feasible (the script communicates with
`https://web.telegram.org` and has no same-origin dependency), but:

- the script has no explicit redistribution license header;
- Telegram clients vary, and the copy must be tested in Web/Desktop/iOS/Android;
- an outdated copy can silently lack new WebApp APIs.

Do not commit or self-host the file until the owner confirms the license and
completes a real-client staging test. This is a product/legal decision, not a
pure code change.

## Compensating control

`npm run sdk:check-telegram` fetches the current script, bounds its size, and
compares SHA256 with `scripts/telegram-sdk.sha256`. Run it in CI and before a
release. A mismatch is a review gate, not an automatic update.

Current pin (2026-12-02):

```text
BAA788A6F686F4238DB1B82CE8E76470930AF7411B18B521EBB95A2C1480A267
```

## Update procedure (when the hash changes)

1. Fetch the new script in an isolated environment; record size and SHA256.
2. Diff against the previous copy; review new endpoints/domains and any
   `postMessage` target changes.
3. Test in Telegram Web, Desktop, iOS and Android on a staging bot:
   `initData`, theme, BackButton, viewport, close, `ready()`.
4. Update `scripts/telegram-sdk.sha256` in a dedicated PR; record the date.
5. Deploy during a low-traffic window; keep the previous hash for rollback.

## Residual risk

Until the local pinned copy is approved, a compromise of
`telegram.org/js/telegram-web-app.js` can execute in the Mini App origin and
access the in-memory owner bearer. CSP limits script sources to `self` and
`https://telegram.org`, but that does not protect against a compromised allowed
source. Treat this as an accepted, monitored risk.
