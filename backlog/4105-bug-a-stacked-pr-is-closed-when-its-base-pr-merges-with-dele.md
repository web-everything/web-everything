---
bornAs: xrderc3
kind: task
parent: "4097"
status: resolved
scope: ["we:scripts/lib/pr-merge-gate.mjs", "we:scripts/merge-ai-prs.mjs"]
dateOpened: "2026-09-24"
dateResolved: "2026-12-24"
graduatedTo: none
tags: []
---

# Bug: a stacked PR is closed when its base PR merges with --delete-branch

Incident I-03 (2026-09-24): merging a PR with --delete-branch deletes its branch through the refs API, and GitHub then CLOSES any PR based on it instead of retargeting. No fix exists. Reproduce with the simulator's fake GitHub (it models close-on-base-delete), then fix at the merge step (retarget dependents before deleting, or skip deletion while dependents are open). See we:reports/2026-09-24-daemon-scenario-simulator.md.

## Done when

1. **Executable** — TODO: a command that fails before this item lands and passes after.

## Resolved 2026-12-24 (backlog review)

Dependents are retargeted before the merge and the branch is kept if a retarget fails: we:scripts/__tests__/pr-merge-gate.test.mjs "retargets every PR the listing names, onto the default branch, BEFORE any merge/delete happens", "preserves the branch when one retarget failed"; we:scripts/__tests__/merge-ai-prs-merge-trace-post-confirm.test.mjs "onFailed posts the reason comment, and the whole retarget block (comment included) runs BEFORE the merge write".
