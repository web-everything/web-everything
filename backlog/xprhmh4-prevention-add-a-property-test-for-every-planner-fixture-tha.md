---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/review-red-team-on-skip.mjs", "we:scripts/operations/review-job.mjs", "we:scripts/lib/__tests__/review-red-team-on-skip.test.mjs", "we:scripts/operations/__tests__/review-job.test.mjs"]
dateOpened: "2026-12-03"
tags: []
---

# Prevention — Add a property test: for every planner fixture that ends in not-owed with red-team:pending, the e… (from web-everything/web-everything#7775 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/review-red-team-on-skip.mjs:484` — Add a property test: for every planner fixture that ends in not-owed with `red-team:pending`, the emitted reasonCode must not be `unknown`. Better, compute the 'formal-review-hold' cause from the same staleNotOwed-aware predicate the planner uses, so the two cannot diverge.
2. `we:scripts/operations/review-job.mjs:605` — Add a race case in we:review-job-red-team-only.test.mjs that clears the ownership rows and removes `review-status:reviewing` from `live.labels`, then asserts `blocked-on-infra` with the status bytes unchanged.
3. `we:scripts/operations/review-job.mjs:1665` — Have the planner and the job call one shared predicate, for example `trustedAcceptProof(input, { staleWriterProven })`, so the hold for the no-writer case cannot drift between them. Add a job-level regression for the no-writer case with a historical COMMENTED review (outcome red-team-not-owed).
4. `we:scripts/operations/review-job.mjs:1675` — Add a table-driven regression test covering absent, unapplied, wrong-head, duplicate, and keyless acceptance effects in the absent-writer path, and run it in the standard test gate.
5. `we:scripts/operations/review-job.mjs:1680` — Add a parameterized regression test for missing, unapplied, failed, wrong-head, and duplicate acceptance effects, and require removing the appliedAccept guard to fail that test.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7775@c194d2bf824d590967f05798b4f9a80abe0eefd8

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
