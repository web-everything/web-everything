---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/conveyor/review-referral-hold.mjs", "we:scripts/conveyor/__tests__/review-referral-hold.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add a deterministic driver regression test that times out the last seat, gives an earlier seat a… (from web-everything/web-everything#7924 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/conveyor/review-referral-hold.mjs:103` — Add a deterministic driver regression test that times out the last seat, gives an earlier seat a nonempty finding, and asserts that resume preserves that finding while requesting only the last seat.
2. `we:scripts/conveyor/review-referral-hold.mjs:447` — Save a hash of the PR description at the read step, have findResumableParkedRun refuse a seat resume when the live hash differs, and add an 'edited description' row to the 'any doubt starts a full panel' test table.
3. `we:scripts/conveyor/review-referral-hold.mjs:99` — Add one table row per clause of seatResumeReady that flips only that clause, and file a mutation check over the resume-eligibility predicates that fails when a clause can be removed with the suite still green.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7924@564de6d0a2ec0d5cf600c4202f0db055b6e460be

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
