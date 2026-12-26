---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/trim-log.mjs", "we:scripts/lib/__tests__/trim-log.test.mjs"]
dateOpened: "2026-12-25"
tags: []
---

# Prevention — Add deterministic substitution tests between lstat and open to the required test suite, including… (from web-everything/web-everything#8081 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/trim-log.mjs:37` — Add deterministic substitution tests between lstat and open to the required test suite, including a child-process timeout for the pipe case.
2. `we:scripts/lib/trim-log.mjs:36` — Add an openSync hook to we:trim-log.test.mjs that swaps the log for a link or a pipe right before the real open (the pipe case in a child with a time limit), asserting no read, an intact target and a return in time. For the class: a mutation gate over changed guard lines in scripts/lib that fails when removing a guard reddens no test.
3. `we:scripts/lib/trim-log.mjs` — Add a deterministic replacement-window regression test and require it to fail when O_NONBLOCK is removed; run the potentially blocking operation in a child with a timeout.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8081@ea9c4b45b33c696db970be7d5ff671d1b599e58b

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
