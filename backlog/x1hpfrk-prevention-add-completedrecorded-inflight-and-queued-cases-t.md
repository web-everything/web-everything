---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/lib/review-red-team-policy.mjs", "we:scripts/operations/__tests__/review-job-red-team-only.test.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs", "we:scripts/lib/__tests__/review-red-team-policy.test.mjs"]
dateOpened: "2026-12-01"
tags: []
---

# Prevention — Add 'completedRecorded', 'inFlight' and 'queued' cases to the pins the existing %s disposition ta… (from web-everything/web-everything#7744 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-on-skip.mjs:721` — Add 'completedRecorded', 'inFlight' and 'queued' cases to the `pins the existing %s disposition` table in we:review-red-team-on-skip.test.mjs. More generally, add a review-lens rule: every conjunct of a refusal predicate that a doc enumerates needs its own table row.
2. `we:scripts/lib/review-red-team-policy.mjs:46` — Add a policy-table row where the stored rev and the flag are the same non-canonical value (e.g. 'A'.repeat(40) for both) and expect false.
3. `we:scripts/lib/review-red-team-policy.mjs:43` — Do not let persisted payloads carry the flag. Either pass `trustedAcceptHead` to `redTeamOwedFor` as a separate argument instead of a payload field, or strip and refuse the field at the planner/stored-run read boundary and in the runner when no admission is present. Pin this with a planner test and a runner test, each feeding a flagged payload with no proof and expecting refusal.
4. `we:scripts/operations/__tests__/review-job-red-team-only.test.mjs` — Add a deterministic regression named 'trusted accept refuses a later hold on comment page two' through the production evidence reader and job, asserting pagination and absence of dispatch effects.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7744@968d44e0892fcf1ca00f80dd10ba3fa5da85fbe5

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
