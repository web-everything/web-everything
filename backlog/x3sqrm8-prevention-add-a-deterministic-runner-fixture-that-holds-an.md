---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/__tests__/static-selection-edges.test.mjs"]
dateOpened: "2026-12-29"
tags: []
---

# Prevention — Add a deterministic runner fixture that holds an import pending through a timeout, then verifies… (from web-everything/web-everything#8160 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/__tests__/static-selection-edges.test.mjs:458` — Add a deterministic runner fixture that holds an import pending through a timeout, then verifies no further report iteration occurs and the next case observes restored argv, environment, and mocks.
2. `we:scripts/lib/__tests__/static-selection-edges.test.mjs:456` — Add a deterministic timeout regression test in this file, run by the existing test gate, asserting that iteration stops and argv, environment, spies, and module mocks are restored before a subsequent case.
3. `we:scripts/lib/__tests__/static-selection-edges.test.mjs:456` — Add a deterministic isolated-runner regression test that forces timeout during import and checks loop termination, cleanup, and subsequent-case isolation.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8160@7d27d769807f9b15d85935c0a814d94650069664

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
