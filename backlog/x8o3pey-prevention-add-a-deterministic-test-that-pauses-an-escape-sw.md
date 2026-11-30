---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:docs/agent/testing/bounded-verify-selection-and-ceiling-recovery.md"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Add a deterministic test that pauses an escape sweep and asserts the announcement is already obse… (from web-everything/web-everything#7701 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:docs/agent/testing/bounded-verify-selection-and-ceiling-recovery.md:17` — Add a deterministic test that pauses an escape sweep and asserts the announcement is already observable while the outcome remains absent.
2. `we:docs/agent/testing/bounded-verify-selection-and-ceiling-recovery.md:21` — Add deterministic cases in we:scripts/lib/__tests__/tree-kill-unverified.test.mjs named `successful pipe holders remain signalled`, `unreadable notifications preserve sweep order`, and `admission slot remains held until kill settlement`, asserting signal targets, ordered events, and slot ownership respectively.
3. `we:docs/agent/testing/bounded-verify-selection-and-ceiling-recovery.md:21` — Add a deterministic slot-lifetime regression test with controlled watchdog settlement and run it in the existing test gate.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7701@95aa9b427f56d2f365c03ed82fd0d0786999585b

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
