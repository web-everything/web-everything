---
bornAs: x0880cy
kind: story
size: 3
parent: "2804"
status: open
dateOpened: "2026-08-01"
blockedBy: ["2812"]
tags: [plateau-loop, conveyor, ui-fidelity, we, drain, slice-uifg]
---

# On-land escalate: ui-fidelity-unverified

The drain on-land planner escalates a ui-fidelity-unverified reason when a UI item merges with a stale/absent conformance record.

## Ready to start (2026-12-25)

- Gets: A screen change that merges with a missing or old design check is raised for attention.
- Files: we:scripts/merge-ai-prs.mjs, we:scripts/lib/fidelity-contract.mjs
- Test: A merged screen item with no record or a stale record gets the reason; a fresh record does not.
- Waits for: 2812, which makes the record required.
