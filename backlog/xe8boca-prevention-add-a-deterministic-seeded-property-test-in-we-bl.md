---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md", "we:blocks/renderers/jsx/render-strategy/crossStrategy.ts", "we:blocks/renderers/jsx/render-strategy/__tests__/crossStrategy.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a deterministic seeded property test in we:blocks/__tests__/unit/renderers/crossStrategy.test… (from web-everything/web-everything#8346 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:67` — Add a deterministic seeded property test in we:blocks/__tests__/unit/renderers/crossStrategy.test.ts that requires all four context categories and asserts source preservation or an explicit diagnostic.
2. `we:backlog/8780-jsx-converter-sources-it-still-converts-wrongly-without-a-word.md:56` — A standards check that compares the row ids in the card's open tables with the ids in the test names of the named test file: a row with a test must leave the table, and the card cannot close while a row has none.
3. `we:blocks/renderers/jsx/render-strategy/crossStrategy.ts:454` — Add converted nested loops and conditions to the existing expectSteady timing cases, and give lower a depth limit with a diagnostic, as lift has with DEEPEST.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8346@42005377e329270f89514e488c51915e5d4955ad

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
