---
kind: story
size: 3
parent: "4075"
status: open
scope: ["we:scripts/lib/merge-queue-obsolete-runs.mjs", "we:scripts/lib/__tests__/merge-queue-obsolete-runs.test.mjs"]
dateOpened: "2026-12-27"
tags: []
---

# Prevention — Add a parameterized test in we:scripts/lib/__tests__/merge-queue-obsolete-runs.test.mjs covering… (from web-everything/web-everything#8142 review)

Filed mechanically ON APPROVAL (operator rule, 2026-09-27 — "prevention outstanding should be filed by default on approval") — this accept verdict named the guard(s) below as owed. None of them blocked the approval; the debt is tracked here instead:

1. `we:scripts/lib/merge-queue-obsolete-runs.mjs:84` — Add a parameterized test in we:scripts/lib/__tests__/merge-queue-obsolete-runs.test.mjs covering CLOSED and queued pull requests with object: null and asserting the cancellation POST; run it in CI.
2. `we:scripts/lib/merge-queue-obsolete-runs.mjs:12` — Add a CI-gated lifecycle test establishing termination bounds for both queued and running retained attempts under persistent fact-read failures.
3. `we:scripts/lib/merge-queue-obsolete-runs.mjs:11` — A deterministic workflow check that every job with steps in a merge_group workflow declares timeout-minutes, plus a limit on soak-replay-gate.
4. `we:scripts/lib/merge-queue-obsolete-runs.mjs:81` — Add table cases with full CLOSED data plus an errors list, and with isInMergeQueue missing; more generally, a mutation run over changed guard conditions in scripts/lib.
5. `we:scripts/lib/merge-queue-obsolete-runs.mjs:74` — Add a parameterized regression test for closed and queued pull requests with no tested head, asserting that a cancellation POST occurs.
6. `we:scripts/lib/merge-queue-obsolete-runs.mjs:11` — Add a deterministic workflow configuration check establishing the enforced timeout bound for jobs eligible for rerun retention.
7. `we:scripts/lib/__tests__/merge-queue-obsolete-runs.test.mjs` — Add parameterized regression cases for closed and queued pull requests with object: null to the automated test suite, asserting that each run is cancelled.

Idempotency key (do not edit): approval-prevention-key:web-everything/web-everything#8142@d66636c3921081fa5440da3418d9c40cd850a236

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
