---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:conformance-vectors/record-treemap.vectors.ts", "we:conformance-vectors/record-treemap-harness-contract.md", "we:conformance-vectors/__tests__/record-treemap.vectors.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a named vector asserting null without a grouped box and include it in the existing suite gate. (from web-everything/web-everything#8333 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:conformance-vectors/record-treemap.vectors.ts:671` — Add a named vector asserting null without a grouped box and include it in the existing suite gate.
2. `we:conformance-vectors/record-treemap.vectors.ts:671` — Add a case with max-boxes 3 where a record in "other" has a hidden child, asking otherSays, otherAmountIfAny, nowhere and sameWhateverHidden, with a sample "counts the hidden amount in the box for others". Add a suite test that every key holding an amount is asked by at least one case with a hidden amount that reaches it.
3. `we:conformance-vectors/record-treemap-harness-contract.md:992` — In the sample test, compare the listed keys with the full set of broken keys, or require an explicit mark on a line that lists only some of them, so that a dropped key fails the suite.
4. `we:conformance-vectors/record-treemap-harness-contract.md:119` — Add a permitted variant to the model that draws no amount in "other" and assert that it passes both new cases. Name a fixed field in which a driver reports that it put in the expected amount, and let the runner check it.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8333@cd8c6f5dab839dafa99fb395060e337e33f599ec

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
