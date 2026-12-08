# SKM Winter v2 — evidence index

2026-12-08. Base HEAD: `863ee5d7cf682048097a79792d5afb1da080618e`; dirty working tree preserved. No production enablement, commit or deploy.

Acceptance is **incomplete**. Historical “PR1–PR7 complete” / full PASS claims are withdrawn. Executable fixtures establish the bounded software regressions below; they do not prove browser pixels, first-action UX, steady-state density or device performance.

| Acceptance | Current evidence and remaining work |
|---|---|
| A01 | Original SVG SHA256 preserved; existing derivative manifest tests pass. Human palette approval remains separate. |
| A02 | Existing analytic/source tests pass. They do not execute computed CSS transforms or prove raster overlap/clipping/CLS at DPR 1/2/3. Pending browser/device acceptance. |
| A03 | SSR/grapheme/reduced-motion/UI regressions pass. Real focus/AX/interaction acceptance remains pending. |
| A04 | Real off→on/RAF/profile tests pass. `tSteady` is null until measured; 120 seconds alone is not proof of steady state. Density/alpha capture and physical-device targets remain pending. |
| A05 | Confirmed slope tunnelling fixed by piecewise-linear first-root search; real physics and renderer regression tests pass. Boundary delivery to every exposed roof needs browser evidence. |
| A06 | Real controller tests cover clear/removal, clear/eviction, clear/resize with pending, profile mass export and route final ledger. Full acceptance still needs saturation and device traces. |
| A07 | Real 193 sequential / 65-visible selection and empty eviction reentry tests pass. Scroll anchoring uses actual DOM rects in both renderers, with executable two-direction/toolbar/viewport/canvas-origin fixtures. Real Safari toolbar/fling and layout trace remain pending. |
| A08 | Decorative handlers leave events uncancelled; a fixture click listener runs. Clear uses 450ms. Browser first-click/contact/menu/keyboard UX is not proven by Node fixtures. |
| A09 | Four independent flag combinations execute real choices; defaults off; legacy renderer works. Global-off/excluded routes tested in both versions. Protected renderer clips tested as canvas commands; route/browser coverage and axe remain pending. |
| A10 | Runtime resize/degradation caps and ledger regression pass. Retained surfaces <=192, active <=64, mask refs <=256 (overflow hides scene), ancestor traversal <=32. Cached geometry satisfies the idle read budget; physical CPU/heap/INP measurements remain pending. |
| A11 | Targeted tests 61/61, targeted ESLint and tsc exit 0. Parent owns AppAudit, broad auth/mail/Telegram and local browser canary. No physical mobile, axe, screen-reader or production evidence is claimed here. |

## Reproducible checks

- `node --test tests/winter-hat.test.cjs tests/snow-physics.test.mjs tests/motion-budget.test.cjs tests/ui-animation-regressions.test.cjs tests/winter-v2-regressions.test.cjs`: 61 pass, 0 fail, 0 skipped.
- `node node_modules/typescript/bin/tsc --noEmit`: exit 0.
- Targeted ESLint command and raw logs are listed in `C:/Users/admin/Documents/SKM-WINTER-FIXES-2026-12-08-6fcc1dff/implementation-summary.md`.
- Tests execute transpiled production modules with deterministic DOM/RAF boundaries; these boundaries do not emulate browser rendering or physical performance.

## Rollback / REL-01

`NEXT_PUBLIC_WINTER_HAT_V2=0` and `NEXT_PUBLIC_WINTER_PHYSICS_V2=0` select complete v1 implementations. Defaults are off. These are **build-time public flags**: changing runtime environment alone does not change an existing client bundle; a newly built artifact and separately authorized release are required. Hat and physics flags are independent. Global `snowEnabled` / intensity values are preserved; global off remains the existing complete-decoration switch. Local preference does not override global off.

V1 components originate from `git show 863ee5d`, including original art, sprites, accumulation/flurries and CSS animation rules; only component/import names, scoped CSS and bounded preference/clear/coordinate/route safety adapters differ. Rollback never means a blank disabled stand-in. No database changes/migrations are involved. Do not reset the shared dirty worktree to roll back: retain the backup and review an approved artifact. `863ee5d` is the reference baseline, not an instruction to discard user changes.


## Round 1 software corrections

Five added real-renderer regressions bring the targeted suite to 66/66 (0 skipped). Both versions use monotone active-time clear, exclude modal/hidden pause, and preserve bins/pending across real resize callbacks in both RAF orders with offset clocks. Shared rect/style batches replace unconditional per-paint reads. Idle fixture: max 1 actual roof read/s, 1 shared ancestor read/s, 0 canvas reads/s; v2 protected rects max 1 read/s. A moving subtree gets 15 reads in .5s while stable roofs/ancestor get 0. Ordinary document scroll uses cached deltas; sticky/fixed, inner scroll targets and motion use selective actual geometry. Canvas origin is invalidated on viewport/scroll/resize. Runtime CPU and raster acceptance are still pending. Raw final log: round1-fix-targeted-tests.log in the fixes artifact folder. Independent re-review remains with the parent.
