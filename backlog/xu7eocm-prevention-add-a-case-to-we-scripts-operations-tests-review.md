---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-pr.mjs", "we:scripts/lib/red-team-gate.mjs", "we:scripts/operations/__tests__/review-red-team-answer-whole.test.mjs", "we:scripts/operations/__tests__/review-pr.test.mjs", "we:scripts/lib/__tests__/red-team-gate.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Add a case to we:scripts/operations/__tests__/review-follow-ups.test.mjs with the skip setting on… (from web-everything/web-everything#8200 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-pr.mjs:3186` — Add a case to we:scripts/operations/__tests__/review-follow-ups.test.mjs with the skip setting on: correctness returns one ordinary finding that bounces without the lighter rule, and security returns `{ summary }` with no list. Assert verdict `changes` and `followUps` undefined. For the whole class, a mutation gate on changed lines of the review policy files would flag a consumer that no test pins.
2. `we:scripts/lib/red-team-gate.mjs:113` — Add the isolated unknown-value case and a deterministic mutation check that replacing the non-'none' predicate with an explicit 'possible' predicate reddens that test.
3. `we:scripts/operations/__tests__/review-red-team-answer-whole.test.mjs:50` — Add a deterministic table-driven parser test for single unknown and empty Security values, asserting couldBeSecurity is true.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8200@e8a581c26ee3cad9a2e1d6fc73264d6b33f42352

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
