---
bornAs: xm4p8q6
kind: story
status: open
size: 3
dateOpened: "2026-11-29"
tags: [agent-workflow, testing]
---

# Prove every soak fix path changes behavior

PR #7564's soak break string-matched a planner branch that had no producer and no behavioral effect. Removing the branch left all named tests green. Require a behavioral witness for every source path named by a soak break's fix metadata, and flag decision fields consumed without a producer.

## Acceptance

- Revert each declared fix source path independently in an isolated verification tree and require a named behavioral test or soak invariant to fail; a changed `fixPresent` string result alone is insufficient.
- Report the source path, failing test or invariant, and restored-tree result. A missing revision, failed restore, or missing behavioral witness cannot produce `PROVEN`.
- Flag properties read by changed dispatch decisions without any identifiable producer; allow an explicit external-input contract with a producer-to-consumer test.
- Add deterministic fixtures for a dead branch, a marker-only assertion, a real producer/consumer route, missing commit metadata and failed restoration.
- Decision predicates whose only effect is diagnostic text need exact-reason table tests; verify with changed-line mutation checks so removing a guard cannot silently change the operator's pause reason.

## Scope

The soak verification harness and changed-code standards checks. The motivating `referral-hold-resumed` path gets a real producer and positive historical-cap tests in the PR repair; this card adds the general prevention gate.
