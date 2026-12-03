# Telegram SDK integrity

The Mini App loads the official Telegram SDK with SHA-384 Subresource Integrity and crossorigin=anonymous. The current endpoint supplies Access-Control-Allow-Origin: *. The browser rejects bytes whose hash differs from the reviewed version.

Run npm run sdk:check-telegram before each release. It verifies SHA-256, the layout SHA-384 digest and CORS. When Telegram changes the unversioned script URL, review the new SDK, update both digests, build and test in Telegram, then deploy. Until that update the browser blocks the changed SDK and the fallback remains available. Do not remove integrity to work around an update.

The remote SDK availability and timely review of upstream updates remain operational dependencies.
