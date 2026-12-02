---
bornAs: xq6m2t9
kind: task
status: open
scope: ["we:scripts/check-standards-rules.mjs", "we:docs/agent/testing/", "we:scripts/conveyor/__tests__/pr-stall-live-safety.test.mjs", "we:scripts/lib/__tests__/red-team-dead-run-settle.test.mjs"]
dateOpened: "2026-11-30"
tags: [testing, prevention]
---

# Map testing-contract guarantees to named mutation checks

Prevention owed by PR #7724: tests did not distinguish stopping a pass after
unreadable evidence from independently refusing every candidate, or the admitted
file-size read bound from the global maximum. The repair adds both mutation pins.

## Acceptance

- A `check:standards` rule requires each guarantee in contracts under
  `we:docs/agent/testing/` to map to a named guarantees-table mutation entry.
- Missing mappings, nonexistent tests and missing mutation entries fail with
  actionable diagnostics; prose-only references cannot satisfy the rule.
- For dead-run settlement, map the combined evidence-failure break and
  `readFailed` gate mutation to a two-candidate test with healthy second evidence.
- Map the admitted-size-plus-one bound to the growth mutation that replaces the
  allocation with `MAX_BYTES + 1`, measuring requested ranges and consumed bytes.
