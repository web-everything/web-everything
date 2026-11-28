---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/soak/breaks/scratch-tests-forge-command.mjs", "we:scripts/lib/__tests__/daemon-rebuild-auto-rebase.test.mjs", "we:scripts/conveyor/soak/breaks/__tests__/scratch-tests-forge-command.test.mjs"]
dateOpened: "2026-11-28"
tags: []
---

# Prevention — Add a deterministic regression test that registers the same callback before and during constructi… (from web-everything/web-everything#7642 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/soak/breaks/scratch-tests-forge-command.mjs:32` — Add a deterministic regression test that registers the same callback before and during construction and asserts the exact remaining registrations.
2. `we:scripts/lib/__tests__/daemon-rebuild-auto-rebase.test.mjs:170` — Add a deterministic failure-path regression that registers asynchronous and throwing closers before rejecting reporter work, then asserts that every closer completed.
3. `we:scripts/conveyor/soak/breaks/scratch-tests-forge-command.mjs:32` — Add the named deterministic ownership test, parameterized for successful and throwing constructors, to the existing CI suite.
4. `we:scripts/conveyor/soak/breaks/scratch-tests-forge-command.mjs:34` — Add the duplicate-registration regression test to the unit-test gate so a set-based cleanup implementation fails deterministically.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7642@45fa4d8d3696e7f2050db6c3961dd3c7d8068cd5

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
