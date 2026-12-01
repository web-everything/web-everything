---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/rewaive-plan.mjs", "we:scripts/operations/__tests__/rewaive-plan.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a stdout assertion for the recovery guidance to the text-mode test, and apply a review lens t… (from web-everything/web-everything#7734 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/rewaive-plan.mjs:138` — Add a stdout assertion for the recovery guidance to the text-mode test, and apply a review lens that operator-facing messages are asserted on the rendered output.
2. `we:scripts/operations/__tests__/rewaive-plan.test.mjs:299` — Make the override observably different (return `[]` and expect `basis-not-waived`, or use a spy and assert it was called). The review lens is that an injection test must use a value distinct from the default.
3. `we:scripts/operations/__tests__/rewaive-plan.test.mjs:293` — Create a stub `we:waive-request.mjs` in the fixture and show that the clean-log control does call `spawn`. The review lens is that every not-called assertion needs a reachable-call control.
4. `we:scripts/operations/rewaive-plan.mjs` — A PR-body gate that requires a receipt for each Acceptance item that is not a named test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7734@0a3ca74bc415afd21f1942f6fed5f4752727431b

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
