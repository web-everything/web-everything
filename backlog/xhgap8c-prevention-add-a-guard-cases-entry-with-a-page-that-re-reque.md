---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:tests/a11y/sitemap-routes.ts", "we:tests/a11y/__tests__/sitemap-routes.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add a GUARD_CASES entry with a page that re-requests every 200 ms and expects a refusal. In the c… (from web-everything/web-everything#8042 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:tests/a11y/sitemap-routes.ts:313` — Add a GUARD_CASES entry with a page that re-requests every 200 ms and expects a refusal. In the code, return null after a timeout only when an open EventSource explains it, otherwise report 'the network never got quiet'. As a class guard, require a test for the default branch of any gate that catches a timeout and continues.
2. `we:tests/a11y/sitemap-routes.ts:270` — Use one shared helper for printing addresses in gate messages that keeps query names and masks their values, with a unit test that a token value never appears in any returned problem text.
3. `we:tests/a11y/sitemap-routes.ts:314` — Add a deterministic browser regression test that establishes initial network idle, starts a hanging component request during settling, and asserts that the guard reports that request; gate changes on this test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8042@c69886ba22ae66673cda1b24c28eab5004beb2f2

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
