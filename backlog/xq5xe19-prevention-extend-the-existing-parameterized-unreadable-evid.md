---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/__tests__/pr-land.test.mjs", "we:scripts/pr-land.mjs"]
dateOpened: "2026-12-10"
tags: []
---

# Prevention — Extend the existing parameterized unreadable-evidence test to assert that detail does not contain… (from web-everything/web-everything#7813 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/__tests__/pr-land.test.mjs` — Extend the existing parameterized unreadable-evidence test to assert that detail does not contain 'remote ref already at'.
2. `we:scripts/pr-land.mjs:866` — Pass the whole composed detail string through redactPushStderr (or a shared redactor applied in emitResult to detail and stderr). Add a test where REMOTE is a credentialed URL and assert that the emitted payload and logs do not contain the token.
3. `we:scripts/__tests__/pr-land.test.mjs` — Extend the existing parameterized unreadable-evidence test to assert that detail excludes 'remote ref already at', making the guarantee a deterministic test gate. This guard remains to be filed or implemented.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7813@80a9997f412a8178c201be87269d996468e651b1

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
