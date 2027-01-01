---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic parameterized regression test covering raw interpolation markers adjacent to… (from web-everything/web-everything#8346 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:1115` — Add a deterministic parameterized regression test covering raw interpolation markers adjacent to JavaScript string escapes, asserting unchanged source and an interpolation-in-code diagnostic.
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:895` — Add a deterministic test in we:blocks/__tests__/unit/renderers/crossStrategy.test.ts that measures the inspected range and asserts it never exceeds LONGEST_INTERPOLATION.
3. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:630` — One helper that writes every attribute value and refuses a `"`, used for `condition` and `from`, with a test such as `{use("a")}` stays as it is with a diagnostic. To be filed as a row of card 8780.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8346@f3272337def460ae0949bcf249840c9369f2addd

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
