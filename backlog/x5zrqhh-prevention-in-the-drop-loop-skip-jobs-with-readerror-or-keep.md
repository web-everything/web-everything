---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/fix-run.mjs", "we:scripts/lib/ci-log-evidence.mjs", "we:scripts/operations/__tests__/fix-run.test.mjs", "we:scripts/lib/__tests__/ci-log-evidence.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — In the drop loop, skip jobs with readError (or keep the reason in the omission notice), and add a… (from web-everything/web-everything#7732 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/fix-run.mjs:495` — In the drop loop, skip jobs with `readError` (or keep the reason in the omission notice), and add a named we:fix-run.test.mjs case with an unread job in an over-budget context asserting that its incomplete-evidence line survives.
2. `we:scripts/lib/ci-log-evidence.mjs:11` — Add a unit test asserting that `extractFailedTests('merge-gate: HOLD')` with default options returns an empty list. A review lens should require a default-options case whenever a shared helper gains a defaulted flag.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7732@57c4113a60eaa1b9b5c468320b87cc89b7da5fbc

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
