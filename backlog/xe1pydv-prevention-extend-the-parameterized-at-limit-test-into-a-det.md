---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/conveyor/fix-procedure.mjs", "we:scripts/operations/__tests__/fix-run-borrowed-fix-end.test.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs", "we:scripts/conveyor/__tests__/fix-procedure.test.mjs"]
dateOpened: "2026-12-30"
tags: []
---

# Prevention — Extend the parameterized at-limit test into a deterministic exception matrix covering conflicts a… (from web-everything/web-everything#8194 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:1243` — Extend the parameterized at-limit test into a deterministic exception matrix covering conflicts and send-backs, and run it in the existing test gate.
2. `we:scripts/operations/fix-run.mjs:1252` — Add the three missing rows (mergeable CONFLICTING, an open send-back, reviewDecision CHANGES_REQUESTED) to the existing it.each 'keeps the new work at the advisory limit when there is also %s'. For the class: a mutation check in the gate that drops each operand of a changed boolean condition and requires a named test to fail.
3. `we:scripts/operations/fix-run.mjs:1754` — Add a case to we:fix-run-pay-debt-cli.test.mjs with a thread at the round limit, asserting that --pay-debt prints atLimit: true and that the real fix-begin answers advisory-limit. For the class: one shared builder and parser for the pay-debt answer, with a round-trip test over all its fields.
4. `we:scripts/conveyor/fix-procedure.mjs:773` — Have fix-begin ask for the round limit from the thread itself, not only when a debt was just paid, with a test that calls fix-begin twice at the limit and expects advisory-limit both times. If one refusal is the intended design, pin that in a named test instead.
5. `we:scripts/operations/__tests__/fix-run-borrowed-fix-end.test.mjs` — Extend the parameterized advisory-limit regression test with conflict and send-back fixtures and run it in the required test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8194@afd92e92a616b182d1076d4c401235919ddd7840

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
