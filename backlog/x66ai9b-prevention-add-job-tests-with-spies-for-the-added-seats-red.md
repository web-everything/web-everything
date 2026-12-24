---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-job.mjs", "we:scripts/conveyor/run-quality-record.mjs", "we:scripts/conveyor/run-scorecard-store.mjs", "we:scripts/operations/__tests__/review-job.test.mjs", "we:scripts/conveyor/__tests__/run-quality-record.test.mjs", "we:scripts/conveyor/__tests__/run-scorecard-store.test.mjs"]
dateOpened: "2026-12-24"
tags: []
---

# Prevention — Add job tests with spies for the added seats, red team and startSpeculativeSeats that assert zero… (from web-everything/web-everything#7957 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-job.mjs:1976` — Add job tests with spies for the added seats, red team and startSpeculativeSeats that assert zero calls when the loop returns waiting-provider or a hold stands. For the class: a changed-line mutation gate that requires a named failing test for each new guard condition.
2. `we:scripts/conveyor/run-quality-record.mjs:55` — Add a case with an agent_message item whose text contains a turn.completed JSON line, followed by turn.failed, and assert that `answered` is absent. For the class: a changed-line mutation gate on new predicates that parse model output.
3. `we:scripts/conveyor/run-scorecard-store.mjs:359` — Add a test that makes the store lock unavailable and asserts that claimCodexAttempt returns null and the store is unchanged. For the class: a changed-line mutation gate covering lock options on new store writers.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7957@464301378c511ae78211660d0acbf3431b62568a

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
