---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Extend the deterministic round-trip test gate with valid numeric-literal forms, including separat… (from web-everything/web-everything#8071 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:112` — Extend the deterministic round-trip test gate with valid numeric-literal forms, including separators in scientific mantissas, and assert both successful parsing and equal evaluated values.
2. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:500` — Add the case '\uE0000\uE001' to the it.each of 'leaves a character for private use where it stands'. For the whole class, run a mutation test over the changed lines of we:blocks/renderers/jsx/render-strategy/crossStrategy.ts as a gate, so a guard whose removal keeps the suite green is reported.
3. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:501` — Add a case with 11 or more kept loops and a digit after each one. The same mutation-test gate on changed lines would catch this whole class.
4. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:408` — Treat `use` as a page name whenever the body holds a resource directive, and add a named test. A test that runs each directive pair with row names taken from the identifiers `lift` emits would guard the class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8071@22b739c02fb12c43f0657c26b04199eb232e49b1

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
