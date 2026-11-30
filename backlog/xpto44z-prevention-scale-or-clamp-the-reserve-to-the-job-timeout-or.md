---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/operations/review-job.mjs", "we:scripts/operations/review-pr-io.mjs", "we:scripts/operations/__tests__/review-job.test.mjs", "we:scripts/operations/__tests__/review-pr-io.test.mjs"]
dateOpened: "2026-11-30"
tags: []
---

# Prevention — Scale or clamp the reserve to the job timeout (or reject timeouts at or below the reserve), with… (from web-everything/web-everything#7694 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/operations/review-job.mjs:651` — Scale or clamp the reserve to the job timeout (or reject timeouts at or below the reserve), with a test that runs the guard at the minimum timeout resolveLoopTimeoutMs accepts.
2. `we:scripts/operations/review-pr-io.mjs:1840` — Re-check jobCut immediately before runNode (after cleanup-safe barrier work), with a test where postRedTeamCheckRun or readPrState advances the clock past the cutoff and asserts runNode is not called.
3. `we:scripts/operations/review-pr-io.mjs:1827` — Add a T4 case with to='accepted' and reviewedHead=null past the cutoff that asserts the 'review void: missing reviewed head' message; a mutation check on the jobCut predicate would catch the class.
4. `we:scripts/operations/review-pr-io.mjs:1208` — In the T3 late-CI and cancel-only CI cases, assert readPublishHead's call count so no read follows the one that crossed the cutoff.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#7694@6f8bff45110f49e61256c3250377d2ffe20fcd9f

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
