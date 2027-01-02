---
bornAs: xg8398p
kind: story
size: 3
parent: "4075"
status: open
dateOpened: "2027-01-02"
tags: []
scope: ["we:scripts/verify-lane.mjs", "we:scripts/__tests__/verify-lane.test.mjs", "we:scripts/operations/mutation-check.mjs", "we:scripts/operations/mutation-check-io.mjs", "we:scripts/operations/__tests__/mutation-check.test.mjs", "we:scripts/operations/__tests__/mutation-check-integration.test.mjs", "we:scripts/lib/__tests__/drain-blocked-reason.test.mjs"]
crossRef:
  url: "https://github.com/web-everything/web-everything/pull/8398"
  label: "PR #8398 advisory prevention"
---

# Prevention — mutation-check changed merge-guard refusal branches

The PR #8398 advisory review requested a class guard that fails when a planted error in a changed merge-guard refusal branch reddens no named test. Its historical probes removed the second-gate `fail-closed` filter and changed the unreadable-evidence catch to permit the exemption; the then-current suite stayed green. This is historical review evidence, not a new mutation result.

## Design

Reuse the declared mutation-check transaction and its `killed`, `survived`, and `unrun` outcomes. Add a bounded check for changed refusal branches in merge-guard modules, starting with `we:scripts/lib/drain-blocked-reason.mjs:200`. Require a green baseline and a named failing assertion after each planted refusal error. A runner failure alone is not a killed mutant. Preserve and verify restoration before reporting success.

The existing revert-red integration at `we:scripts/verify-lane.mjs:1450` tests source reversion; this card requests individual refusal-branch probes, not replacement of that check.

## MVP

Cover the two historical mutations in `onlyTestRemovalHold`: ignoring another gate's `fail-closed` row and accepting evidence when its reader throws. Associate each with the named negative tests already added in PR #8398.

## Acceptance

- [A1] A changed refusal branch with a surviving planted error fails the check and names the branch and its defending tests.
- [A2] A missing mutation match, red baseline, runner error, timeout, or incomplete test result is `unrun` and cannot satisfy the check. Report the blocker for operator inspection.
- [A3] A killed mutant requires a named failing test; both historical mutations are killed by their respective send-back tests.
- [A4] Verify restoration after success and every error path; refuse completion if restoration cannot be proven.
- [A5] Delimiter and clearance regression prevention remains covered by `we:scripts/lib/__tests__/drain-blocked-reason.test.mjs:506` and `we:scripts/lib/__tests__/drain-blocked-reason.test.mjs:537`. They already pass on the dispatch head; do not remove their guards to manufacture red proof.

## Edge cases

- Untrusted text: source and test names remain data; use argv, never shell interpolation.
- Truncated reads: overflow or incomplete results are `unrun`, never a killed mutant.
- Shared state: isolate mutation work and verify restoration; an interrupted run cannot leave a permissive guard active.
- Fail closed: survived, unrun, missing tests, and restoration failures block success with an explicit reason.
- Identity scoping: bind the module, changed branch, mutation and named tests to the inspected head.
- State over time: source movement or stale probe results require a fresh check.
- Authorship: this is test evidence, never review acceptance or human clearance.
- Resource bounds: bound changed branches, subprocess duration and output; exceeded bounds require operator inspection.

## Test plan

Extend `we:scripts/operations/__tests__/mutation-check.test.mjs` and `we:scripts/operations/__tests__/mutation-check-integration.test.mjs` with killed, survived, baseline-red, missing-match, runner-error, timeout, and restore-failure cases. Include a positive control and both historical drain refusal mutations from `we:scripts/lib/__tests__/drain-blocked-reason.test.mjs`. Pin verify integration in `we:scripts/__tests__/verify-lane.test.mjs`. Run these four files through `npm run test:unit --` using their checkout-relative paths.

## Proof plan

Show that a deliberately non-discriminating refusal test produces a blocking survived result, then that the named negative tests kill each historical mutation. Record actual test names and restored source identity. This card files the requested class guard; it does not claim that the guard is implemented today.

## Non-goals

- [N1] Change merge decisions, human clearance, review labels, or production refusal behavior.
- [N2] Implement a repository-wide mutation engine or mutate every possible expression.
