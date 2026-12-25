---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:tests/a11y/__tests__/sitemap-routes.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add 400, 401, 403 and 429 to an it.each on routeAnswerProblem that expects 'The site failed to se… (from web-everything/web-everything#8042 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/a11y/sitemap-routes.ts:262` — Add 400, 401, 403 and 429 to an it.each on routeAnswerProblem that expects 'The site failed to serve it'. For the class, run boundary mutation testing (for example Stryker) on the gate helper files, so a surviving comparison change fails the check.
2. `we:tests/a11y/sitemap-routes.ts:273` — Check page.url() again after the axe scan and after the smoke assertions, and add a delayed-refresh case to the 'route guard refuses HTTP and browser redirects' browser test. A static check that refuses a non-zero meta refresh in site templates would cover the meta form deterministically.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8042@7d3626e73ae5892261d5a46ce30e6b417c8deca3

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
