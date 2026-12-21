---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/gate-ledger-window.mjs", "we:scripts/operations/__tests__/gate-ledger-window.test.mjs"]
dateOpened: "2026-12-21"
tags: []
---

# Prevention — Add the named invalid-timestamp regression test to we:scripts/operations/__tests__/gate-ledger-wi… (from web-everything/web-everything#7894 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/gate-ledger-window.mjs:13` — Add the named invalid-timestamp regression test to we:scripts/operations/__tests__/gate-ledger-window.test.mjs and run it in the existing test gate.
2. `we:scripts/operations/gate-ledger-window.mjs:13` — Add a parameterized regression test using otherwise valid rotation records with missing, malformed, and invalid timestamps, asserting rejection before exemption.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7894@d755583d1f32014198da3b910dd6bedf29074a62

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
