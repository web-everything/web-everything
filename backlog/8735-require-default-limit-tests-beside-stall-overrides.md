---
bornAs: xg4c8p1
kind: task
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:scripts/conveyor/pr-stall-sweep.mjs", "we:scripts/conveyor/__tests__/"]
dateOpened: "2026-11-30"
tags: [testing, prevention]
---

# Require shipped-default coverage beside stall-sweep fixture limit overrides

Prevention owed by PR #7724: a fixture raised the per-head cap from one to two,
hiding a shadow-to-live settlement deadlock under the shipped configuration.

## Acceptance

- A `check:standards` rule detects fixture overrides of limits exported by
  `STALL_SWEEP_DEFAULTS` in `we:scripts/conveyor/pr-stall-sweep.mjs` and requires
  an adjacent named test that exercises the shipped value of each such limit.
- Pin default cap, shadow then on: either settle exactly once or emit an
  operator item. Include historical shadow settlement and tooling-card records.
- The rule's own tests reject an override with no default test and accept a
  justified two-attempt retry test beside the shipped-default coverage.
