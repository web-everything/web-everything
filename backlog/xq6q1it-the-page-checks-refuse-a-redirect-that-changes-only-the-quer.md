---
kind: story
size: 1
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:tests/a11y/__tests__/sitemap-routes.test.ts"]
dateOpened: "2026-12-25"
tags: []
---

# The page checks refuse a redirect that changes only the query

we:tests/a11y/sitemap-routes.ts, routeAnswerProblem, compares origin and path of the final address, so a redirect from a page to the same path with a query passes, and the gates would check another page. Compare the query too. Test in we:tests/a11y/__tests__/sitemap-routes.test.ts: refuses a redirect that changes only the query. Found by the review of pull request 8042; before it no redirect was checked at all.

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

## Duplicate admission

No card covers the redirect check of the rendered-site gates; it is new with pull request 8042
