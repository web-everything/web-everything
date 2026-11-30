---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/merge-gate-ci.mjs", "we:scripts/lib/__tests__/operator-hold-sticky.test.mjs", "we:scripts/operations/operator-controls-io.mjs", "we:scripts/lib/__tests__/merge-gate-ci.test.mjs", "we:scripts/operations/__tests__/operator-controls-io.test.mjs"]
dateOpened: "2026-11-29"
tags: []
---

# Prevention — Add an invariant test in merge-gate-hold-class tests: for every reason prefix that marks a person… (from web-everything/web-everything#7675 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/merge-gate-ci.mjs:318` — Add an invariant test in merge-gate-hold-class tests: for every reason prefix that marks a person-only hold (operator-hold:, human-only:), the output of deferCandidacyHoldsOnPrEvent(evaluatePrGates(...), {setting:'on'}) must stay blocking. Better still, make the merge-gate tests for new hold kinds go through the same composition we:merge-gate-check.mjs uses (a shared evaluate-for-event helper).
2. `we:scripts/lib/__tests__/operator-hold-sticky.test.mjs:83` — Add a runtime backstop at the shared label-write seams (labelProvider.setLabels / the gh pr edit wrapper): refuse any removal set that contains OPERATOR_HOLD_LABEL unless the caller is the future PR-HOLD-RELEASE op. Test it with a dynamically built removal set.
3. `we:scripts/operations/operator-controls-io.mjs:123` — Reclaim locks whose recorded owner pid is dead (or which have passed a TTL) before refusing. Add a named test that pre-creates a lock entry with a dead pid and asserts `hold` proceeds.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7675@5e0d400f866a153d0ee5cf680432831cd6a88c90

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
