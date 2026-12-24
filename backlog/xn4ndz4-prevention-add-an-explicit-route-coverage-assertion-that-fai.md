---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/3122-remediate-the-10-red-warn-only-we-docs-a11y-routes-completin.md", "we:tests/a11y/sitemap-routes.ts", "we:tests/a11y/__tests__/sitemap-routes.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add an explicit route-coverage assertion that fails when intended pages are omitted, pair it with… (from web-everything/web-everything#7973 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/3122-remediate-the-10-red-warn-only-we-docs-a11y-routes-completin.md:28` — Add an explicit route-coverage assertion that fails when intended pages are omitted, pair it with named browser assertions for the repaired properties, and run those checks in CI.
2. `we:tests/a11y/sitemap-routes.ts:43` — Deterministic gate: run we:tests/a11y/rendered-site-a11y.spec.ts in CI, make fetchSitemapPaths fail hard (with a sufficient read limit) instead of returning [], and add each route measured clean to ENFORCED_ROUTES. The PR says the CI and sitemap repairs will be separate work, but I did not find or confirm filed cards for them; card 3122 stays open for the promotion.
3. `we:backlog/3122-remediate-the-10-red-warn-only-we-docs-a11y-routes-completin.md:28` — Add a CI gate with explicit route coverage assertions and named browser tests for the repaired guarantees; fail when expected routes are skipped. Track the known remaining action-button violations separately so they do not suppress checks on repaired elements.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7973@bdf4f90cfe4fe633b8601c97e4f13bce572fed1f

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
