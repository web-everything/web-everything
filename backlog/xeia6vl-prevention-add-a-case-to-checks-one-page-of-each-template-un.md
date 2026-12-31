---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:src/plugs.njk", "we:tests/a11y/__tests__/sitemap-routes.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a case to 'checks one page of each template under /capabilities/' that includes /capabilities… (from web-everything/web-everything#8253 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/a11y/sitemap-routes.ts:70` — Add a case to 'checks one page of each template under /capabilities/' that includes /capabilities/adapters/ itself and expects it to be checked on its own beside /capabilities/anchor/ and /capabilities/adapters/face/. For the class: a mutation run over we:tests/a11y/sitemap-routes.ts that fails on a surviving condition.
2. `we:src/plugs.njk:35` — Add a data-driven test asserting that every retired plug's rendered detail page visibly identifies its retired status.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8253@0dc9f78bbeb68b150a27ac115ac472ce33f3c51b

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
