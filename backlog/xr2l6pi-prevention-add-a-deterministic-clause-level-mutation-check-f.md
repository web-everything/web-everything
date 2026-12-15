---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/__tests__/fix-sendback-pending-route.test.mjs", "we:scripts/conveyor/reconcile-fix-dispatch.mjs", "we:scripts/conveyor/__tests__/reconcile-fix-dispatch.test.mjs"]
dateOpened: "2026-12-15"
tags: []
---

# Prevention — Add a deterministic clause-level mutation check for the pendingExemptRoute arms: delete each conj… (from web-everything/web-everything#7867 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/__tests__/fix-sendback-pending-route.test.mjs:182` — Add a deterministic clause-level mutation check for the pendingExemptRoute arms: delete each conjunct in turn and require a named test to redden, with an explicit allowlist for equivalent mutants such as the joined-head regex and the open-id trim.
2. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:205` — Add the named negative test and a targeted mutation gate that removes the mode condition and requires that test to fail.
3. `we:scripts/conveyor/reconcile-fix-dispatch.mjs:205` — Add the negative-mode test and a targeted mutation gate that removes the mode comparison and requires that named test to fail.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7867@ba0906aa1b30b835d7f41011e1af5c989879ed98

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
