---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/verify-dispatch.mjs", "we:scripts/__tests__/verify-lane-local.test.mjs", "we:scripts/verify-lane.mjs", "we:scripts/conveyor/__tests__/verify-dispatch.test.mjs", "we:scripts/__tests__/verify-lane.test.mjs"]
dateOpened: "2026-12-02"
tags: []
---

# Prevention — Use incremental UTF-8 decoding and add a deterministic test splitting the execution marker at eve… (from web-everything/web-everything#7771 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/verify-dispatch.mjs:643` — Use incremental UTF-8 decoding and add a deterministic test splitting the execution marker at every byte boundary, asserting the effective ceiling and gate-start notification.
2. `we:scripts/__tests__/verify-lane-local.test.mjs` — Independently parameterize routing and admission ownership in the existing test matrix and run it as a required regression test.
3. `we:scripts/conveyor/verify-dispatch.mjs:580` — Add a named test to we:verify-dispatch.test.mjs, 'PHASE-BUDGET-1 an extension that cannot be recorded kills the gate'. It should pass onExtension: () => { throw new Error('x') } to the existing fixture, then assert that the promise rejects with 'budget extension could not be recorded' and that elapsed time is far below the child's lifetime. For the whole class, add a review lens or check:standards rule: every new catch block that kills a process or rejects with a fail-closed error needs a test that reaches it.
4. `we:scripts/verify-lane.mjs:877` — Add a parameterized ownership regression test covering both dispatched and ordinary invocations, with identical-content marker replacement before both budget writes and a byte-identical replacement-marker assertion.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7771@675f7109ac1a0ce8213266cb6cda7aa6c759324d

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
