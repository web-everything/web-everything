---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/readiness/heavy-admission.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs", "we:scripts/readiness/__tests__/heavy-admission.test.mjs"]
dateOpened: "2026-12-26"
tags: []
---

# Prevention — Add a keptName case with a path of short plain words just over 200 characters (refused) and one o… (from web-everything/web-everything#8097 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/readiness/heavy-admission.mjs:1021` — Add a keptName case with a path of short plain words just over 200 characters (refused) and one of exactly 200 (kept). More generally, a mutation check over exported predicate functions would flag each clause that no test isolates.
2. `we:scripts/lib/__tests__/trim-log.test.mjs:144` — In the test, change the made folder to the process's own group (chownSync with process.getgid()) before setting 0o2700. A CI or pre-land run of the changed tests with TMPDIR in a folder of a foreign group would catch this class.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8097@6f0be74649374f8d4bf6319e2d674da632a79f65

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
