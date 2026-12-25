---
kind: story
size: 3
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:tests/a11y/rendered-site-a11y.spec.ts", "we:tests/a11y/__tests__/sitemap-routes.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a deterministic malformed-document regression test requiring rejection when valid and malform… (from web-everything/web-everything#8020 review)

Filed mechanically by the unattended review loop (#2749) — every finding below reduced web-everything/web-everything#8020's review (reviewed head `3256f3afad820ebf9c75db9070d2d8bb7b22a159`) to prevention-outstanding by naming a guard neither captured nor filed:

1. `we:tests/a11y/sitemap-routes.ts:183` — Add a deterministic malformed-document regression test requiring rejection when valid and malformed entries coexist, and validate the complete sitemap before extracting routes.
2. `we:tests/a11y/rendered-site-a11y.spec.ts:49` — Add a deterministic fixture-backed suite test with enforcement disabled and an accessible 404 response; require a nonzero result identifying the affected route.
3. `we:tests/a11y/rendered-site-a11y.spec.ts:49` — Add a unit test or check:standards rule that every spec looping over gatedRoutes() passes the page.goto status to routeAnswerProblem and asserts the result is null.
4. `we:tests/a11y/sitemap-routes.ts:163` — Add a named 'hangs' case to the it.each table, with the time limit injectable like maxBytes so the test stays fast, asserting that fetchSitemapPaths throws.
5. `we:tests/a11y/sitemap-routes.ts:183` — Add an 'entries that are not paths' case to the same it.each table, for example `&lt;loc&gt;undefined&lt;/loc&gt;`, asserting that the read throws.
6. `we:tests/a11y/rendered-site-a11y.spec.ts:49` — Add a deterministic regression test exercising the accessibility gate against a controlled error response in warn-only mode, and verify that removing the caller's assertion makes that named test fail.

## Acceptance

- [A1] **Executable** — TODO: a command that fails before this item lands and passes after.

Hint: a card that loosens a refusal needs two Must lines — what happens on error (refuse), and every input kind besides source code (docs, config, data) that the loosening must still treat cautiously.

Hint: For any receive or write endpoint, specify the body-size cap, rate limit, CSRF/origin check, and protection against abuse of state-resetting triggers; mirror each in the port test plan, or explain why it does not apply.

## Non-goals

- [N1] TODO: what this item deliberately does not do — or `n/a: <why>` when nothing is excluded.

## Edge cases this change must handle

One line per class: either the handling, or `n/a: <why>`.

1. **Untrusted text** — TODO: the handling, or n/a: <why>.
2. **Truncated reads** — TODO: the handling, or n/a: <why>.
3. **Shared state files** — TODO: the handling, or n/a: <why>.
4. **Fail closed** — TODO: the handling, or n/a: <why>.
5. **Identity scoping** — TODO: the handling, or n/a: <why>.
6. **State over time** — TODO: the handling, or n/a: <why>.
7. **Who wrote it** — TODO: the handling, or n/a: <why>.
