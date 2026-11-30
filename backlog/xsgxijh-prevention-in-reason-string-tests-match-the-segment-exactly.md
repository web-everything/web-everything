---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/drain-queue-safety-same-head-retry.test.mjs", "we:docs/agent/merge-queue-switch.md"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — In reason-string tests, match the segment exactly up to its terminator (for example toMatch(/; re… (from web-everything/web-everything#7715 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/drain-queue-safety-same-head-retry.test.mjs:200` — In reason-string tests, match the segment exactly up to its terminator (for example `toMatch(/; read failure: [^;]*; main run/)` with an equality check on the captured segment), not substring containment. A review prompt: when a doc says 'X only when Y', there should be a test for not-Y that checks X is absent.
2. `we:docs/agent/merge-queue-switch.md:253` — Add a deterministic budget-exhaustion precedence test to the required test suite.
3. `we:docs/agent/merge-queue-switch.md:251` — Add deterministic complete-reason assertions for fixtures containing the promised surrounding details.
4. `we:docs/agent/merge-queue-switch.md:253` — Add the two named regression tests and require a guarantee-to-test mapping for new behavioral promises, with a deterministic check that referenced test names exist.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7715@95eea0812e5f15a6e3e108c38d402c20144c3a4d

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
