---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs", "we:scripts/conveyor/review-referral-hold.mjs", "we:scripts/conveyor/__tests__/reconcile-core.test.mjs", "we:scripts/conveyor/__tests__/review-referral-hold.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — A changed-line mutation check on dispatch predicates, as the new card xm4p8q6 describes. Meanwhil… (from web-everything/web-everything#7564 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:
1. `we:scripts/conveyor/reconcile-core.mjs:1837` — A changed-line mutation check on dispatch predicates, as the new card xm4p8q6 describes. Meanwhile add a table test that falsifies each of the four conditions one at a time on an over-cap head.
2. `we:scripts/conveyor/review-referral-hold.mjs:723` — Export a single head-coverage helper from a shared module for both the planner and the hold decision, or add a parity table test that runs every verdict-comment shape through both. File as a backlog item.
3. `we:scripts/conveyor/reconcile-core.mjs:1837` — Add a table test with one case per clause, above the round cap, asserting that no `referral-hold-resumed` row is planned. As a durable gate, run changed-line mutation checks on every predicate that bypasses a cap or gate. The new card xm4p8q6 asks for mutation checks only on diagnostic-text predicates, so this needs filing or widening that card.

Already tracked on open cards (recorded there as "Also raised by", not refiled): finding 4 → #5473, finding 5 → #5473, finding 6 → #5360, finding 7 → #5360.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7564@26b7453e9c0f27a4bc4fb39c9e4007a46f0105e9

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
