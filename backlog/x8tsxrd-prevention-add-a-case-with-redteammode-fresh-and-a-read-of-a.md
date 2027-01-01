---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-extra-seats.mjs", "we:scripts/lib/red-team-withheld-publish.mjs", "we:scripts/operations/__tests__/review-extra-seats.test.mjs", "we:scripts/lib/__tests__/red-team-withheld-publish.test.mjs"]
dateOpened: "2027-01-01"
tags: []
---

# Prevention — Add a case with redTeamMode 'fresh' and a read of another request that asserts redTeamStatus is n… (from web-everything/web-everything#8323 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this PR's latest advisory review named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-extra-seats.mjs:1896` — Add a case with redTeamMode 'fresh' and a read of another request that asserts redTeamStatus is never written (no queued record with retryCount 1). For the class: a mutation check over the changed guard lines of the red-team files that fails when removing a guard reddens no test.
2. `we:scripts/lib/red-team-withheld-publish.mjs:28` — Add one table row per field of DETAIL_FIELDS and one proof row with a different ruling time. For the class: the same mutation check over changed guard lines.
3. `we:scripts/lib/red-team-withheld-publish.mjs:171` — Hold when the row has an unmatched finding that may be about security (storedCouldBeSecurity), and when the status says 'no' where the row has no explicit 'no'; add a table test that compares both lists in both directions.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8323@4befb2a6055ef9b7b86b87eb1fea00a99d8c9038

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
