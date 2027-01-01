---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs", "we:scripts/conveyor/await-verify-pass.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/conveyor/__tests__/await-verify-pass.test.mjs"]
dateOpened: "2026-12-31"
tags: []
---

# Prevention — Add a command-level case to we:starts-ask-at-every-entrance.test.mjs: runExtraSeatsCli with seats… (from web-everything/web-everything#8282 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-extra-seats.mjs:2657` — Add a command-level case to we:starts-ask-at-every-entrance.test.mjs: runExtraSeatsCli with seats-finish, --pr=12, readOwner returning 'ours', and a pass and loop file for pr 13. Expect no append and status 'discarded'. For the class, make the SUBS table in that file require a mismatched-evidence case for every finishing subcommand.
2. `we:scripts/conveyor/await-verify-pass.mjs:1226` — Extend 'the lane copy of a wait' test with a lane outside poolRoot that holds an identical record, and expect the record to stay. For the class, add one table test over every defaultAwaitVerifyIo port that takes a lane, asserting that an outside-pool path is never touched.
3. `we:scripts/operations/review-extra-seats.mjs:2345` — Move the `checked` comparison into one shared helper used by both finish functions and by `run` before any seat starts. Add a table test over all finishing subcommands that hands each one a loop input for another request and expects no write.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8282@67220b8b26a10390d4d236bd89faeb56b2ae0665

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
