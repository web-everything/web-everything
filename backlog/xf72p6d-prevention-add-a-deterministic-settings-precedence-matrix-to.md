---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/merge-gate-ci.test.mjs", "we:scripts/merge-gate-check.mjs", "we:scripts/lib/merge-gate-ci.mjs", "we:scripts/lib/merge-gate-hold-class.mjs", "we:scripts/__tests__/merge-gate-check.test.mjs", "we:scripts/lib/__tests__/merge-gate-hold-class.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a deterministic settings-precedence matrix to the unit-test gate, using conflicting valid val… (from web-everything/web-everything#8237 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/merge-gate-ci.test.mjs` — Add a deterministic settings-precedence matrix to the unit-test gate, using conflicting valid values across layers so defaults cannot mask an ignored layer.
2. `we:scripts/merge-gate-check.mjs:181` — Give headIsCardOnly a `log` option, pass a silent one here, and add a case to 'never prints the text of a read error' where the commit belongs to the PR and the net-diff git read throws.
3. `we:scripts/lib/merge-gate-ci.mjs:138` — Add a unit test that passes a redTeamThread reason containing a newline and an escape character and asserts that exactly one line is printed.
4. `we:scripts/lib/merge-gate-hold-class.mjs:33` — Add a hold-class test with a fail-closed red-team row that carries the waiting reason, asserting admission class `real` and no mergeGateReviewHold.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8237@a36f0f63f3f3c95bfe14f9b88d79601d98725082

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
