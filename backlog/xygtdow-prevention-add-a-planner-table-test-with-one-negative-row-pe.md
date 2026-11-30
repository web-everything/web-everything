---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/reconcile-core.mjs", "we:scripts/conveyor/__tests__/reconcile-core.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a planner table test with one negative row per non-rerun repair admitted by the predicate (Co… (from web-everything/web-everything#7699 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/reconcile-core.mjs:3222` — Add a planner table test with one negative row per non-rerun repair admitted by the predicate (CodeQL-only with a green required check) and a row where the checks were re-run externally. Scope the hold to heads that still have a red required check or an eligible rerun.
2. `we:scripts/conveyor/reconcile-core.mjs:3222` — Add a `credential-latch:` case where `timeoutRepairOwed` is false and `owedCiRerunRetry.eligible` is true, asserting the hold (or remove the clause if no such state is reachable). A mutation check over changed boolean operands would catch this class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7699@c81182723ed0b2929587bcf30242cdd408077ef6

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
