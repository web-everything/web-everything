---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/test-observers-setup.mjs", "we:scripts/lib/__tests__/test-observers-setup.test.mjs"]
dateOpened: "2027-01-02"
tags: []
---

# Prevention — Add a named non-function collection test and gate changes to the shim on both callback-survival and non-f… (from plateauapp/plateau-app#461 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/test-observers-setup.mjs:10` — Add a named non-function collection test and gate changes to the shim on both callback-survival and non-function-collection tests.
2. `we:scripts/lib/test-observers-setup.mjs:3` — Add a second case to we:src/test-observers.test.ts: make a WeakRef to a plain object, drop the object, force the same cleanup, and expect deref() to be undefined. For the class of defect, file a review-gate item that asks for a named test for each guarantee stated in the header comment of a vitest setup file.

Idempotency key (do not edit): approval-prevention-key:plateauapp/plateau-app#461@a82c233a98a0705c2a1157282cf1bea902e44d58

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
