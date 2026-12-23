---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/cli-adapter.mjs", "we:scripts/operations/__tests__/cli-adapter.test.mjs"]
dateOpened: "2026-12-22"
tags: []
---

# Prevention — Add a table-driven resume test that times out each mandatory seat in turn while each other seat i… (from web-everything/web-everything#7930 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/cli-adapter.mjs:1031` — Add a table-driven resume test that times out each mandatory seat in turn while each other seat is skipped, asserting that every skipped seat is asked again or that the run is not seat-resumable. The matching fix is either to rewind to the first committed skipped seat, or to have `seatResumeReady` in we:scripts/conveyor/review-referral-hold.mjs refuse a run holding a committed mandatory skip.
2. `we:scripts/operations/cli-adapter.mjs:1025` — Extend the named helper test with frozen input containing skipped entries and assert that the original run and its saved-seat array remain unchanged.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7930@8bb78b207b7bee58821c214d0646d520076ef4d8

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
