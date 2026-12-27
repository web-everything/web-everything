---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/__tests__/fix-run-borrow-dies.test.mjs", "we:scripts/operations/fix-run.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Extend the named test with deterministic assertions covering failure repair, result citation, and… (from web-everything/web-everything#8133 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/__tests__/fix-run-borrow-dies.test.mjs:37` — Extend the named test with deterministic assertions covering failure repair, result citation, and reporting both the filename and error message when sandbox restrictions prevent execution.
2. `we:scripts/operations/fix-run.mjs:149` — Add assertions to the existing new test for the repair-and-cite, blocked-test and explicit-override sentences. For the class, file a check:standards rule that requires every line of an exported agent-prompt constant such as SANDBOX_PREAMBLE to be matched by at least one literal assertion in its test file.
3. `we:scripts/operations/__tests__/fix-run-borrow-dies.test.mjs:43` — Extend the named test with assertions covering each omitted instruction, enforced by the unit-test gate.
4. `we:scripts/operations/__tests__/fix-run-borrow-dies.test.mjs:37` — Extend the named test with deterministic assertions covering failure remediation, result citation, and both the filename and error-message requirements for sandbox-blocked tests.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8133@b973962612f068bff9cc584e0c81790561313e11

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
