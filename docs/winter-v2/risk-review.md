# SKM Winter v2 — remaining risk and software fixes

The nine confirmed integration defects and scroll-coordinate defect have executable regression coverage in `tests/winter-v2-regressions.test.cjs`. This is a software-fix result, not completed PR7 acceptance.

- **Hat continuity:** shared hierarchy and analytic tests provide structural evidence only. Computed CSS transforms, interrupted easing, raster gaps, DPR clipping and CLS still require browser evidence.
- **Coordinates:** both engines use event-invalidated geometry batches and compensate the cached canvas origin. Both versions clip internal scroll ancestors/visual viewport and suppress unsupported geometry; v2 additionally rescans candidates on scroll. Bound: 64 active surfaces, 32 ancestors each. CPU cost must be measured on phones; no performance PASS is claimed.
- **Protected content:** v2 intersects independent rect exclusions so overlapping masks cannot reveal protected content. Cache is bounded at 256 references; excess protected nodes suppress the scene instead of leaving content unmasked. A browser coverage/raster check remains necessary.
- **Mass/lifecycle:** removal detaches clear references; clear decays current bins/pending through resize; profile reduction exports mass explicitly; route cleanup records one bounded final ledger. Node regressions cover these paths and real LRU selection. Five-minute heap and saturation traces remain pending.
- **First action:** canvas remains inert; decorative event handlers do not cancel native events. Browser menu/contact flow, touch fling/toolbar and keyboard/screen-reader behavior still need acceptance. Server/auth/db/mail/Telegram product modules were not changed.
- **Rollback:** public flags default off and select complete v1 branches, independently for hat/physics. They require a new build; runtime env edits alone do not modify an existing client bundle. Existing settings and dirty user work must be preserved.

`tSteady` remains null without measured convergence windows. Neither simulated elapsed time nor passing profile math proves visible steady density. Physical iPhone/Android, CPU/INP/heap, axe/VoiceOver/TalkBack, AppAudit and broad security/transport results belong to their actual evidence owners. Missing evidence is pending, never PASS.


Round 1 correction supersedes the earlier per-paint measurement approach: rect/style results and common ancestors/masks are shared, quiet fallback is 800ms, invalidated selection is limited to 10Hz, and CSS/inner-scroll changes update affected geometry selectively. Real resize/mutation remains a layout invalidation. Executable fixtures count actual DOM calls rather than debug lookup totals. Clear is monotone active time: hidden/modal pauses do not grow mass, complete the timeline or export dust; both renderer RAF callback orders are tested. This closes the three supplied software reproductions, subject to independent review; physical CPU/INP/heap and raster risks remain pending.
