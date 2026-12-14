---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-job.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-12-14"
tags: []
---

# Prevention — Add the named integration test to the required suite: pass dispatchReviewJob's captured argv thro… (from web-everything/web-everything#7848 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-job.mjs:2030` — Add the named integration test to the required suite: pass dispatchReviewJob's captured argv through runReviewJobCli and assert carryOnly reaches the worker and no review round starts; this guard remains to be filed.
2. `we:scripts/operations/review-job.mjs:1645` — Extend the boundary-indexed 'audit worker rechecks' test so the label and formal-review variants (review:human, hold:fix, a CHANGES_REQUESTED review) are injected at boundaries 3 to 5. Assert that no later write happens and the source acceptance still reads as the latest record.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7848@aafadf2f8ba99dd0633fac381315e3fc3af801fc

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
